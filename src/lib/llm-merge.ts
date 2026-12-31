import { extractEvaluationCriteria } from "./evaluation";
import { normaliseDateParts } from "./normalised-date";
import { deriveTitle } from "./derive-title";
import { acceptablePrincipal, parseAuDate, type ParsedTender } from "./parser";
import { verifyQuoteDetailed } from "./quote-verify";
import type { CitedItem, CitedReturnable, CitedRisk, StructuredExtraction } from "./structured-extract";
import { applyReconciledEvaluation } from "./reconcile";
import { obligationKind, shortTitle } from "./requirement-extract";
import { isOptionalRequirement } from "./modality";
import type { Citation, DateItem, PageText, RedFlag, ScheduleItem } from "./types";

type MergeStats = { returned: number; verified: number; relocated: number; discarded: number };

export function mergeStructuredExtraction(
  parsed: ParsedTender,
  extraction: StructuredExtraction & { failedSections?: string[] },
  pages: PageText[],
): { parsed: ParsedTender; unverified: string[]; stats: Record<string, MergeStats> } {
  const unverified: string[] = [];
  const stats: Record<string, MergeStats> = {};
  const cite = (section: string, quote: string, file: string, page: number, label: string, clause?: string | null): Citation | null => {
    bump(stats, section, "returned");
    const verified = verifyQuoteDetailed(pages, { quote, file, page, clause });
    if (!verified) {
      bump(stats, section, "discarded");
      unverified.push(label);
      return null;
    }
    bump(stats, section, "verified");
    if (verified.relocated) bump(stats, section, "relocated");
    return verified.citation;
  };

  const failed = new Set(extraction.failedSections ?? []);
  const ruleObligations = [...(parsed.obligations ?? [])];
  const ruleDates = [...parsed.dates];
  const ruleSchedules = [...parsed.schedules];
  const ruleFlags = [...parsed.redFlags];
  const ruleEvaluation = [...(parsed.evaluationCriteria ?? [])];
  parsed.secondaryChecks = [];

  if (!failed.has("dates")) applyMetadata(parsed, extraction, pages, cite);

  const submission = failed.has("submission")
    ? ruleObligations.filter((item) => item.findingClass === "hard_blocker")
    : verifiedItems(extraction.mandatorySubmission, "hard_blocker", "submission", cite);
  const conditions = failed.has("conditions")
    ? ruleObligations.filter((item) => item.findingClass !== "hard_blocker")
    : [
        ...verifiedItems(extraction.preAward, "pre_award", "conditions", cite),
        ...verifiedItems(extraction.postAward, "post_award", "conditions", cite),
      ];

  parsed.obligations = reconcileStages([...submission, ...conditions]);

  if (!failed.has("submission") || !failed.has("conditions")) {
    parsed.aiCanonical = true;
    for (const item of ruleObligations) {
      if (parsed.obligations.some((obligation) => sameFinding(obligation, item))) continue;
      if (isBoilerplate(item.requirement) || isPricingLine(item.requirement) || isOptionalOrSuperseded(item.requirement, item.detail)) continue;
      parsed.secondaryChecks.push({
        id: `secondary-${item.id}`,
        requirement: item.requirement,
        detail: item.detail,
        citation: item.citation,
      });
    }
    for (const item of parsed.schedules.filter((schedule) => schedule.required)) {
      if (parsed.obligations.some((obligation) => sameText(obligation.requirement, item.name))) continue;
      if (isBoilerplate(item.name) || isPricingLine(item.name)) continue;
      parsed.secondaryChecks.push({
        id: `secondary-${item.id}`,
        requirement: item.name,
        detail: item.citation?.excerpt ?? item.name,
        citation: item.citation ?? null,
      });
    }
  }

  parsed.dates = failed.has("dates") ? ruleDates : mergeDates(ruleDates, extraction, cite);
  parsed.evaluationCriteria = failed.has("dates")
    ? ruleEvaluation
    : mergeEvaluation(extraction, ruleEvaluation, pages, cite);
  parsed.evaluationCriteria = applyReconciledEvaluation(parsed.evaluationCriteria ?? [], pages);

  parsed.redFlags = failed.has("commercial")
    ? ruleFlags
    : extraction.commercialRisks.flatMap((item, index) => verifiedRisk(item, index, cite)).sort(bySeverity);

  if (failed.has("submission")) {
    parsed.schedules = ruleSchedules;
  } else {
    parsed.schedules = mergeReturnables(extraction.returnables, parsed.obligations, cite);
  }

  const missing = extraction.missingDocuments.flatMap((item) => {
    const citation = cite("conditions", item.quote, item.file, item.page, item.text, item.clause);
    return citation ? [item.text] : [];
  });
  if (missing.length) parsed.missingAddendum = missing.some((item) => /addendum/i.test(item));

  for (const [section, value] of Object.entries(stats)) {
    console.info("Quote verification", section, value.returned, value.verified, value.relocated, value.discarded);
  }

  return { parsed, unverified, stats };
}

