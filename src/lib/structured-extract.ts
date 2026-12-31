import { anthropicModel, buildAnthropicRequest, estimateAnthropicCost, extractAnthropicText, llmConfigured, stripJsonFences } from "./llm";
import {
  AnalysisUnavailableError,
  classifyThrownProviderError,
  isFatalProviderFailure,
  ProviderRequestError,
  type ProviderFailure,
} from "./provider-error";
import type { PageText } from "./types";

export type ItemStage = "submission" | "pre_award" | "post_award" | "commercial";

export type CitedItem = {
  text: string;
  quote: string;
  file: string;
  page: number;
  clause?: string | null;
  stage?: ItemStage;
  required?: boolean;
  profileCheck?: "public_liability" | "workers_compensation" | "professional_indemnity" | "electrical_licence" | "plumbing_licence" | "builder_registration" | "document";
  thresholdMillions?: number | null;
  name?: string;
  explanation?: string;
};

export type CitedDate = {
  effective: string;
  superseded: string[];
  changedBy: string | null;
  quote: string;
  file: string;
  page: number;
  clause?: string | null;
  mandatory?: boolean;
  timezone?: string | null;
  time?: string | null;
};

export type CitedReturnable = CitedItem & {
  name: string;
  description: string;
  requiredStatus: "required" | "conditional" | "optional";
};

export type CitedRisk = CitedItem & {
  title: string;
  severity: "high" | "medium" | "low";
  action: string;
};

export type CitedMetadata = {
  value: string;
  quote: string;
  file: string;
  page: number;
  clause?: string | null;
};

export type StructuredExtraction = {
  principal: string;
  tenderTitle: string;
  reference: string;
  issuingOrganisation: string;
  headContractPrincipal: string;
  contractForm: string;
  metadata: {
    tenderTitle: CitedMetadata | null;
    reference: CitedMetadata | null;
    issuingOrganisation: CitedMetadata | null;
    headContractPrincipal: CitedMetadata | null;
    contractForm: CitedMetadata | null;
  };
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
  otherDates: Array<CitedDate & { type: string; label: string }>;
  evaluation: Array<CitedItem & { criterion: string; effective: string; superseded: string | null; changedBy: string | null }>;
  commercialRisks: CitedRisk[];
  returnables: CitedReturnable[];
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
  providerFailures?: ProviderFailure[];
};

let caller: ModelCaller | null = null;

export function structuredCallerConfigured(): boolean {
  return Boolean(caller);
}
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
  const providerFailures = outcomes.map((item) => item.providerFailure).filter((item): item is ProviderFailure => Boolean(item));
  if (failedSections.length === sections.length) {
    if (providerFailures.length === sections.length && providerFailures.every((item) => isFatalProviderFailure(item))) {
      throw new AnalysisUnavailableError(providerFailures[0]?.code ?? "PROVIDER_UNAVAILABLE");
    }
    return null;
  }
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
  return { ...merged, failedSections, providerFailures };
}

async function runSection(section: ExtractionSection, dossier: string): Promise<{
  section: ExtractionSection;
  parsed: Partial<StructuredExtraction> | null;
  inputTokens: number;
  outputTokens: number;
  providerFailure?: ProviderFailure | null;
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
    const providerFailure = classifyThrownProviderError(error);
    console.error("Structured extraction section failed", section, providerFailure?.code ?? (error instanceof Error ? error.message : "unknown error"));
    return { section, parsed: null, inputTokens, outputTokens, providerFailure };
  }
}

