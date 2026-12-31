import { parseAuDate, type ParsedTender } from "./parser";
import { verifyQuote } from "./quote-verify";
import type { StructuredExtraction } from "./structured-extract";
import type { Citation, DateItem, PageText, RedFlag, ScheduleItem } from "./types";

export function mergeStructuredExtraction(
  parsed: ParsedTender,
  extraction: StructuredExtraction & { failedSections?: string[] },
  pages: PageText[],
): { parsed: ParsedTender; unverified: string[] } {
  const unverified: string[] = [];
  const cite = (quote: string, file: string, page: number, label: string): Citation | null => {
    const citation = verifyQuote(pages, { quote, file, page });
    if (!citation) unverified.push(label);
    return citation;
  };

  if (!extraction.failedSections?.includes("dates") && extraction.principal && !/not clearly named/i.test(extraction.principal)) {
    parsed.principal = extraction.principal;
  }

  const failed = new Set(extraction.failedSections ?? []);
  const ruleObligations = [...(parsed.obligations ?? [])];
  const ruleDates = [...parsed.dates];
  const ruleSchedules = [...parsed.schedules];
  const ruleFlags = [...parsed.redFlags];
  const ruleEvaluation = [...(parsed.evaluationCriteria ?? [])];
  parsed.obligations = [
    ...(failed.has("submission")
      ? ruleObligations.filter((item) => item.findingClass === "hard_blocker")
      : verifiedItems(extraction.mandatorySubmission, "hard_blocker", cite)),
    ...(failed.has("conditions")
      ? ruleObligations.filter((item) => item.findingClass !== "hard_blocker")
      : [
          ...verifiedItems(extraction.preAward, "pre_award", cite),
          ...verifiedItems(extraction.postAward, "post_award", cite),
        ]),
  ];
  for (const item of ruleObligations) {
    if (item.findingClass !== "hard_blocker") continue;
    if (parsed.obligations.some((obligation) => similar(obligation.requirement, item.requirement))) continue;
    parsed.obligations.push({ ...item, detail: `rule-detected, check. ${item.detail}` });
  }
  const ruleMandatory = (parsed.schedules ?? []).filter((item) => item.required);
  for (const item of ruleMandatory) {
    const already = parsed.obligations.some((obligation) => similar(obligation.requirement, item.name));
    if (!already) {
      parsed.obligations.push({
        id: `rule-${item.id}`,
        requirement: item.name,
        detail: `rule-detected, check. ${item.citation?.excerpt ?? item.name}`,
        findingClass: "hard_blocker",
        citation: item.citation ?? { page: null, clause: null, excerpt: item.name },
      });
    }
  }

  parsed.dates = failed.has("dates") ? ruleDates : mergeDates(parsed.dates, extraction, cite);
  parsed.evaluationCriteria = failed.has("dates") ? ruleEvaluation : extraction.evaluation.flatMap((item, index) => {
    const citation = cite(item.quote, item.file, item.page, item.criterion);
    if (!citation) return [];
    return [{
      id: `eval-${index + 1}`,
      criterion: item.criterion,
      weighting: item.effective,
      citation,
      supersededBy: item.changedBy,
    }];
  });

  parsed.redFlags = failed.has("commercial") ? ruleFlags : extraction.commercialRisks.flatMap((item, index) => {
    const citation = cite(item.quote, item.file, item.page, item.text);
    if (!citation) return [];
    const flag: RedFlag = {
      id: `llm-risk-${index + 1}`,
      title: item.text.slice(0, 80),
      severity: "medium",
      findingClass: "commercial",
      detail: item.quote,
      citation,
    };
    return [flag];
  });

  const checklist = ruleSchedules.filter((item) => isChecklistRow(item.name));
  if (failed.has("submission")) {
    parsed.schedules = ruleSchedules;
  }
  const llmReturnables = failed.has("submission") ? [] : extraction.returnables.flatMap((item, index) => {
    const citation = cite(item.quote, item.file, item.page, item.text);
    if (!citation || !isChecklistRow(item.text)) return [];
    const schedule: ScheduleItem = { id: `ret-${index + 1}`, name: item.text, required: true, citation };
    return [schedule];
  });
  if (!failed.has("submission")) parsed.schedules = dedupeSchedules([...llmReturnables, ...checklist]);

  const missing = extraction.missingDocuments.flatMap((item) => {
    const citation = cite(item.quote, item.file, item.page, item.text);
    return citation ? [item.text] : [];
  });
  if (missing.length) {
    parsed.missingAddendum = missing.some((item) => /addendum/i.test(item));
  }

  return { parsed, unverified };
}

