import { extractEvaluationCriteria } from "./evaluation";
import { normaliseDateParts } from "./normalised-date";
import type { AnalysisReport, DateItem, EvaluationCriterion, PageText } from "./types";

export function dedupeReportDates(dates: DateItem[]): DateItem[] {
  const kept: DateItem[] = [];
  for (const item of dates) {
    const duplicate = kept.findIndex((existing) => {
      if (existing.id === item.id) return true;
      const sameWhen = (existing.date ?? existing.value) === (item.date ?? item.value) && (existing.time ?? "") === (item.time ?? "");
      const briefing = (value: string) => /briefing|site visit|site inspection/i.test(value);
      return sameWhen && briefing(`${existing.id} ${existing.label}`) && briefing(`${item.id} ${item.label}`);
    });
    if (duplicate < 0) {
      kept.push(item);
      continue;
    }
    if (item.mandatory && !kept[duplicate].mandatory) kept[duplicate] = item;
  }
  return kept;
}

export function attachDateParts(dates: DateItem[]): DateItem[] {
  return dates.map((item) => {
    const parts = normaliseDateParts(item.value, item.time, item.timezone, item.citation?.excerpt ?? item.value);
    return {
      ...item,
      date: item.date ?? parts.date,
      time: item.time ?? parts.time,
      timezone: item.timezone ?? parts.timezone,
    };
  });
}

export function applyReconciledEvaluation(criteria: EvaluationCriterion[], pages: PageText[]): EvaluationCriterion[] {
  const latest = extractEvaluationCriteria(pages);
  if (!latest.length) return criteria;
  const next = criteria.map((item) => {
    const match = latest.find((candidate) => sameCriterion(candidate.criterion, item.criterion));
    if (!match) return item;
    if (match.weighting === item.weighting) return { ...item, supersededBy: match.supersededBy ?? item.supersededBy ?? null };
    return {
      ...item,
      weighting: match.weighting,
      citation: match.citation,
      supersededBy: match.supersededBy ?? item.supersededBy ?? "Addendum",
    };
  });
  for (const item of latest) {
    if (next.some((existing) => sameCriterion(existing.criterion, item.criterion))) continue;
    next.push(item);
  }
  return next;
}

export function rewriteBriefingFromEvaluation(report: AnalysisReport): NonNullable<AnalysisReport["briefing"]> {
  const briefing = report.briefing;
  if (!briefing) {
    return { summary: report.summary, clarificationQuestions: [], takeaways: [] };
  }
  const rewrite = (text: string) => rewriteWeightings(text, report.evaluationCriteria ?? []);
  return {
    summary: rewrite(briefing.summary),
    clarificationQuestions: briefing.clarificationQuestions.map(rewrite),
    takeaways: briefing.takeaways.map(rewrite),
  };
}

function rewriteWeightings(text: string, criteria: EvaluationCriterion[]): string {
  let next = text;
  for (const item of criteria) {
    const name = item.criterion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(${name}[^%]{0,40}?)(\\d{1,3})\\s*%`, "ig");
    next = next.replace(pattern, (_match, prefix: string, value: string) => {
      const current = item.weighting.replace("%", "");
      return value === current ? `${prefix}${current}%` : `${prefix}${current}%`;
    });
  }
  return next;
}

function sameCriterion(left: string, right: string): boolean {
  const normalise = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return normalise(left) === normalise(right) || normalise(left).includes(normalise(right)) || normalise(right).includes(normalise(left));
}
