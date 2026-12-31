import { anthropicModel, buildAnthropicRequest, estimateAnthropicCost, extractAnthropicText, llmConfigured, stripJsonFences } from "./llm";
import type { PageText } from "./types";

export type CitedItem = {
  text: string;
  quote: string;
  file: string;
  page: number;
};

export type CitedDate = {
  effective: string;
  superseded: string[];
  changedBy: string | null;
  quote: string;
  file: string;
  page: number;
};

export type StructuredExtraction = {
  principal: string;
  mandatorySubmission: CitedItem[];
  preAward: CitedItem[];
  postAward: CitedItem[];
  missingDocuments: CitedItem[];
  dates: {
    closing: CitedDate | null;
    questions: CitedDate | null;
    siteVisit: CitedDate | null;
    validity: CitedDate | null;
    contractTerm: CitedDate | null;
  };
  evaluation: Array<CitedItem & { criterion: string; effective: string; superseded: string | null; changedBy: string | null }>;
  commercialRisks: CitedItem[];
  returnables: CitedItem[];
};

export type ExtractionUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
};

type ModelCaller = (prompt: string) => Promise<{ text: string; usage: ExtractionUsage; stopReason?: string | null }>;

export type ExtractionSection = "submission" | "conditions" | "dates" | "commercial";

export type StructuredExtractionResult = StructuredExtraction & {
  failedSections: ExtractionSection[];
};

let caller: ModelCaller | null = null;
let lastUsage: ExtractionUsage | null = null;

export function setStructuredModelCaller(next: ModelCaller | null): void {
  caller = next;
}

export function takeStructuredUsage(): ExtractionUsage | null {
  const usage = lastUsage;
  lastUsage = null;
  return usage;
}

const CHUNK_CHARS = 80_000;

export function packText(pages: PageText[]): string {
  return pages
    .map((page) => `[${page.fileName ?? "document"} p.${page.page}]\n${page.text}`)
    .join("\n\n");
}

export function chunkPack(pages: PageText[]): string[] {
  const addenda = pages.filter((page) => /addendum/i.test(`${page.fileName ?? ""}\n${page.text.slice(0, 240)}`));
  const base = pages.filter((page) => !addenda.includes(page));
  const full = packText(pages);
  if (full.length <= CHUNK_CHARS) return [full];
  const chunks: string[] = [];
  let current: PageText[] = [];
  let size = 0;
  for (const page of base) {
    const piece = packText([page]).length;
    if (current.length && size + piece > CHUNK_CHARS) {
      chunks.push(packText([...current, ...addenda]));
      current = [];
      size = 0;
    }
    current.push(page);
    size += piece;
  }
  if (current.length) chunks.push(packText([...current, ...addenda]));
  return chunks.length ? chunks : [full];
}

export async function extractStructured(pages: PageText[]): Promise<StructuredExtractionResult | null> {
  if (!caller && !llmConfigured()) return null;
  const dossier = packText(pages);
  const sections: ExtractionSection[] = ["submission", "conditions", "dates", "commercial"];
  const outcomes = await Promise.all(sections.map((section) => runSection(section, dossier)));
  const failedSections = outcomes.filter((item) => !item.parsed).map((item) => item.section);
  if (failedSections.length === sections.length) return null;
  const merged = emptyExtraction();
  for (const outcome of outcomes) {
    if (outcome.parsed) applySection(merged, outcome.section, outcome.parsed);
  }
  const inputTokens = outcomes.reduce((sum, item) => sum + item.inputTokens, 0);
  const outputTokens = outcomes.reduce((sum, item) => sum + item.outputTokens, 0);
  lastUsage = {
    model: anthropicModel(),
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateAnthropicCost(inputTokens, outputTokens),
  };
  return { ...merged, failedSections };
}

async function runSection(section: ExtractionSection, dossier: string): Promise<{
  section: ExtractionSection;
  parsed: Partial<StructuredExtraction> | null;
  inputTokens: number;
  outputTokens: number;
}> {
  const prompt = sectionPrompt(section, dossier);
  let inputTokens = 0;
  let outputTokens = 0;
  try {
    const result = caller ? await caller(prompt) : await callConfiguredModel(prompt);
    inputTokens += result.usage.inputTokens;
    outputTokens += result.usage.outputTokens;
    let parsed = parseSection(result.text);
    let outcome = parsed ? "parsed" : "parse-failed";
    if (!parsed && result.stopReason !== "max_tokens") {
      const retry = caller
        ? await caller(`${prompt}\n\nReturn only JSON. Do not include markdown fences or any prose before the JSON object.`)
        : await callConfiguredModel(`${prompt}\n\nReturn only JSON. Do not include markdown fences or any prose before the JSON object.`);
      inputTokens += retry.usage.inputTokens;
      outputTokens += retry.usage.outputTokens;
      parsed = parseSection(retry.text);
      outcome = parsed ? "parsed-after-retry" : "parse-failed";
      console.info("Structured extraction section", section, retry.stopReason ?? "unknown", retry.usage.outputTokens, outcome);
    } else {
      console.info("Structured extraction section", section, result.stopReason ?? "unknown", result.usage.outputTokens, outcome);
    }
    return { section, parsed, inputTokens, outputTokens };
  } catch (error) {
    console.error("Structured extraction section failed", section, error instanceof Error ? error.message : "unknown error");
    return { section, parsed: null, inputTokens, outputTokens };
  }
}