export function missingFromExtraction(extraction: StructuredExtraction, pages: PageText[]) {
  const cited = extraction.missingDocuments.flatMap((item) => {
    const citation = verifyQuoteDetailed(pages, item)?.citation ?? null;
    const name = item.name?.trim() || item.text;
    const explanation = item.explanation?.trim() || item.text;
    return citation ? [{ text: name, citation, name, explanation }] : [];
  });
  if (!cited.length) return null;
  return {
    title: "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS",
    detail: "The tender refers to documents that were not supplied. This is not a pass.",
    references: cited.map((item) => item.name ?? item.text),
    citation: cited[0]?.citation ?? null,
    items: cited,
  };
}

function applyMetadata(
  parsed: ParsedTender,
  extraction: StructuredExtraction,
  pages: PageText[],
  cite: (section: string, quote: string, file: string, page: number, label: string, clause?: string | null) => Citation | null,
) {
  const verified = (field: StructuredExtraction["metadata"]["tenderTitle"], fallback: string) => {
    if (!field) return fallback;
    const citation = cite("dates", field.quote, field.file, field.page, field.value, field.clause);
    if (!citation) return fallback;
    const haystack = pages.map((page) => page.text).join("\n").toLowerCase();
    if (field.value && !haystack.includes(field.value.toLowerCase().slice(0, Math.min(24, field.value.length)))) return fallback;
    return field.value;
  };
  const title = verified(extraction.metadata.tenderTitle, extraction.tenderTitle || parsed.tenderTitle);
  if (title) parsed.tenderTitle = deriveTitle(title);
  const reference = verified(extraction.metadata.reference, extraction.reference || parsed.reference || "");
  if (reference) parsed.reference = reference;
  const issuer = verified(extraction.metadata.issuingOrganisation, extraction.issuingOrganisation || extraction.principal);
  if (acceptablePrincipal(parsed.principal)) {
    parsed.issuingOrganisation = parsed.issuingOrganisation ?? parsed.principal;
  } else if (issuer && acceptablePrincipal(issuer)) {
    parsed.principal = issuer;
    parsed.issuingOrganisation = issuer;
  } else if (extraction.principal && acceptablePrincipal(extraction.principal)) {
    parsed.principal = extraction.principal;
  }
  const head = verified(extraction.metadata.headContractPrincipal, extraction.headContractPrincipal);
  if (head) parsed.headContractPrincipal = head;
  const form = verified(extraction.metadata.contractForm, extraction.contractForm);
  if (form) parsed.contractForm = form;
}

function verifiedItems(
  items: CitedItem[],
  findingClass: "hard_blocker" | "pre_award" | "post_award",
  section: string,
  cite: (section: string, quote: string, file: string, page: number, label: string, clause?: string | null) => Citation | null,
) {
  return items.flatMap((item, index) => {
    if (item.required === false) return [];
    const citation = cite(section, item.quote, item.file, item.page, item.text, item.clause);
    if (!citation) return [];
    return [{
      id: `${findingClass}-${index + 1}`,
      requirement: item.text,
      title: shortTitle(item.text),
      detail: item.quote,
      findingClass: guardedFindingClass(stageToFinding(reconcileStage(item, findingClass)), `${item.text} ${item.quote}`),
      citation,
      profileCheck: item.profileCheck ?? "document",
      kind: obligationKind(`${item.text} ${item.quote}`),
    }];
  });
}