function sectionPrompt(section: ExtractionSection, dossier: string): string {
  const schemas: Record<ExtractionSection, string> = {
    submission: `{"mandatorySubmission":[{"text":"","quote":"","file":"","page":1,"clause":"","stage":"submission","required":true,"profileCheck":"document|public_liability|workers_compensation|professional_indemnity|electrical_licence|plumbing_licence|builder_registration","thresholdMillions":null}],"returnables":[{"name":"","description":"","text":"","quote":"","file":"","page":1,"clause":"","stage":"submission","required":"required"}]}`,
    conditions: `{"preAward":[{"text":"","quote":"","file":"","page":1,"clause":"","stage":"pre_award","required":true,"profileCheck":"document"}],"postAward":[{"text":"","quote":"","file":"","page":1,"clause":"","stage":"post_award","required":true,"profileCheck":"document"}],"missingDocuments":[{"name":"","explanation":"","text":"","quote":"","file":"","page":1,"clause":""}]}`,
    dates: `{"tenderTitle":{"value":"","quote":"","file":"","page":1,"clause":""},"reference":{"value":"","quote":"","file":"","page":1,"clause":""},"issuingOrganisation":{"value":"","quote":"","file":"","page":1,"clause":""},"headContractPrincipal":{"value":"","quote":"","file":"","page":1,"clause":""},"contractForm":{"value":"","quote":"","file":"","page":1,"clause":""},"principal":"","dates":{"closing":{"effective":"","time":"","timezone":"","superseded":[],"changedBy":null,"quote":"","file":"","page":1,"clause":"","mandatory":true},"questions":null,"siteVisit":{"effective":"","time":"","timezone":"","mandatory":false,"quote":"","file":"","page":1,"clause":""},"validity":null,"contractTerm":null},"otherDates":[{"type":"issue|briefing|validity|commencement|completion|other","label":"","effective":"","time":"","timezone":"","mandatory":false,"quote":"","file":"","page":1,"clause":""}],"evaluation":[{"criterion":"","effective":"","superseded":null,"changedBy":null,"text":"","quote":"","file":"","page":1,"clause":""}]}`,
    commercial: `{"commercialRisks":[{"title":"","text":"","severity":"high|medium|low","action":"","quote":"","file":"","page":1,"clause":"","stage":"commercial"}]}`,
  };
  const definitions: Record<ExtractionSection, string> = {
    submission:
      "This call extracts mandatory submission only. Mandatory submission means anything that must be done or supplied with the tender, including appendices, footnotes and returnable tables, as amended by addenda. Also extract preparatory steps required to receive addenda, such as registering an intention to tender, and keep their citations. Return one item per distinct obligation. Keep text as a short title and put the full requirement sentence in the quote. Do not truncate a title mid-word. Keep thresholds, quantities, signatures and time limits. If the source says an offer or document is optional, alternative, or may be submitted, mark it optional even if a later sentence says it must be clearly identified. If a document must be submitted and only a subsection is optional, keep the document required. Exclude optional, desirable and for-information items, or return them with required false. Do not list insurance the principal or head contractor maintains as a tenderer obligation. Set profileCheck to the capability being tested, or document when the tenderer must complete, sign, submit or attach a document. Classify attendance itself separately from a requirement to submit attendance evidence. Each returnable needs a short document name, a separate description, required status required|conditional|optional, and stage submission. Do not list individual pricing-table line items as separate returnables; nest them under the parent pricing schedule.",
    conditions:
      "This call extracts pre-award, post-award and missing documents only. Pre-award means after closing and before award. Post-award means after award or before or during performance. Do not put mandatory submission items here. Do not put commercial risks here. Return one item per distinct obligation. For each missing document return a short name and a separate explanation.",
    dates:
      "This call extracts identification, dates and evaluation only. issuingOrganisation is the party inviting tenders and receiving submissions. headContractPrincipal is the separate end client if different. A questions deadline is not the tender closing date. Put the calendar date in effective, the clock time in time, and the timezone in timezone. Carry whether a site visit is mandatory. Quote enough adjacent text for short evaluation table rows, or quote the whole row. Evaluation weights should be complete.",
    commercial:
      "This call extracts commercial risks only. Commercial risks belong only in commercial risks, not in post-award obligations. Give each risk a short title, severity high|medium|low, and a suggested mitigation or clarification action.",
  };
  return `You are a careful Australian tender reviewer. Read every page. Return JSON only.
Addenda override base documents. A questions deadline is not the tender closing date.
Each item needs a verbatim quote, plus the file name and page from the nearest [file p.N] marker, plus the governing clause.
Quotes may be short when they are a complete table row. Otherwise keep quotes to at most 25 words.
Do not invent quotes. Do not mention internal JSON field names in any user-facing text.
${definitions[section]}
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
    throw new ProviderRequestError(response.status, detail);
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
      principal: typeof parsed.principal === "string" ? parsed.principal : metadataValue(parsed.issuingOrganisation) || "",
      tenderTitle: metadataValue(parsed.tenderTitle) || (typeof parsed.tenderTitle === "string" ? parsed.tenderTitle : ""),
      reference: metadataValue(parsed.reference) || (typeof parsed.reference === "string" ? parsed.reference : ""),
      issuingOrganisation: metadataValue(parsed.issuingOrganisation) || (typeof parsed.issuingOrganisation === "string" ? parsed.issuingOrganisation : ""),
      headContractPrincipal: metadataValue(parsed.headContractPrincipal) || (typeof parsed.headContractPrincipal === "string" ? parsed.headContractPrincipal : ""),
      contractForm: metadataValue(parsed.contractForm) || (typeof parsed.contractForm === "string" ? parsed.contractForm : ""),
      metadata: {
        tenderTitle: metadataItem(parsed.tenderTitle),
        reference: metadataItem(parsed.reference),
        issuingOrganisation: metadataItem(parsed.issuingOrganisation),
        headContractPrincipal: metadataItem(parsed.headContractPrincipal),
        contractForm: metadataItem(parsed.contractForm),
      },
      mandatorySubmission: items(parsed.mandatorySubmission, "submission"),
      preAward: items(parsed.preAward, "pre_award"),
      postAward: items(parsed.postAward, "post_award"),
      missingDocuments: items(parsed.missingDocuments),
      dates: {
        closing: dateItem(parsed.dates?.closing),
        questions: dateItem(parsed.dates?.questions),
        siteVisit: dateItem(parsed.dates?.siteVisit),
        validity: dateItem(parsed.dates?.validity),
        contractTerm: dateItem(parsed.dates?.contractTerm),
      },
      otherDates: otherDateItems(parsed.otherDates),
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
      commercialRisks: riskItems(parsed.commercialRisks),
      returnables: returnableItems(parsed.returnables),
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
    tenderTitle: "",
    reference: "",
    issuingOrganisation: "",
    headContractPrincipal: "",
    contractForm: "",
    metadata: {
      tenderTitle: null,
      reference: null,
      issuingOrganisation: null,
      headContractPrincipal: null,
      contractForm: null,
    },
    mandatorySubmission: [],
    preAward: [],
    postAward: [],
    missingDocuments: [],
    dates: { closing: null, questions: null, siteVisit: null, validity: null, contractTerm: null },
    otherDates: [],
    evaluation: [],
    commercialRisks: [],
    returnables: [],
  };
}

function applySection(target: StructuredExtraction, section: ExtractionSection, part: Partial<StructuredExtraction>): void {
  if (section === "submission") {
    target.mandatorySubmission = items(part.mandatorySubmission, "submission");
    target.returnables = returnableItems(part.returnables);
  } else if (section === "conditions") {
    target.preAward = items(part.preAward, "pre_award");
    target.postAward = items(part.postAward, "post_award");
    target.missingDocuments = items(part.missingDocuments);
  } else if (section === "dates") {
    const parsed = parseExtraction(JSON.stringify(part));
    target.principal = parsed?.principal || (typeof part.principal === "string" ? part.principal : "");
    target.tenderTitle = parsed?.tenderTitle ?? "";
    target.reference = parsed?.reference ?? "";
    target.issuingOrganisation = parsed?.issuingOrganisation ?? "";
    target.headContractPrincipal = parsed?.headContractPrincipal ?? "";
    target.contractForm = parsed?.contractForm ?? "";
    target.metadata = parsed?.metadata ?? target.metadata;
    target.dates = {
      closing: dateItem(part.dates?.closing),
      questions: dateItem(part.dates?.questions),
      siteVisit: dateItem(part.dates?.siteVisit),
      validity: dateItem(part.dates?.validity),
      contractTerm: dateItem(part.dates?.contractTerm),
    };
    target.otherDates = otherDateItems(part.otherDates);
    target.evaluation = Array.isArray(part.evaluation) ? parseExtraction(JSON.stringify({ evaluation: part.evaluation }))?.evaluation ?? [] : [];
  } else {
    target.commercialRisks = riskItems(part.commercialRisks);
  }
}

function items(value: unknown, stage?: ItemStage): CitedItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const shaped = itemShape(item, stage);
    return shaped ? [shaped] : [];
  });
}

function itemShape(value: unknown, stage?: ItemStage): CitedItem | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.quote !== "string" || typeof item.file !== "string" || typeof item.page !== "number") return null;
  const text = typeof item.text === "string" ? item.text : typeof item.name === "string" ? item.name : item.quote;
  const declared = item.stage === "submission" || item.stage === "pre_award" || item.stage === "post_award" || item.stage === "commercial" ? item.stage : stage;
  return {
    text: stripInternalNames(text),
    quote: item.quote,
    file: item.file,
    page: item.page,
    clause: typeof item.clause === "string" ? item.clause : null,
    stage: declared,
    required: item.required === false ? false : true,
    profileCheck: profileCheckOf(item.profileCheck, text),
    thresholdMillions: typeof item.thresholdMillions === "number" ? item.thresholdMillions : null,
    name: typeof item.name === "string" ? item.name : undefined,
    explanation: typeof item.explanation === "string" ? item.explanation : undefined,
  };
}

function profileCheckOf(value: unknown, text: string): CitedItem["profileCheck"] {
  if (
    value === "public_liability" ||
    value === "workers_compensation" ||
    value === "professional_indemnity" ||
    value === "electrical_licence" ||
    value === "plumbing_licence" ||
    value === "builder_registration" ||
    value === "document"
  ) {
    return value;
  }
  if (/\b(?:complete|sign|submit|attach|lodge|prepare)\b/i.test(text)) return "document";
  return "document";
}

function returnableItems(value: unknown): CitedReturnable[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const shaped = itemShape(entry, "submission");
    if (!shaped) return [];
    const item = entry as Record<string, unknown>;
    const name = typeof item.name === "string" && item.name.trim() ? item.name.trim() : shaped.text;
    const requiredStatus =
      item.required === "conditional" || item.required === "optional" || item.required === false
        ? item.required === "conditional"
          ? "conditional"
          : "optional"
        : "required";
    return [{
      ...shaped,
      name: stripInternalNames(name),
      description: typeof item.description === "string" ? stripInternalNames(item.description) : shaped.text,
      requiredStatus,
      text: stripInternalNames(name),
    }];
  });
}

function riskItems(value: unknown): CitedRisk[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const shaped = itemShape(entry, "commercial");
    if (!shaped) return [];
    const item = entry as Record<string, unknown>;
    const severity = item.severity === "high" || item.severity === "low" ? item.severity : "medium";
    const title = typeof item.title === "string" && item.title.trim() ? item.title.trim() : shaped.text;
    return [{
      ...shaped,
      title: stripInternalNames(title),
      severity,
      action: typeof item.action === "string" ? stripInternalNames(item.action) : "Seek clarification before pricing.",
    }];
  });
}

function otherDateItems(value: unknown): Array<CitedDate & { type: string; label: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const date = dateItem(entry);
    if (!date || !entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    return [{
      ...date,
      type: typeof item.type === "string" ? item.type : "other",
      label: typeof item.label === "string" ? item.label : typeof item.type === "string" ? item.type : "Other date",
    }];
  });
}

function metadataItem(value: unknown): CitedMetadata | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  if (typeof item.value !== "string" || typeof item.quote !== "string" || typeof item.file !== "string" || typeof item.page !== "number") return null;
  return { value: item.value, quote: item.quote, file: item.file, page: item.page, clause: typeof item.clause === "string" ? item.clause : null };
}

function metadataValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof (value as { value?: unknown }).value === "string") return (value as { value: string }).value;
  return "";
}

function stripInternalNames(value: string): string {
  return value.replace(/\b(?:mandatorySubmission|preAward|postAward|commercialRisks|findingClass|hard_blocker)\b/g, "").replace(/\s+/g, " ").trim();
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
    clause: typeof item.clause === "string" ? item.clause : null,
    mandatory: typeof item.mandatory === "boolean" ? item.mandatory : undefined,
    timezone: typeof item.timezone === "string" ? item.timezone : null,
    time: typeof item.time === "string" ? item.time : null,
  };
}

