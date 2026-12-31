import { deriveTitle } from "./derive-title";
import { formatCutoff, formatDateTime } from "./format-datetime";
import { buildActionRegister } from "./handoff-register";
import { isoDateFromValue } from "./normalised-date";
import { guardUnknown } from "./output-guard";
import type { AnalysisReport, Citation, PageText, ScheduleItem } from "./types";

const STOP = new Set(["the", "and", "for", "with", "must", "shall", "tender", "schedule", "form", "signed", "returnable", "required", "submit", "submitted", "every", "issued"]);
const CONDITIONAL = /\b(?:if applicable|where applicable|where subcontracting|if subcontracting|if imported fill|if the tenderer proposes|if the tenderer chooses|only if|required only if)\b/i;
const OPTIONAL = /\[\s*optional\s*\]|\(\s*optional\s*\)|\boptional\b|\b(?:may submit|may be submitted)\b/i;
export const SOURCE_NOT_LOCATED = "Source not located - check";

export function finaliseAnalysis(report: AnalysisReport, pages: PageText[]): AnalysisReport {
  report.tenderTitle = deriveTitle(report.tenderTitle);
  report.schedules = report.schedules.map((item) => locateAndClassifySchedule(item, pages, report));
  report.compliance = report.compliance.map((item) => ({
    ...item,
    citation: locateCitation(item.requirement, item.citation, pages, item.findingClass === "missing_information"),
  }));
  report.redFlags = report.redFlags.map((flag) => ({
    ...flag,
    citation: locateCitation(flag.title, flag.citation, pages, false),
  }));
  report.dates = report.dates.map((item) => item.id === "closing" ? { ...item, citation: closingCitation(item, pages) } : item);
  reconcileStatuses(report);
  report.reasons = summaryFromRegister(report);
  const conflicts = statusConflicts(report);
  if (conflicts.length) console.info("Status conflicts reconciled", conflicts.join("; "));
  return guardUnknown(report, "report");
}

export function documentKey(value: string): string {
  return topicKey(value);
}

export function topicKey(value: string): string {
  const text = value.toLowerCase();
  if (/addend/.test(text) && /acknowledg/.test(text)) return "addenda-acknowledgement";
  if (/site attendance|site inspection|site visit|briefing attendance|mandatory site briefing/.test(text)) return "site-attendance";
  if (/bill of quantities|pricing schedule|schedule of rates|priced schedule/.test(text)) return "pricing-schedule";
  if (/project experience|relevant experience|experience schedule|schedule of experience/.test(text)) return "project-experience";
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
  const a = topicKey(left);
  const b = topicKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const leftTokens = new Set(a.split(" ").filter((token) => token.length > 3));
  const rightTokens = b.split(" ").filter((token) => token.length > 3);
  if (!leftTokens.size || !rightTokens.length) return false;
  const overlap = rightTokens.filter((token) => leftTokens.has(token)).length;
  return overlap >= 2 && overlap === Math.min(leftTokens.size, rightTokens.length);
}

export function quoteSupportsRequirement(requirement: string, quote: string): boolean {
  if (quote.trim() === SOURCE_NOT_LOCATED) return true;
  return relevanceScore(requirement, quote) >= 0.34 || keyTerms(requirement).some((term) => quote.toLowerCase().includes(term));
}

export function relevanceScore(requirement: string, quote: string): number {
  const terms = keyTerms(requirement);
  if (!terms.length) return quote.trim() ? 1 : 0;
  const haystack = quote.toLowerCase();
  return terms.filter((term) => haystack.includes(term)).length / terms.length;
}

export function ownClauseConditional(clause: string): boolean {
  return CONDITIONAL.test(clause);
}

export function statusConflicts(report: AnalysisReport): string[] {
  const conflicts: string[] = [];
  for (const item of report.compliance) {
    if (item.findingClass !== "hard_blocker") continue;
    const schedule = report.schedules.find((entry) => documentsMatch(entry.name, item.requirement));
    if (schedule && (schedule.requiredStatus === "optional" || schedule.description?.startsWith("N/A"))) {
      conflicts.push(`${item.requirement}: checklist mandatory, tracker ${schedule.requiredStatus}`);
    }
    const row = buildActionRegister(report).find((entry) => documentsMatch(entry.requirement, item.requirement));
    if (row && (row.status === "optional" || row.status === "n/a")) {
      conflicts.push(`${item.requirement}: checklist mandatory, register ${row.status}`);
    }
  }
  return conflicts;
}

function reconcileStatuses(report: AnalysisReport): void {
  for (const schedule of report.schedules) {
    const mandatory = report.compliance.some((item) => item.findingClass === "hard_blocker" && documentsMatch(item.requirement, schedule.name));
    const own = schedule.citation?.excerpt ?? "";
    if (mandatory && !ownClauseConditional(own)) {
      schedule.requiredStatus = "required";
      schedule.required = true;
      if (schedule.description?.startsWith("N/A") || /include only if you choose/i.test(schedule.description ?? "")) schedule.description = `${schedule.name} is required with the tender.`;
    } else if ((schedule.requiredStatus === "conditional" || schedule.requiredStatus === "optional") && !ownClauseConditional(own) && !OPTIONAL.test(own)) {
      if (mandatory || /\b(?:must|shall|required|mandatory)\b/i.test(own)) {
        schedule.requiredStatus = "required";
        schedule.required = true;
      }
    }
  }
  for (const item of report.compliance) {
    if (item.findingClass !== "hard_blocker") continue;
    const schedule = report.schedules.find((entry) => documentsMatch(entry.name, item.requirement));
    if (schedule && schedule.requiredStatus === "required") {
      schedule.required = true;
    }
  }
}