function sectionPrompt(section: ExtractionSection, dossier: string): string {
  const schemas: Record<ExtractionSection, string> = {
    submission: `{"mandatorySubmission":[{"text":"","quote":"","file":"","page":1}],"returnables":[{"text":"","quote":"","file":"","page":1}]}`,
    conditions: `{"preAward":[{"text":"","quote":"","file":"","page":1}],"postAward":[{"text":"","quote":"","file":"","page":1}],"missingDocuments":[{"text":"","quote":"","file":"","page":1}]}`,
    dates: `{"principal":"","dates":{"closing":{"effective":"","superseded":[],"changedBy":null,"quote":"","file":"","page":1},"questions":null,"siteVisit":null,"validity":null,"contractTerm":null},"evaluation":[{"criterion":"","effective":"","superseded":null,"changedBy":null,"text":"","quote":"","file":"","page":1}]}`,
    commercial: `{"commercialRisks":[{"text":"","quote":"","file":"","page":1}]}`,
  };
  return `You are a careful Australian tender reviewer. Read every page. Return JSON only.
Addenda override base documents. A questions deadline is not the tender closing date.
Each item needs a verbatim quote of at most 25 words, plus the file name and page from the nearest [file p.N] marker.
Keep post-award obligations out of mandatory submission items. Do not invent quotes.
Schema:
${schemas[section]}
DOCUMENTS:
${dossier}`;
}

export function buildStructuredAnthropicRequest(prompt: string) {
  return buildAnthropicRequest(prompt, 16000);
}

async function callConfiguredModel(prompt: string): Promise<{ text: string; usage: ExtractionUsage; stopReason: string | null }> {
  const provider = llmConfigured();
  if (provider !== "anthropic") throw new Error("structured extraction requires the Anthropic model");
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("missing key");
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(buildStructuredAnthropicRequest(prompt)),
    signal: AbortSignal.timeout(150_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    console.error("Structured extraction failed", response.status, detail.slice(0, 2000));
    throw new Error("anthropic failed");
  }
  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string; thinking?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
    stop_reason?: string | null;
  };
  const text = extractAnthropicText(data.content);
  const inputTokens = data.usage?.input_tokens ?? 0;
  const outputTokens = data.usage?.output_tokens ?? 0;
  return {
    text,
    stopReason: data.stop_reason ?? null,
    usage: {
      model: anthropicModel(),
      inputTokens,
      outputTokens,
      estimatedCostUsd: estimateAnthropicCost(inputTokens, outputTokens),
    },
  };
}

export function parseExtraction(raw: string): StructuredExtraction | null {
  try {
    const parsed = JSON.parse(jsonObjectFrom(raw)) as Partial<StructuredExtraction>;
    if (!parsed || typeof parsed !== "object") return null;
    return {
      principal: typeof parsed.principal === "string" ? parsed.principal : "",
      mandatorySubmission: items(parsed.mandatorySubmission),
      preAward: items(parsed.preAward),
      postAward: items(parsed.postAward),
      missingDocuments: items(parsed.missingDocuments),
      dates: {
        closing: dateItem(parsed.dates?.closing),
        questions: dateItem(parsed.dates?.questions),
        siteVisit: dateItem(parsed.dates?.siteVisit),
        validity: dateItem(parsed.dates?.validity),
        contractTerm: dateItem(parsed.dates?.contractTerm),
      },
      evaluation: Array.isArray(parsed.evaluation)
        ? parsed.evaluation.flatMap((item) => {
            const base = itemShape(item);
            if (!base || typeof item.criterion !== "string" || typeof item.effective !== "string") return [];
            return [{
              ...base,
              criterion: item.criterion,
              effective: item.effective,
              superseded: typeof item.superseded === "string" ? item.superseded : null,
              changedBy: typeof item.changedBy === "string" ? item.changedBy : null,
            }];
          })
        : [],
      commercialRisks: items(parsed.commercialRisks),
      returnables: items(parsed.returnables),
    };
  } catch {
    return null;
  }
}