export function missingFromExtraction(extraction: StructuredExtraction, pages: PageText[]) {
  const references = extraction.missingDocuments
    .filter((item) => verifyQuote(pages, item))
    .map((item) => item.text);
  if (!references.length) return null;
  const first = extraction.missingDocuments.find((item) => verifyQuote(pages, item));
  return {
    title: "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS",
    detail: "The tender refers to documents that were not supplied. This is not a pass.",
    references,
    citation: first ? verifyQuote(pages, first) : null,
  };
}

function verifiedItems(
  items: StructuredExtraction["mandatorySubmission"],
  findingClass: "hard_blocker" | "pre_award" | "post_award",
  cite: (quote: string, file: string, page: number, label: string) => Citation | null,
) {
  return items.flatMap((item, index) => {
    const citation = cite(item.quote, item.file, item.page, item.text);
    if (!citation) return [];
    return [{
      id: `${findingClass}-${index + 1}`,
      requirement: item.text,
      detail: item.quote,
      findingClass,
      citation,
    }];
  });
}

function mergeDates(
  ruleDates: DateItem[],
  extraction: StructuredExtraction,
  cite: (quote: string, file: string, page: number, label: string) => Citation | null,
): DateItem[] {
  const mapping: Array<[DateItem["id"] | string, StructuredExtraction["dates"]["closing"], string]> = [
    ["closing", extraction.dates.closing, "Tender closing"],
    ["questions", extraction.dates.questions, "Q&A / clarification deadline"],
    ["briefing", extraction.dates.siteVisit, "Briefing / site visit"],
    ["term", extraction.dates.contractTerm, "Contract term"],
  ];
  const next = [...ruleDates];
  for (const [id, extracted, label] of mapping) {
    if (!extracted) continue;
    const citation = cite(extracted.quote, extracted.file, extracted.page, label);
    if (!citation) continue;
    const rule = ruleDates.find((item) => item.id === id);
    const conflict =
      id !== "term" &&
      rule &&
      parseAuDate(rule.value) &&
      parseAuDate(extracted.effective) &&
      parseAuDate(rule.value)?.getTime() !== parseAuDate(extracted.effective)?.getTime();
    const value = conflict
      ? `${extracted.effective} (model). Rule parser read ${rule?.value}. Manual check required.`
      : extracted.effective;
    const item: DateItem = {
      id,
      label,
      value,
      timezone: rule?.timezone ?? null,
      mandatory: rule?.mandatory ?? id === "closing",
      citation,
      calendarNote: null,
      supersededValue: extracted.superseded.join("; ") || null,
      supersededValues: extracted.superseded.length ? extracted.superseded : null,
      supersededBy: extracted.changedBy,
      verificationWarning: conflict ? "The model and the rule parser disagree on this date. Check the cited page before relying on either value." : null,
    };
    const index = next.findIndex((entry) => entry.id === id);
    if (index >= 0) next[index] = item;
    else next.push(item);
  }
  return next;
}

function isChecklistRow(name: string): boolean {
    if (name.length < 4 || name.length > 80) return false;
    if (/^rule-detected/i.test(name)) return false;
  if (/\b(?:scope of works|pricing line|rate only|provisional sum item)\b/i.test(name)) return false;
  if (/\b(?:must|shall|will)\b/i.test(name) && name.split(" ").length > 8) return false;
  return true;
}

function dedupeSchedules(items: ScheduleItem[]): ScheduleItem[] {
  const kept: ScheduleItem[] = [];
  for (const item of items) {
    if (kept.some((existing) => similar(existing.name, item.name))) continue;
    kept.push(item);
  }
  return kept;
}

function similar(a: string, b: string): boolean {
  const left = a.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const right = b.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return left === right || left.includes(right) || right.includes(left);
}
