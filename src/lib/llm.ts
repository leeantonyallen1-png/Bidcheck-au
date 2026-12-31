import { ProviderRequestError } from "./provider-error";
import type { CompanyProfile, DateItem, EstimatorBriefing, EvaluationCriterion, MissingDocumentWarning, PageText } from "./types";

export type LlmContext = {
  dates: DateItem[];
  assessmentDate?: string;
  profile: CompanyProfile;
  missingDocuments: MissingDocumentWarning | null;
  unreadDocuments: string[];
  pagesNotAnalysed: number;
  evaluationCriteria?: EvaluationCriterion[];
};

const MAX_CHARS = 120_000;

export type LlmEnrichment = EstimatorBriefing;

export type LlmUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
};

let lastUsage: LlmUsage | null = null;

export function takeLastLlmUsage(): LlmUsage | null {
  const usage = lastUsage;
  lastUsage = null;
  return usage;
}

export function rememberAnalysisUsage(usage: LlmUsage): void {
  lastUsage = usage;
}

export function estimateAnthropicCost(inputTokens: number, outputTokens: number): number {
  return Number(((inputTokens / 1_000_000) * 3 + (outputTokens / 1_000_000) * 15).toFixed(6));
}

export function llmConfigured(): "openai" | "anthropic" | null {
  if (process.env.OPENAI_API_KEY?.trim()) return "openai";
  if (process.env.ANTHROPIC_API_KEY?.trim()) return "anthropic";
  return null;
}

export function anthropicModel(): string {
  return process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-6";
}

export function buildAnthropicRequest(prompt: string, maxTokens = 6144): {
  model: string;
  max_tokens: number;
  messages: Array<{ role: "user"; content: string }>;
} {
  return {
    model: anthropicModel(),
    max_tokens: maxTokens,
    messages: [{ role: "user", content: prompt }],
  };
}

export function extractAnthropicText(
  content: Array<{ type?: string; text?: string; thinking?: string }> | undefined,
): string {
  if (!Array.isArray(content)) return "";
  return content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text ?? "")
    .join("\n")
    .trim();
}

export function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return (fenced?.[1] ?? trimmed).trim();
}

