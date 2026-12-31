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

type ModelCaller = (prompt: string) => Promise<{ text: string; usage: ExtractionUsage }>;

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

export async function extractStructured(pages: PageText[]): Promise<StructuredExtraction | null> {
  if (!caller && !llmConfigured()) return null;
  const chunks = chunkPack(pages);
  const parts: StructuredExtraction[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  for (const chunk of chunks) {
    const prompt = extractionPrompt(chunk);
    const result = caller ? await caller(prompt) : await callConfiguredModel(prompt);
    inputTokens += result.usage.inputTokens;
    outputTokens += result.usage.outputTokens;
    let parsed = parseExtraction(result.text);
    if (!parsed) {
      const retryPrompt = `${prompt}\n\nReturn only JSON. Do not include markdown fences or any prose before the JSON object.`;
      const retry = caller ? await caller(retryPrompt) : await callConfiguredModel(retryPrompt);
      inputTokens += retry.usage.inputTokens;
      outputTokens += retry.usage.outputTokens;
      parsed = parseExtraction(retry.text);
    }
    if (!parsed) return null;
    parts.push(parsed);
  }
  lastUsage = {
    model: anthropicModel(),
    inputTokens,
    outputTokens,
    estimatedCostUsd: estimateAnthropicCost(inputTokens, outputTokens),
  };
  return mergeExtractions(parts);
}

function extractionPrompt(dossier: string): string {
  return `You are a careful Australian tender reviewer. Read every page. Return JSON only.
Addenda override base documents. A questions deadline is not the tender closing date.
Each item needs a verbatim quote copied from the text, plus the file name and page from the nearest [file p.N] marker.
Schema:
{
  "principal": "legal name",
  "mandatorySubmission": [{"text":"", "quote":"", "file":"", "page":1}],
  "preAward": [{"text":"", "quote":"", "file":"", "page":1}],
  "postAward": [{"text":"", "quote":"", "file":"", "page":1}],
  "missingDocuments": [{"text":"document name", "quote":"", "file":"", "page":1}],
  "dates": {
    "closing": {"effective":"", "superseded":[], "changedBy":null, "quote":"", "file":"", "page":1},
    "questions": {"effective":"", "superseded":[], "changedBy":null, "quote":"", "file":"", "page":1},
    "siteVisit": {"effective":"", "superseded":[], "changedBy":null, "quote":"", "file":"", "page":1},
    "validity": {"effective":"", "superseded":[], "changedBy":null, "quote":"", "file":"", "page":1},
    "contractTerm": {"effective":"duration text", "superseded":[], "changedBy":null, "quote":"", "file":"", "page":1}
  },
  "evaluation": [{"criterion":"", "effective":"", "superseded":null, "changedBy":null, "text":"", "quote":"", "file":"", "page":1}],
  "commercialRisks": [{"text":"", "quote":"", "file":"", "page":1}],
  "returnables": [{"text":"", "quote":"", "file":"", "page":1}]
}
Keep post-award obligations out of mandatorySubmission. Do not invent quotes.
DOCUMENTS:
${dossier}`;
}

export function buildStructuredAnthropicRequest(prompt: string) {
  return buildAnthropicRequest(prompt, 8192);
}

async function callConfiguredModel(prompt: string): Promise<{ text: string; usage: ExtractionUsage }> {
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
  };
  const text = extractAnthropicText(data.content);
  const inputTokens = data.usage?.input_tokens ?? 0;
  const outputTokens = data.usage?.output_tokens ?? 0;
  return {
    text,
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
  const end = stripped.lastIndexOf("}");
  if (start < 0 || end <= start) return stripped;
  return stripped.slice(start, end + 1);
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

function mergeExtractions(parts: StructuredExtraction[]): StructuredExtraction {
  const [first, ...rest] = parts;
  if (!first) throw new Error("no extraction");
  const merged = structuredClone(first);
  for (const part of rest) {
    merged.mandatorySubmission.push(...part.mandatorySubmission);
    merged.preAward.push(...part.preAward);
    merged.postAward.push(...part.postAward);
    merged.missingDocuments.push(...part.missingDocuments);
    merged.evaluation.push(...part.evaluation);
    merged.commercialRisks.push(...part.commercialRisks);
    merged.returnables.push(...part.returnables);
    if (part.principal && !merged.principal) merged.principal = part.principal;
    for (const key of ["closing", "questions", "siteVisit", "validity", "contractTerm"] as const) {
      if (!merged.dates[key] && part.dates[key]) merged.dates[key] = part.dates[key];
      else if (merged.dates[key] && part.dates[key]?.changedBy) merged.dates[key] = part.dates[key];
    }
  }
  return merged;
}