function verifiedRisk(
  item: CitedRisk,
  index: number,
  cite: (section: string, quote: string, file: string, page: number, label: string, clause?: string | null) => Citation | null,
): RedFlag[] {
  const citation = cite("commercial", item.quote, item.file, item.page, item.text, item.clause);
  if (!citation) return [];
  return [{
    id: `llm-risk-${index + 1}`,
    title: item.title || item.text,
    severity: item.severity,
    findingClass: "commercial",
    detail: item.action ? `${item.text} ${item.action}` : item.text,
    citation,
  }];
}

function mergeReturnables(
  items: CitedReturnable[],
  obligations: ParsedTender["obligations"],
  cite: (section: string, quote: string, file: string, page: number, label: string, clause?: string | null) => Citation | null,
): ScheduleItem[] {
  const kept: ScheduleItem[] = [];
  for (const [index, item] of items.entries()) {
    if (isPricingLine(item.name) || isPricingLine(item.text)) {
      const parent = kept.find((schedule) => /pric|schedule of rates|bill of quantities/i.test(schedule.name));
      if (parent) {
        parent.lineItems = [...(parent.lineItems ?? []), item.name];
        continue;
      }
    }
    const citation = cite("submission", item.quote, item.file, item.page, item.name, item.clause);
    if (!citation) continue;
    if (kept.some((existing) => sameText(existing.name, item.name))) continue;
    const matched = obligations.find((obligation) => sameDocument(obligation.requirement, item.name));
    let requiredStatus = classifyReturnable(`${item.name}. ${item.quote}. ${citation.excerpt}. ${item.description}`, item.requiredStatus, item.name);
    if (matched?.findingClass === "hard_blocker" && requiredStatus === "required") requiredStatus = "required";
    if (matched?.findingClass === "hard_blocker" && !/\b(?:if applicable|where applicable|where subcontracting|if imported fill)\b/i.test(item.quote)) {
      requiredStatus = "required";
    }
    if (matched && requiredStatus === "optional") continue;
    kept.push({
      id: `ret-${index + 1}`,
      name: item.name,
      description: item.description,
      required: requiredStatus === "required",
      requiredStatus,
      stage: item.stage ?? "submission",
      citation,
    });
  }
  return kept;
}

export function classifyReturnable(
  source: string,
  declared?: ScheduleItem["requiredStatus"],
  documentName?: string,
): NonNullable<ScheduleItem["requiredStatus"]> {
  if (/\[\s*optional\s*\]|\(\s*optional\s*\)/i.test(source) && !/\[\s*required\s*\]|\(\s*required\s*\)/i.test(source)) return "optional";
  if (/\[\s*required\s*\]|\(\s*required\s*\)|\[\s*mandatory\s*\]/i.test(source)) return "required";
  const sentences = source.split(/(?<=[.;])\s+/).map((sentence) => sentence.trim()).filter(Boolean);
  const documentSentences = sentences.filter((sentence) => refersToDocument(sentence, documentName) || sentences.length <= 3);
  const subsectionOnly = (sentence: string) =>
    /\b(?:line item|subsection|optional part|optional line|where included|if included|if the tenderer includes)\b/i.test(sentence);
  const unconditional = documentSentences.some(
    (sentence) =>
      !subsectionOnly(sentence) &&
      /\b(?:must|shall|is required|are required|mandatory)\b/i.test(sentence) &&
      /\b(?:submit|submitted|lodge|lodged|return|returned|include with|with the tender|must be submitted)\b/i.test(sentence) &&
      !/\b(?:optional|alternative offer|alternative tender|may submit|may be submitted|if applicable|where applicable|where subcontracting|if subcontracting|if imported fill|if the tenderer proposes)\b/i.test(sentence),
  );
  if (unconditional) return "required";
  const optionalDocument = documentSentences.some(
    (sentence) =>
      !subsectionOnly(sentence) &&
      refersToDocument(sentence, documentName) &&
      /\b(?:is optional|are optional|optional returnable|may submit|may be submitted)\b/i.test(sentence) &&
      !/\b(?:not optional|mandatory|must|shall|required)\b/i.test(sentence),
  );
  if (optionalDocument) return "optional";
  const conditionalDocument = documentSentences.some(
    (sentence) =>
      !subsectionOnly(sentence) &&
      refersToDocument(sentence, documentName) &&
      /\b(?:if applicable|where applicable|where subcontracting|if subcontracting|if imported fill|if the tenderer proposes|if tendering|if the tenderer chooses)\b/i.test(sentence),
  );
  if (conditionalDocument) return "conditional";
  if (declared === "optional" || declared === "conditional") return declared;
  return declared ?? "required";
}