export async function enrichWithLlm(pages: PageText[], context?: LlmContext): Promise<LlmEnrichment | null> {
  const provider = llmConfigured();
  if (!provider) return null;
  const dossier = buildAnalysisContext(pages);
  const effectiveDates = (context?.dates ?? [])
    .map((item) => {
      const due = item.date ?? item.value;
      const passed = context?.assessmentDate && /\d{4}-\d{2}-\d{2}/.test(due) && due.slice(0, 10) < context.assessmentDate ? "PASSED" : "FUTURE";
      return `${item.label}: ${item.value}${item.supersededBy ? ` (supersedes earlier dates; controlled by ${item.supersededBy})` : ""} [${passed} as at ${context?.assessmentDate ?? "today"}]`;
    })
    .join("\n");
  const profile = context?.profile;
  const profileLine = profile
    ? `Profile: trade ${profile.tradeType}; PL ${profile.publicLiability}; PI ${profile.professionalIndemnity}; WC ${profile.workersCompStatus ?? profile.workersComp}; ISO 9001 ${profile.iso9001Status ?? profile.iso9001}; ISO 45001 ${profile.iso45001Status ?? profile.iso45001}; site visit ${profile.siteVisitStatus ?? (profile.siteVisitAttended ? "yes" : "unknown")}.`
    : "Profile: not supplied.";
  const prompt = `You are assisting Australian construction estimators reviewing a Request for Tender.
Read the extracted RFT excerpts and return JSON only, with keys:
- summary: a JSON string, or an array of 3-5 short sentence strings, covering scope, close, eligibility and bid risk. Use one fact per sentence.
- clarificationQuestions: array of exactly 3 clarification questions for the portal named in the documents, or for the buyer's tender portal if none is named
- takeaways: array of exactly 3 short bid-strategy takeaways grounded in the text
Use the EFFECTIVE DATES and FINAL EVALUATION WEIGHTINGS below. Addendum dates and weightings override conflicting base-document values.
Do not tell the estimator to attend a site visit if the profile says the visit was attended.
Do not instruct the estimator to meet a deadline marked PASSED. If clarification has passed, say to price an allowance, state a departure, or decide whether to contact the buyer. Label clarification questions as questions only if the buyer still accepts them.
Do not ask a clarification that an uploaded addendum already answered.
Do not claim a document is missing merely because some pages were not analysed. If documents could not be extracted, omit that claim from the summary.
Do not invent dates, insurance limits, or licences that are not in the text.
If EFFECTIVE DATES includes a tender closing date, state that date. Do not say the revised closing date is not stated when it appears in EFFECTIVE DATES or the excerpts.
End every sentence cleanly. Do not cut a word in half.
EFFECTIVE DATES:
${effectiveDates || "None extracted."}
FINAL EVALUATION WEIGHTINGS:
${(context?.evaluationCriteria ?? []).map((item) => `${item.criterion}: ${item.weighting}${item.supersededBy ? ` (controlled by ${item.supersededBy})` : ""}`).join("\n") || "None extracted."}
${profileLine}
UNREAD DOCUMENTS: ${(context?.unreadDocuments ?? []).join("; ") || "None"}
PAGES NOT ANALYSED: ${context?.pagesNotAnalysed ?? 0}
RFT EXCERPTS:
${dossier}`;

  try {
    const raw = provider === "openai" ? await callOpenAi(prompt) : await callAnthropic(prompt);
    return parseEnrichment(raw);
  } catch (error) {
    console.error("BidCheck AI analysis failed", error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

export function buildAnalysisContext(pages: PageText[]): string {
  const selected = new Map<number, string>();
  const addPage = (page: PageText, excerpt?: string) => {
    if (selected.has(page.page)) return;
    selected.set(page.page, excerpt ?? page.text);
  };

  for (const page of pages.slice(0, 6)) addPage(page);
  for (const page of pages) {
    if (/addendum/i.test(`${page.fileName ?? ""}\n${page.text.slice(0, 200)}`)) addPage(page);
  }

  const sectionPatterns = [
    /conditions of (?:tendering|contract)/i,
    /annexure/i,
    /liquidated damages/i,
    /retention|bank guarantee|security/i,
    /public liability|workers(?:'|’)?\s+compensation|professional indemnity/i,
    /indemnif|limitation of liability/i,
    /payment|security of payment/i,
    /defects liability/i,
    /special conditions/i,
    /compliance criteria/i,
    /returnable|schedule\s+[a-z0-9]|form of tender|price schedule|pricing schedule/i,
    /deadline|tender briefing|site inspection/i,
  ];

  for (const page of pages) {
    if (sectionPatterns.some((pattern) => pattern.test(page.text))) addPage(page);
  }

  let dossier = [...selected.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([page, text]) => `--- Page ${page} ---\n${text}`)
    .join("\n\n");

  if (dossier.length < MAX_CHARS) {
    for (const page of pages) {
      if (selected.has(page.page)) continue;
      const next = `${dossier}\n\n--- Page ${page.page} ---\n${page.text}`;
      if (next.length > MAX_CHARS) break;
      selected.set(page.page, page.text);
      dossier = next;
    }
  }

  return clipAtSentence(dossier, MAX_CHARS);
}

export function pagesNotAnalysed(pages: PageText[]): number {
  const dossier = buildAnalysisContext(pages);
  return pages.filter((page) => {
    const marker = `--- Page ${page.page} ---`;
    const index = dossier.indexOf(marker);
    if (index < 0) return true;
    const excerpt = page.text.slice(0, 80).trim();
    return Boolean(excerpt) && !dossier.includes(excerpt);
  }).length;
}

export function clipAtSentence(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  const slice = trimmed.slice(0, max);
  const sentence = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf(".\n"), slice.lastIndexOf("? "), slice.lastIndexOf("! "));
  if (sentence >= Math.floor(max * 0.4)) return slice.slice(0, sentence + 1).trim();
  const space = slice.lastIndexOf(" ");
  return (space > 0 ? slice.slice(0, space) : slice).trim();
}

async function callOpenAi(prompt: string): Promise<string> {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new Error("missing key");
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: "Return valid JSON only." },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(40_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("OpenAI analysis request failed", response.status, detail.slice(0, 400));
    throw new Error("openai failed");
  }
  const data = (await response.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  return data.choices?.[0]?.message?.content ?? "";
}

async function callAnthropic(prompt: string): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("missing key");
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildAnthropicRequest(prompt)),
    signal: AbortSignal.timeout(40_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("Anthropic analysis request failed", response.status, detail);
    throw new ProviderRequestError(response.status, detail);
  }
  const data = (await response.json()) as {
    content?: { type: string; text?: string }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const inputTokens = data.usage?.input_tokens ?? 0;
  const outputTokens = data.usage?.output_tokens ?? 0;
  lastUsage = {
    model: anthropicModel(),
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateAnthropicCost(inputTokens, outputTokens),
  };
  return extractAnthropicText(data.content);
}

export function parseEnrichmentForTest(raw: string): LlmEnrichment | null {
  return parseEnrichment(raw);
}

function parseEnrichment(raw: string): LlmEnrichment | null {
  const jsonText = stripJsonFences(raw);
  try {
    const parsed = JSON.parse(jsonText) as {
      summary?: unknown;
      clarificationQuestions?: unknown;
      takeaways?: unknown;
      extraReasons?: unknown;
    };
    const summarySource = Array.isArray(parsed.summary)
      ? parsed.summary.filter((item): item is string => typeof item === "string" && item.trim().length > 0).join(" ")
      : typeof parsed.summary === "string"
        ? parsed.summary
        : "";
    const summary = summarySource ? clipAtSentence(summarySource, 1200) : "";
    const clarificationQuestions = asStringList(parsed.clarificationQuestions, 3);
    const takeaways = asStringList(parsed.takeaways ?? parsed.extraReasons, 3);
    if (!summary) {
      console.error("BidCheck AI analysis returned no summary");
      return null;
    }
    return sanitiseBriefing({ summary, clarificationQuestions, takeaways });
  } catch (error) {
    console.error("BidCheck AI analysis returned invalid JSON", error instanceof Error ? error.message : "parse error");
    return null;
  }
}

function sanitiseBriefing(briefing: LlmEnrichment): LlmEnrichment {
  const rewrite = (value: string) =>
    /\b(?:submit|lodge|send).{0,40}(?:question|clarification).{0,40}(?:before|by)\b/i.test(value) && /passed|closed|expired/i.test(value)
      ? "Clarification has closed. Price an allowance, state a departure, or decide whether to contact the buyer."
      : value;
  return {
    summary: rewrite(briefing.summary),
    clarificationQuestions: briefing.clarificationQuestions.map(rewrite),
    takeaways: briefing.takeaways.map((item) =>
      /\b(?:submit|ask).{0,30}question/i.test(item)
        ? "If clarification is still open, ask the buyer; otherwise price an allowance or state a departure."
        : rewrite(item),
    ),
  };
}

function asStringList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, limit);
}