function summaryFromRegister(report: AnalysisReport): string[] {
  const rows = buildActionRegister(report);
  const reasons: string[] = [];
  const unmet = rows.filter((row) => row.status === "missing" || row.status === "required" || row.status === "to confirm");
  const met = rows.filter((row) => row.status === "Met per profile: attach evidence");
  if (unmet.length) reasons.push(`These register items are not met or not confirmed: ${unmet.slice(0, 4).map((row) => row.requirement).join("; ")}.`);
  if (met.length) reasons.push(`Met per profile, evidence still to attach: ${met.slice(0, 4).map((row) => row.requirement).join("; ")}.`);
  const closing = report.dates.find((item) => item.id === "closing");
  if (closing?.supersededValue && /addendum/i.test(closing.supersededBy ?? "")) {
    reasons.push(`The controlling closing is ${formatDateTime(closing, closing.timezone)}. The previous closing stated before ${closing.supersededBy} no longer applies.`);
  } else if (closing) {
    reasons.push(`The controlling closing is ${formatDateTime(closing, closing.timezone)}.`);
  }
  for (const reason of report.reasons) {
    if (/not confirmed/i.test(reason) && met.some((row) => reason.toLowerCase().includes(row.requirement.toLowerCase().slice(0, 18)))) continue;
    if (/previous closing|previous tender closing/i.test(reason) && !/addendum/i.test(reason)) continue;
    if (closing && /controlling closing/i.test(reason)) continue;
    if (reasons.some((existing) => /ISO 45001/i.test(existing) && /ISO 45001/i.test(reason))) continue;
    if (!reasons.includes(reason)) reasons.push(reason);
  }
  const preserved = report.reasons.filter((reason) => /could not be read|reduced accuracy|unread/i.test(reason));
  return [...preserved, ...reasons.filter((reason) => !preserved.includes(reason))].slice(0, 8);
}

function locateAndClassifySchedule(item: ScheduleItem, pages: PageText[], report: AnalysisReport): ScheduleItem {
  const citation = locateCitation(item.name, item.citation, pages, false);
  const own = citation?.excerpt ?? "";
  const mandatory = report.compliance.some((entry) => entry.findingClass === "hard_blocker" && documentsMatch(entry.requirement, item.name));
  if (mandatory && !ownClauseConditional(own)) {
    return { ...item, citation, required: true, requiredStatus: "required" };
  }
  if (ownClauseConditional(own)) {
    const trigger = (own.match(CONDITIONAL)?.[0] ?? "the stated condition applies").replace(/^if\s+/i, "");
    const ruledOut = profileRuledOut(report, `${item.name} ${own}`);
    return {
      ...item,
      citation,
      required: false,
      requiredStatus: "conditional",
      description: ruledOut ? "N/A — the profile rules this condition out." : `Conditional: required if ${trigger}.`,
    };
  }
  if (OPTIONAL.test(own) && !/\b(?:must|shall|required|mandatory)\b/i.test(own.replace(/\[\s*optional\s*\]|\(\s*optional\s*\)/ig, ""))) {
    return { ...item, citation, required: false, requiredStatus: "optional" };
  }
  if (item.requiredStatus === "optional" || item.requiredStatus === "conditional") {
    return { ...item, citation, required: true, requiredStatus: "required" };
  }
  return { ...item, citation };
}

function profileRuledOut(report: AnalysisReport, text: string): boolean {
  return /imported fill/i.test(text) && /no imported fill|does not use imported fill/i.test(report.reasons.join(" "));
}

function closingCitation(item: AnalysisReport["dates"][number], pages: PageText[]): Citation | null {
  const pattern = /\b(?:tenders? close|closing time|closing date|extended to|revised closing)\b/i;
  const addendumPages = pages.filter((page) => /addendum/i.test(`${page.fileName ?? ""} ${page.text.slice(0, 160)}`));
  const addendum = closingSentence(addendumPages, pattern);
  if (addendum && (item.supersededBy || item.supersededValue || addendumPages.length)) return addendum;
  const quote = item.citation?.excerpt ?? "";
  if (pattern.test(quote) && /\d/.test(quote) && !/\bvalidity\b/i.test(quote) && !/portal|registration|must be submitted/i.test(quote)) {
    return { ...item.citation!, excerpt: clipToSentence("tender closing", quote) || quote };
  }
  return closingSentence(pages, pattern) ?? item.citation;
}

