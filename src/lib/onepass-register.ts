import { formatCutoff, formatDateTime } from "./format-datetime";
import { isoDateFromValue } from "./normalised-date";
import { anthropicModel, buildAnthropicRequest, estimateAnthropicCost, extractAnthropicText, llmConfigured, stripJsonFences } from "./llm";
import { guardRenderedText, outputGuardIssues } from "./output-guard";
import { SOURCE_NOT_LOCATED } from "./register-final";
import { packText } from "./structured-extract";
import type { ActionRegisterRow, RegisterStatus } from "./handoff-register";
import type { AnalysisReport, CompanyProfile, PageText } from "./types";
import { AnalysisUnavailableError } from "./provider-error";

export type OnePassUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  modelMs: number;
};

type OnePassCaller = (prompt: string) => Promise<{ text: string; usage: { model: string; inputTokens: number; outputTokens: number; estimatedCostUsd: number } }>;

let caller: OnePassCaller | null = null;
let lastUsage: OnePassUsage | null = null;

export function setOnePassModelCaller(next: OnePassCaller | null): void {
  caller = next;
}

export function takeOnePassUsage(): OnePassUsage | null {
  const usage = lastUsage;
  lastUsage = null;
  return usage;
}

export function buildOnePassPrompt(pages: PageText[], profile: CompanyProfile, report: AnalysisReport): string {
  const closing = report.dates.find((item) => item.id === "closing");
  return `You are preparing a bid manager's action register for an Australian tender.
Read every page. Return strict JSON only, with this shape:
{"rows":[{"id":"","priority":1,"requirement":"","status":"Required","evidenceQuote":"","doc":"","page":1,"clause":"","action":"","owner":"estimator","due":""}]}
Status must be one of: Required, Conditional: required if <trigger>, Optional, N/A per profile, Met per profile.
Rules:
- One row per document or obligation. Never emit a returnable row plus a submission row for the same thing.
- Do not drop distinct obligations to shorten the register. Merge only true duplicates.
- encouraged, desirable and preferred mean Optional, not Required. Status and the row text must agree.
- Missing documents: if the questions deadline is still open, the action is to request the document from the buyer before that deadline. Only after it has passed, price on the documents as they stand and record an assumption.
- If a cutoff is stated in a different zone from the tender zone, convert the time and show both zones. Never relabel a zone without converting.
- Due must be a date, time and zone, or Post-award, or N/A. Never put a status word in Due.
- Post-award items belong in an After award group and are not missing submission items.
- Resolve a conditional accreditation against the company profile and state which path applies.
- Respect the company profile. If the profile meets a requirement, status is Met per profile and the action is to attach evidence.
- If the profile rules a condition out, status is N/A per profile.
- A cutoff is due at its own cutoff date, time and zone, not at closing.
- Pre-pricing items such as missing reports, drawings or geotech are due well before close.
- Do not add advice that belongs to another jurisdiction.
- evidenceQuote must be copied verbatim from the cited document and page.
- action must be one imperative sentence written for that row.
- owner is one of: estimator, contracts/commercial, HSEQ, operations/project manager, director, admin.
- due must include date, time and zone when the source states them.
Verified closing: ${closing ? formatDateTime(closing, closing.timezone) : "not extracted"}.
Company profile: ${JSON.stringify(profile)}
DOCUMENTS:
${packText(pages)}`;
}