function refersToDocument(sentence: string, documentName?: string): boolean {
  if (!documentName) return true;
  const generic = new Set(["schedule", "form", "tender", "returnable", "document", "the", "and", "for", "with"]);
  const tokens = documentName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 2 && !generic.has(token));
  const lower = sentence.toLowerCase();
  if (!tokens.length) return lower.includes(documentName.toLowerCase());
  return tokens.every((token) => lower.includes(token));
}

function sameDocument(left: string, right: string): boolean {
  return sameText(left, right) || tokenOverlap(left, right) >= 0.6;
}

function mergeDates(
  ruleDates: DateItem[],
  extraction: StructuredExtraction,
  cite: (section: string, quote: string, file: string, page: number, label: string, clause?: string | null) => Citation | null,
): DateItem[] {
  const mapping: Array<[string, StructuredExtraction["dates"]["closing"], string]> = [
    ["closing", extraction.dates.closing, "Tender closing"],
    ["questions", extraction.dates.questions, "Q&A / clarification deadline"],
    ["briefing", extraction.dates.siteVisit, "Briefing / site visit"],
    ["validity", extraction.dates.validity, "Tender validity"],
    ["term", extraction.dates.contractTerm, "Contract term"],
  ];
  const next = [...ruleDates];
  for (const [id, extracted, label] of mapping) {
    if (!extracted) continue;
    const citation = cite("dates", extracted.quote, extracted.file, extracted.page, label, extracted.clause);
    if (!citation) continue;
    const rule = ruleDates.find((item) => item.id === id);
    if (rule && parseAuDate(rule.value) && parseAuDate(extracted.effective) && parseAuDate(rule.value)?.getTime() !== parseAuDate(extracted.effective)?.getTime()) {
      console.info("Rule date disagreement", id);
    }
    const normalised = normaliseDateParts(extracted.effective, extracted.time, extracted.timezone ?? rule?.timezone, extracted.quote);
    const item: DateItem = {
      id,
      label,
      value: normalised.display || extracted.effective,
      timezone: normalised.time ? normalised.timezone ?? extracted.timezone ?? rule?.timezone ?? null : null,
      date: normalised.date,
      time: normalised.time,
      mandatory: extracted.mandatory ?? (id === "closing" || (id === "briefing" && /mandatory/i.test(extracted.quote))),
      citation,
      calendarNote: null,
      supersededValue: extracted.superseded.join("; ") || rule?.supersededValue || null,
      supersededValues: extracted.superseded.length ? extracted.superseded : rule?.supersededValues ?? null,
      supersededBy: extracted.changedBy ?? rule?.supersededBy ?? null,
      supersededCitation: rule?.supersededCitation ?? null,
      verificationWarning: documentDateConflict(extracted) ? "Two verified statements in the documents disagree on this date. Check the cited pages." : null,
    };
    const index = next.findIndex((entry) => entry.id === id);
    if (index >= 0) next[index] = item;
    else next.push(item);
  }
  for (const extra of extraction.otherDates) {
    const citation = cite("dates", extra.quote, extra.file, extra.page, extra.label, extra.clause);
    if (!citation) continue;
    const id = extra.type === "validity" ? "validity" : extra.type || extra.label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    if (next.some((item) => sameDateEvent(item, { id, label: extra.label, value: extra.effective, date: extra.effective, time: extra.time }))) continue;
    const normalised = normaliseDateParts(extra.effective, extra.time, extra.timezone, extra.quote);
    next.push({
      id,
      label: extra.label,
      value: normalised.display || extra.effective,
      timezone: normalised.time ? normalised.timezone ?? extra.timezone ?? null : null,
      date: normalised.date,
      time: normalised.time,
      mandatory: extra.mandatory ?? false,
      citation,
      calendarNote: null,
    });
  }
  return dedupeDateItems(next);
}