function closingSentence(pages: PageText[], pattern: RegExp): Citation | null {
  for (const page of [...pages].reverse()) {
    const sentences = page.text.split(/(?<=[.\n])/).map((sentence) => sentence.replace(/\s+/g, " ").trim());
    const sentence = sentences.find((item) => pattern.test(item) && /\d/.test(item) && !/\bvalidity\b/i.test(item));
    if (!sentence) continue;
    const clause = page.text.slice(0, Math.max(0, page.text.indexOf(sentence.slice(0, 24)))).match(/\b(?:clause\s+)?\d+(?:\.\d+)+\b/gi)?.at(-1) ?? null;
    return { page: page.page, clause, excerpt: sentence.slice(0, 280), fileName: page.fileName ?? null };
  }
  return null;
}

function clipToSentence(requirement: string, excerpt: string): string {
  const sentences = excerpt.split(/(?<=\.)\s+/).map((sentence) => sentence.trim()).filter(Boolean);
  if (sentences.length <= 1) return excerpt.trim();
  return sentences.slice().sort((left, right) => relevanceScore(requirement, right) - relevanceScore(requirement, left))[0] ?? excerpt;
}

function locateCitation(requirement: string, citation: Citation | null, pages: PageText[], missing: boolean): Citation | null {
  const clipped = citation?.excerpt ? clipToSentence(requirement, citation.excerpt) : "";
  if (citation?.excerpt && relevanceScore(requirement, clipped || citation.excerpt) >= 0.34 && (!missing || /not attached|issued separately|not bound|missing|refer to/i.test(citation.excerpt))) {
    return { ...citation, excerpt: clipped || citation.excerpt };
  }
  const found = findBest(pages, null, requirement);
  if (found && relevanceScore(requirement, found.excerpt) >= 0.34 && (!missing || /not attached|issued separately|not bound|missing|refer to/i.test(found.excerpt) || relevanceScore(requirement, found.excerpt) >= 0.5)) {
    return found;
  }
  if (!citation) return { page: null, clause: null, excerpt: SOURCE_NOT_LOCATED, fileName: null };
  return { ...citation, excerpt: SOURCE_NOT_LOCATED };
}

function findBest(pages: PageText[], pattern: RegExp | null, requirement: string): Citation | null {
  let best: Citation | null = null;
  let bestScore = 0;
  for (const page of pages) {
    const sentences = page.text.split(/(?<=[.\n])/).map((sentence) => sentence.replace(/\s+/g, " ").trim()).filter((sentence) => sentence.length > 12);
    for (const sentence of sentences) {
      if (pattern && !pattern.test(sentence)) continue;
      const score = relevanceScore(requirement, sentence);
      if (score > bestScore) {
        bestScore = score;
        const clause = page.text.slice(0, Math.max(0, page.text.indexOf(sentence.slice(0, 24)))).match(/\b(?:clause\s+)?\d+(?:\.\d+)+\b/gi)?.at(-1) ?? null;
        best = { page: page.page, clause, excerpt: sentence.slice(0, 280), fileName: page.fileName ?? null };
      }
    }
  }
  return bestScore >= 0.34 ? best : null;
}

function keyTerms(requirement: string): string[] {
  const topic = topicKey(requirement);
  const extra = topic === "pricing-schedule" ? ["pricing", "quantities", "rates"]
    : topic === "site-attendance" ? ["attendance", "inspection", "briefing"]
    : topic === "addenda-acknowledgement" ? ["addendum", "acknowledgement"]
    : topic === "project-experience" ? ["experience", "project"]
    : [];
  return [...new Set([
    ...requirement.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((token) => token.length > 3 && !STOP.has(token)),
    ...extra,
  ])];
}

export function dueFromEvidence(report: AnalysisReport, evidence: string, fallback: string): string {
  const close = isoDateFromValue(report.dates.find((item) => item.id === "closing")?.value ?? "");
  const matches = [...evidence.matchAll(/\b\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/gi)];
  const earlier = matches
    .map((match) => {
      const iso = isoDateFromValue(match[0]);
      const window = evidence.slice(Math.max(0, (match.index ?? 0) - 40), (match.index ?? 0) + match[0].length + 24);
      return { iso, window };
    })
    .filter((item) => item.iso && close && item.iso < close && (!report.assessmentDate || item.iso >= report.assessmentDate))
    .sort((left, right) => (left.iso ?? "").localeCompare(right.iso ?? ""))[0];
  if (!earlier?.iso) return fallback;
  const zone = report.dates.find((item) => item.id === "closing")?.timezone ?? null;
  const sourceZone = earlier.window.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ?? zone;
  const time = earlier.window.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i)?.[0] ?? "";
  const tenderZone = zone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ?? null;
  if (time && sourceZone && tenderZone && sourceZone.toUpperCase() !== tenderZone.toUpperCase()) {
    return `${earlier.iso} ${formatCutoff(time, sourceZone, tenderZone)}`;
  }
  const formatted = formatDateTime({ value: `${earlier.window} ${earlier.iso}`, timezone: sourceZone ?? zone }, sourceZone ?? zone);
  const clock = formatted.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b/i)?.[0] ?? "";
  const zoneToken = formatted.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/)?.[1] ?? "";
  return [earlier.iso, clock, zoneToken].filter(Boolean).join(" ");
}
