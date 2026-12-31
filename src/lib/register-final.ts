import { buildActionRegister } from "./handoff-register";
import { isoDateFromValue } from "./normalised-date";
import type { AnalysisReport, Citation, PageText, ScheduleItem } from "./types";

const STOP = new Set(["the", "and", "for", "with", "must", "shall", "tender", "schedule", "form", "signed", "returnable", "required", "submit", "submitted"]);

export function finaliseAnalysis(report: AnalysisReport, pages: PageText[]): AnalysisReport {
  report.schedules = report.schedules.map((item) => {
    const citation = item.citation && quoteSupportsRequirement(item.name, item.citation.excerpt)
      ? item.citation
      : repairRequirementCitation(item.name, item.citation, pages, false).citation;
    return reclassifySchedule({ ...item, citation: clipCitation(item.name, citation) }, pages, report);
  });
  report.dates = report.dates.map((item) => repairDateCitation(item, pages));
  report.compliance = report.compliance.map((item) => ({
    ...item,
    citation: clipCitation(item.requirement, repairRequirementCitation(item.requirement, item.citation, pages, item.findingClass === "missing_information").citation),
  }));
  report.reasons = summaryFromRegister(report);
  return report;
}

export function documentKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/\bschedule\s*[a-z0-9]+\b/g, " ")
    .replace(/\b\d+(?:\.\d+)*\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token && !STOP.has(token))
    .join(" ")
    .trim();
}

export function documentsMatch(left: string, right: string): boolean {
  const a = documentKey(left);
  const b = documentKey(right);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const leftTokens = new Set(a.split(" "));
  const rightTokens = b.split(" ");
  const overlap = rightTokens.filter((token) => leftTokens.has(token)).length;
  return overlap >= 1 && overlap >= Math.min(leftTokens.size, rightTokens.length) - 1 && Math.min(a.length, b.length) >= 6;
}

export function quoteSupportsRequirement(requirement: string, quote: string): boolean {
  const terms = keyTerms(requirement);
  if (!terms.length) return quote.trim().length > 0;
  const haystack = quote.toLowerCase();
  return terms.some((term) => haystack.includes(term));
}

function summaryFromRegister(report: AnalysisReport): string[] {
  const rows = buildActionRegister(report);
  const reasons: string[] = [];
  const unmet = rows.filter((row) => row.status === "missing" || row.status === "required" || row.status === "to confirm");
  const met = rows.filter((row) => row.status === "Met per profile: attach evidence");
  if (unmet.length) {
    reasons.push(`These register items are not met or not confirmed: ${unmet.slice(0, 4).map((row) => row.requirement).join("; ")}.`);
  }
  if (met.length) {
    reasons.push(`Met per profile, evidence still to attach: ${met.slice(0, 4).map((row) => row.requirement).join("; ")}.`);
  }
  const closing = report.dates.find((item) => item.id === "closing");
  if (closing?.supersededValue && /addendum/i.test(closing.supersededBy ?? "")) {
    reasons.push(`The controlling closing is ${closing.value}. The previous closing stated before ${closing.supersededBy} no longer applies.`);
  } else if (closing) {
    reasons.push(`The controlling closing is ${closing.value}.`);
  }
  for (const reason of report.reasons) {
    if (/not confirmed/i.test(reason) && met.some((row) => reason.toLowerCase().includes(row.requirement.toLowerCase().slice(0, 18)))) continue;
    if (/previous closing|previous tender closing/i.test(reason) && !/addendum/i.test(reason)) continue;
    if (reasons.some((existing) => /ISO 45001/i.test(existing) && /ISO 45001/i.test(reason))) continue;
    if (!reasons.includes(reason)) reasons.push(reason);
  }
  const preserved = report.reasons.filter((reason) => /could not be read|reduced accuracy|unread/i.test(reason));
  return [...preserved, ...reasons.filter((reason) => !preserved.includes(reason))].slice(0, 8);
}

function clipCitation(requirement: string, citation: Citation | null): Citation | null {
  if (!citation?.excerpt) return citation;
  const term = keyTerms(requirement)[0];
  if (!term) return citation;
  const lower = citation.excerpt.toLowerCase();
  const at = lower.indexOf(term);
  if (at < 0) return citation;
  const start = Math.max(0, lower.lastIndexOf(".", at) + 1);
  const endDot = lower.indexOf(".", at);
  let excerpt = citation.excerpt.slice(start, endDot > at ? endDot + 1 : citation.excerpt.length).trim();
  if (/contract works/i.test(requirement)) {
    const cut = excerpt.search(/\band the subcontractor must hold\b/i);
    if (cut > 0) excerpt = excerpt.slice(0, cut).replace(/\band\s*$/i, "").trim();
  }
  if (/public liability|workers compensation|motor vehicle/i.test(requirement)) {
    const hold = excerpt.search(/subcontractor must hold/i);
    if (hold > 0) excerpt = excerpt.slice(hold).trim();
  }
  return { ...citation, excerpt: excerpt || citation.excerpt };
}