function mergeEvaluation(
  extraction: StructuredExtraction,
  ruleEvaluation: ParsedTender["evaluationCriteria"],
  pages: PageText[],
  cite: (section: string, quote: string, file: string, page: number, label: string, clause?: string | null) => Citation | null,
) {
  const verified = extraction.evaluation.flatMap((item, index) => {
    const citation = cite("dates", item.quote || `${item.criterion} ${item.effective}`, item.file, item.page, item.criterion, item.clause);
    if (!citation) return [];
    return [{
      id: `eval-${index + 1}`,
      criterion: item.criterion,
      weighting: item.effective,
      citation,
      supersededBy: item.changedBy,
    }];
  });
  const weights = verified.map((item) => Number.parseFloat(item.weighting)).filter((value) => Number.isFinite(value));
  const sum = weights.reduce((total, value) => total + value, 0);
  if (weights.length && Math.abs(sum - 100) > 0.5) {
    for (const rule of ruleEvaluation.length ? ruleEvaluation : extractEvaluationCriteria(pages)) {
      if (verified.some((item) => sameText(item.criterion, rule.criterion))) continue;
      verified.push({ ...rule, supersededBy: rule.supersededBy ?? null });
    }
  }
  return verified;
}

function reconcileStages<T extends { requirement: string; detail: string; findingClass: "hard_blocker" | "pre_award" | "post_award" }>(items: T[]): T[] {
  const kept: T[] = [];
  for (const item of items) {
    const stage = inferStage(`${item.requirement} ${item.detail}`, item.findingClass);
    const next = { ...item, findingClass: stage };
    const duplicate = kept.findIndex((existing) => sameText(existing.requirement, next.requirement) || (tokenOverlap(existing.requirement, next.requirement) >= 0.6 && tokenOverlap(existing.detail, next.detail) >= 0.8));
    if (duplicate >= 0) {
      kept[duplicate] = next.findingClass === "hard_blocker" ? next : kept[duplicate];
      continue;
    }
    kept.push(next);
  }
  return kept;
}

function reconcileStage(item: CitedItem, fallback: "hard_blocker" | "pre_award" | "post_award") {
  return inferStage(`${item.text} ${item.quote}`, item.stage === "submission" ? "hard_blocker" : item.stage === "pre_award" || item.stage === "post_award" ? item.stage : fallback);
}

function inferStage(text: string, fallback: "hard_blocker" | "pre_award" | "post_award"): "hard_blocker" | "pre_award" | "post_award" {
  const cleaned = text.replace(/\b(?:separate from|other than|not)\b[^.]{0,80}\b(?:lodged with|with the tender)\b/gi, " ");
  if (/\b(?:if successful|before the contract is executed|before contract execution|prior to award|before award|before execution)\b/i.test(cleaned)) return "pre_award";
  if (/\b(?:before commencing|prior to commencement|after award|during the works|before starting)\b/i.test(cleaned)) return "post_award";
  if (/\b(?:with the tender|at lodgement|with the submission|lodged with|returnable schedule)\b/i.test(cleaned)) {
    if (isOptionalRequirement(cleaned)) return "pre_award";
    return "hard_blocker";
  }
  return fallback;
}