export function jsonObjectFrom(raw: string): string {
  const stripped = stripJsonFences(raw);
  const start = stripped.indexOf("{");
  if (start < 0) return stripped;
  const end = stripped.lastIndexOf("}");
  const candidate = end > start ? stripped.slice(start, end + 1) : stripped.slice(start);
  try {
    JSON.parse(candidate);
    return candidate;
  } catch {
    return repairTruncatedJson(stripped.slice(start));
  }
}

export function repairTruncatedJson(raw: string): string {
  let text = raw.trim();
  const start = text.indexOf("{");
  if (start > 0) text = text.slice(start);
  let inString = false;
  let escape = false;
  const stack: string[] = [];
  for (const char of text) {
    if (inString) {
      if (escape) escape = false;
      else if (char === "\\") escape = true;
      else if (char === "\"") inString = false;
      continue;
    }
    if (char === "\"") inString = true;
    else if (char === "{") stack.push("}");
    else if (char === "[") stack.push("]");
    else if (char === "}" || char === "]") stack.pop();
  }
  if (inString) text += "\"";
  text = text.replace(/,\s*$/, "");
  const lastComplete = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (lastComplete > 0 && lastComplete < text.length - 1) {
    const tail = text.slice(lastComplete + 1);
    if (/[",:\[]/.test(tail) || /[A-Za-z0-9]/.test(tail)) text = text.slice(0, lastComplete + 1);
  }
  const reopen: string[] = [];
  inString = false;
  escape = false;
  for (const char of text) {
    if (inString) {
      if (escape) escape = false;
      else if (char === "\\") escape = true;
      else if (char === "\"") inString = false;
      continue;
    }
    if (char === "\"") inString = true;
    else if (char === "{") reopen.push("}");
    else if (char === "[") reopen.push("]");
    else if (char === "}" || char === "]") reopen.pop();
  }
  return text + reopen.reverse().join("");
}

function parseSection(raw: string): Partial<StructuredExtraction> | null {
  const parsed = parseExtraction(raw);
  if (parsed) return parsed;
  try {
    const value = JSON.parse(jsonObjectFrom(raw)) as Partial<StructuredExtraction>;
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function emptyExtraction(): StructuredExtraction {
  return {
    principal: "",
    mandatorySubmission: [],
    preAward: [],
    postAward: [],
    missingDocuments: [],
    dates: { closing: null, questions: null, siteVisit: null, validity: null, contractTerm: null },
    evaluation: [],
    commercialRisks: [],
    returnables: [],
  };
}

function applySection(target: StructuredExtraction, section: ExtractionSection, part: Partial<StructuredExtraction>): void {
  if (section === "submission") {
    target.mandatorySubmission = items(part.mandatorySubmission);
    target.returnables = items(part.returnables);
  } else if (section === "conditions") {
    target.preAward = items(part.preAward);
    target.postAward = items(part.postAward);
    target.missingDocuments = items(part.missingDocuments);
  } else if (section === "dates") {
    target.principal = typeof part.principal === "string" ? part.principal : "";
    target.dates = {
      closing: dateItem(part.dates?.closing),
      questions: dateItem(part.dates?.questions),
      siteVisit: dateItem(part.dates?.siteVisit),
      validity: dateItem(part.dates?.validity),
      contractTerm: dateItem(part.dates?.contractTerm),
    };
    target.evaluation = Array.isArray(part.evaluation) ? parseExtraction(JSON.stringify({ evaluation: part.evaluation }))?.evaluation ?? [] : [];
  } else {
    target.commercialRisks = items(part.commercialRisks);
  }
}

function items(value: unknown): CitedItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const shaped = itemShape(item);
    return shaped ? [shaped] : [];
  });
}

function itemShape(value: unknown): CitedItem | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.quote !== "string" || typeof item.file !== "string" || typeof item.page !== "number") return null;
  const text = typeof item.text === "string" ? item.text : item.quote;
  return { text, quote: item.quote, file: item.file, page: item.page };
}

function dateItem(value: unknown): CitedDate | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.effective !== "string" || typeof item.quote !== "string" || typeof item.file !== "string" || typeof item.page !== "number") {
    return null;
  }
  return {
    effective: item.effective,
    superseded: Array.isArray(item.superseded) ? item.superseded.filter((entry): entry is string => typeof entry === "string") : [],
    changedBy: typeof item.changedBy === "string" ? item.changedBy : null,
    quote: item.quote,
    file: item.file,
    page: item.page,
  };
}