function sentenceFor(name: string, pages: PageText[]): string {
  const key = name.toLowerCase().slice(0, 24);
  for (const page of pages) {
    const index = page.text.toLowerCase().indexOf(key);
    if (index < 0) continue;
    const start = Math.max(page.text.lastIndexOf("\n", index), page.text.lastIndexOf(".", index)) + 1;
    const nextStop = [page.text.indexOf("\n", index), page.text.indexOf(".", index)].filter((value) => value >= 0);
    const end = nextStop.length ? Math.min(...nextStop) + 1 : index + 160;
    const line = page.text.slice(start, end);
    if (line.trim()) return line;
  }
  return "";
}

function reclassifySchedule(item: ScheduleItem, pages: PageText[], report: AnalysisReport): ScheduleItem {
  const source = `${item.name} ${item.description ?? ""} ${item.citation?.excerpt ?? ""} ${sentenceFor(item.name, pages)}`;
  const conditional = /\b(?:if applicable|where applicable|where subcontracting|if subcontracting|if imported fill|if the tenderer proposes)\b/i.test(source);
  const optional = /\b(?:optional|may submit)\b/i.test(source) && !conditional && !/\b(?:must be submitted|must be returned|\[required\])\b/i.test(source);
  if (conditional) {
    const trigger = source.match(/\b(?:if applicable|where applicable|where subcontracting|if subcontracting|if imported fill|if the tenderer proposes[^.]{0,40})/i)?.[0] ?? "the stated condition applies";
    const ruledOut = /imported fill/i.test(source) && /no imported fill|does not use imported fill/i.test(`${report.reasons.join(" ")}`);
    return {
      ...item,
      required: false,
      requiredStatus: "conditional",
      description: ruledOut ? `N/A — the profile rules this condition out.` : `Conditional: required if ${trigger}.`,
    };
  }
  if (optional) return { ...item, required: false, requiredStatus: "optional" };
  return item;
}

function repairDateCitation(item: AnalysisReport["dates"][number], pages: PageText[]): AnalysisReport["dates"][number] {
  if (item.id !== "closing") return item;
  const quote = item.citation?.excerpt ?? "";
  if (/\b(?:close|closing|deadline)\b/i.test(quote) && !/\bvalidity\b/i.test(quote)) return item;
  const found = findSentence(pages, /\b(?:tenders? close|closing time|closing date)\b/i);
  return found ? { ...item, citation: found } : item;
}

function repairRequirementCitation(
  requirement: string,
  citation: Citation | null,
  pages: PageText[],
  missing: boolean,
): { citation: Citation | null } {
  if (citation?.excerpt && quoteSupportsRequirement(requirement, citation.excerpt) && (!missing || /not attached|issued separately|not bound|missing|refer to/i.test(citation.excerpt))) {
    return { citation };
  }
  const found = findSentence(pages, new RegExp(keyTerms(requirement).map((item) => item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") || "a^", "i"));
  if (found && quoteSupportsRequirement(requirement, found.excerpt) && (!missing || /not attached|issued separately|not bound|missing|refer to/i.test(found.excerpt))) {
    const term = keyTerms(requirement)[0];
    const at = term ? found.excerpt.toLowerCase().indexOf(term) : -1;
    const excerpt = at > 0 ? found.excerpt.slice(Math.max(0, found.excerpt.toLowerCase().lastIndexOf("subcontractor", at))).trim() : found.excerpt;
    return { citation: { ...found, excerpt: excerpt || found.excerpt } };
  }
  return { citation };
}

function findSentence(pages: PageText[], pattern: RegExp): Citation | null {
  for (const page of pages) {
    const match = pattern.exec(page.text);
    if (!match || match.index === undefined) continue;
    const start = Math.max(0, page.text.lastIndexOf(".", match.index) + 1);
    const end = page.text.indexOf(".", match.index);
    const excerpt = page.text.slice(start, end > start ? end + 1 : match.index + 160).replace(/\s+/g, " ").trim();
    const clause = page.text.slice(0, match.index).match(/\b(?:clause\s+)?\d+(?:\.\d+)+\b/gi)?.at(-1) ?? null;
    return { page: page.page, clause, excerpt, fileName: page.fileName ?? null };
  }
  return null;
}

function keyTerms(requirement: string): string[] {
  return requirement
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 3 && !STOP.has(token));
}

export function dueFromEvidence(report: AnalysisReport, evidence: string, fallback: string): string {
  const dates = [...evidence.matchAll(/\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/gi)].map((match) => match[0]);
  const close = isoDateFromValue(report.dates.find((item) => item.id === "closing")?.value ?? "");
  const earlier = dates
    .map((value) => isoDateFromValue(value))
    .filter((value): value is string => Boolean(value && close && value < close && (!report.assessmentDate || value >= report.assessmentDate)))
    .sort()[0];
  if (!earlier) return fallback;
  const zone = report.dates.find((item) => item.id === "closing")?.timezone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ?? "";
  return [earlier, zone].filter(Boolean).join(" ");
}