function guardedFindingClass(
  findingClass: "hard_blocker" | "pre_award" | "post_award",
  text: string,
): "hard_blocker" | "pre_award" | "post_award" {
  if (findingClass === "hard_blocker" && (isOptionalRequirement(text) || /\b(?:if applicable|where applicable|optional|alternative offer)\b/i.test(text))) {
    return "pre_award";
  }
  return findingClass;
}

function sameDateEvent(
  left: { id: string; label: string; value: string; date?: string | null; time?: string | null },
  right: { id: string; label: string; value: string; date?: string | null; time?: string | null },
): boolean {
  if (left.id === right.id) return true;
  const leftWhen = `${left.date ?? left.value}|${(left.time ?? "").toLowerCase()}`;
  const rightWhen = `${right.date ?? right.value}|${(right.time ?? "").toLowerCase()}`;
  if (leftWhen !== rightWhen) return false;
  const briefing = (value: string) => /briefing|site visit|site inspection/i.test(value);
  return briefing(`${left.id} ${left.label}`) && briefing(`${right.id} ${right.label}`);
}

function dedupeDateItems(dates: DateItem[]): DateItem[] {
  const kept: DateItem[] = [];
  for (const item of dates) {
    const duplicate = kept.findIndex((existing) => sameDateEvent(existing, item));
    if (duplicate < 0) {
      kept.push(item);
      continue;
    }
    if (item.mandatory && !kept[duplicate].mandatory) kept[duplicate] = item;
  }
  return kept;
}

function stageToFinding(stage: "hard_blocker" | "pre_award" | "post_award") {
  return stage;
}

function documentDateConflict(extracted: NonNullable<StructuredExtraction["dates"]["closing"]>): boolean {
  return extracted.superseded.length > 1 && !extracted.changedBy;
}

function sameFinding(
  left: { requirement: string; detail: string; citation: Citation },
  right: { requirement: string; detail: string; citation: Citation },
): boolean {
  if (sameText(left.requirement, right.requirement)) return true;
  if (left.citation.fileName && right.citation.fileName && left.citation.fileName === right.citation.fileName && left.citation.page === right.citation.page) {
    if (tokenOverlap(left.detail, right.detail) >= 0.6 || tokenOverlap(left.requirement, right.requirement) >= 0.6) return true;
  }
  return tokenOverlap(`${left.requirement} ${left.detail}`, `${right.requirement} ${right.detail}`) >= 0.72;
}

function sameText(a: string, b: string): boolean {
  return tokenOverlap(a, b) >= 0.8 || normalise(a) === normalise(b);
}

function tokenOverlap(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.length || !right.length) return 0;
  const set = new Set(left);
  const hits = right.filter((token) => set.has(token)).length;
  return hits / Math.max(left.length, right.length);
}

function tokens(value: string): string[] {
  return normalise(value).split(" ").filter((token) => token.length > 2);
}

function normalise(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

function isBoilerplate(value: string): boolean {
  return /^(?:contents|introduction|definitions|conditions of tendering|request for tender)$/i.test(value.trim()) || value.split(" ").length <= 2 && /schedule|appendix|annexure/i.test(value);
}

function isPricingLine(value: string): boolean {
  return /\b(?:pricing line|rate only|provisional sum item|item\s+\d+\.\d+)\b/i.test(value);
}

function isOptionalOrSuperseded(requirement: string, detail: string): boolean {
  return /\b(?:optional|desirable|for information|if applicable|superseded|withdrawn)\b/i.test(`${requirement} ${detail}`);
}

function bySeverity(a: RedFlag, b: RedFlag): number {
  const rank = { high: 0, medium: 1, low: 2 };
  return rank[a.severity] - rank[b.severity];
}

function bump(stats: Record<string, MergeStats>, section: string, key: keyof MergeStats) {
  stats[section] ??= { returned: 0, verified: 0, relocated: 0, discarded: 0 };
  stats[section][key] += 1;
}

export function wrapAtWordBoundary(value: string, max: number): string {
  if (value.length <= max) return value;
  const slice = value.slice(0, max);
  const space = slice.lastIndexOf(" ");
  return (space > 12 ? slice.slice(0, space) : slice).trim();
}