export async function buildOnePassRegister(
  pages: PageText[],
  profile: CompanyProfile,
  report: AnalysisReport,
): Promise<ActionRegisterRow[] | null> {
  const prompt = buildOnePassPrompt(pages, profile, report);
  const started = Date.now();
  try {
    const response = await callOnePassModel(prompt);
    const modelMs = Date.now() - started;
    lastUsage = {
      model: response.usage.model,
      inputTokens: response.usage.inputTokens,
      outputTokens: response.usage.outputTokens,
      estimatedCostUsd: response.usage.estimatedCostUsd,
      modelMs,
    };
    console.info("One-pass register usage", lastUsage);
    const parsed = parseRows(response.text);
    if (!parsed) return null;
    return validateOnePassRows(parsed, pages, report);
  } catch (error) {
    if (error instanceof AnalysisUnavailableError) throw error;
    console.error("One-pass register failed", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

export function validateOnePassRows(rows: OnePassRow[], pages: PageText[], report: AnalysisReport): ActionRegisterRow[] {
  const closing = report.dates.find((item) => item.id === "closing");
  const verifiedZone = closing?.timezone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase() ?? null;
  return rows.map((row, index) => {
    const page = pages.find((item) => item.page === Number(row.page) && (!row.doc || item.fileName === row.doc))
      ?? pages.find((item) => item.page === Number(row.page));
    const quote = (row.evidenceQuote ?? "").replace(/\s+/g, " ").trim();
    const verbatim = Boolean(page && quote && page.text.replace(/\s+/g, " ").includes(quote));
    const located = verbatim ? quote : findQuote(pages, row.requirement, quote);
    const status = normaliseStatus(row.status, row.requirement, report);
    const due = normaliseDue(row.due, verifiedZone, closing);
    const action = guardRenderedText(row.action || "", "onepass-action");
    return {
      id: row.id || `onepass-${index + 1}`,
      priority: Number(row.priority) || 2,
      category: status === "optional" || status === "conditional" || status === "n/a" ? "Returnable" : "Mandatory Submission Requirements",
      requirement: guardRenderedText(row.requirement, "onepass-requirement"),
      status,
      evidenceQuote: located ?? SOURCE_NOT_LOCATED,
      document: row.doc || page?.fileName || report.fileName,
      page: located ? String(row.page || page?.page || "") : "",
      clause: row.clause || "",
      sources: `${row.doc || report.fileName} p.${row.page || "?"}`,
      finding: status,
      action: outputGuardIssues(action).length ? guardRenderedText(action, "onepass-action") : action,
      owner: row.owner || "estimator",
      due,
      dueSort: isoDateFromValue(due) ?? "9999-99-99",
    };
  }).filter((row) => row.requirement && row.action);
}

type OnePassRow = {
  id?: string;
  priority?: number;
  requirement: string;
  status: string;
  evidenceQuote?: string;
  doc?: string;
  page?: number;
  clause?: string;
  action?: string;
  owner?: string;
  due?: string;
};

function parseRows(text: string): OnePassRow[] | null {
  try {
    const parsed = JSON.parse(stripJsonFences(text)) as { rows?: OnePassRow[] };
    if (!Array.isArray(parsed.rows) || !parsed.rows.length) return null;
    if (parsed.rows.some((row) => !row?.requirement || !row?.status || !row?.action)) return null;
    return parsed.rows;
  } catch {
    return null;
  }
}

function normaliseStatus(status: string, requirement: string, report: AnalysisReport): RegisterStatus {
  const blocker = report.compliance.some((item) => item.findingClass === "hard_blocker" && item.requirement.toLowerCase().includes(requirement.toLowerCase().slice(0, 18)));
  const value = status.toLowerCase();
  if (blocker && (/optional|n\/a/.test(value))) return "required";
  if (value.startsWith("conditional")) return "conditional";
  if (value.startsWith("optional")) return "optional";
  if (value.startsWith("n/a")) return "n/a";
  if (value.startsWith("met per profile")) return "Met per profile: attach evidence";
  return "required";
}

function correctedZone(raw: string, verifiedZone: string | null, zone: string | null): boolean {
  return Boolean(raw) && (!zone || !verifiedZone || zone === verifiedZone);
}

function normaliseDue(due: string | undefined, verifiedZone: string | null, closing: AnalysisReport["dates"][number] | undefined): string {
  const raw = (due ?? "").replace(/\s+/g, " ").trim();
  if (/^(post-award|n\/a)$/i.test(raw)) return raw;
  const zone = raw.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase() ?? null;
  const time = raw.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i)?.[0] ?? null;
  if (verifiedZone && zone && zone !== verifiedZone && time) {
    return guardRenderedText(`${raw.replace(time, "").replace(new RegExp(`\\b${zone}\\b`, "i"), "").trim()} ${formatCutoff(time, zone, verifiedZone)}`.replace(/\s+/g, " "), "onepass-due");
  }
  if (correctedZone(raw, verifiedZone, zone)) return guardRenderedText(raw, "onepass-due");
  if (raw && !/optional|required|conditional/i.test(raw)) return guardRenderedText(raw, "onepass-due");
  return closing ? formatDateTime(closing, closing.timezone) : "Closing time not extracted";
}

function findQuote(pages: PageText[], requirement: string, quote: string): string | null {
  const needle = quote.slice(0, 40).toLowerCase();
  for (const page of pages) {
    const haystack = page.text.replace(/\s+/g, " ");
    if (needle && haystack.toLowerCase().includes(needle)) return quote;
    const term = requirement.split(/\s+/).find((word) => word.length > 4);
    if (!term) continue;
    const sentence = haystack.split(/(?<=\.)\s+/).find((part) => part.toLowerCase().includes(term.toLowerCase()));
    if (sentence) return sentence.trim();
  }
  return null;
}

async function callOnePassModel(prompt: string): Promise<{ text: string; usage: { model: string; inputTokens: number; outputTokens: number; estimatedCostUsd: number } }> {
  if (caller) return caller(prompt);
  if (llmConfigured() !== "anthropic") throw new AnalysisUnavailableError("PROVIDER_AUTH");
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new AnalysisUnavailableError("PROVIDER_AUTH");
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildAnthropicRequest(prompt, 16000)),
    signal: AbortSignal.timeout(80_000),
  });
  if (!response.ok) throw new Error(`onepass model ${response.status}`);
  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const inputTokens = data.usage?.input_tokens ?? 0;
  const outputTokens = data.usage?.output_tokens ?? 0;
  return {
    text: extractAnthropicText(data.content),
    usage: {
      model: anthropicModel(),
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateAnthropicCost(inputTokens, outputTokens),
    },
  };
}
