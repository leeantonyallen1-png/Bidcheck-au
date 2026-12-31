import { isoDateFromValue } from "./normalised-date";
import type { AnalysisReport } from "./types";

export const CLOSED_CLARIFICATION_ADVICE =
  "Clarification has closed. Price an allowance, state a departure, or decide whether to contact the buyer.";

export function questionsClosed(report: Pick<AnalysisReport, "dates" | "assessmentDate">): boolean {
  const questions = report.dates.find((item) => item.id === "questions");
  if (!questions) return false;
  const due = isoDateFromValue(questions.value);
  const assessment = report.assessmentDate ?? "";
  return Boolean(due && assessment && due < assessment);
}

export function rewriteExpiredDeadlineAdvice(text: string, report: Pick<AnalysisReport, "dates" | "assessmentDate">): string {
  if (!text || !questionsClosed(report)) return text;
  const questions = report.dates.find((item) => item.id === "questions");
  let next = text;
  if (questions?.value && next.includes(questions.value) && !/passed/i.test(next)) {
    next = next.replace(questions.value, `${questions.value} (passed)`);
  }
  const asksBeforeDeadline =
    /\b(?:submit|raise|ask|lodge|send).{0,48}(?:question|clarification)/i.test(next) ||
    /\bbefore the (?:q&a |questions |clarification )?deadline\b/i.test(next) ||
    /\braise (?:this|it|issues?) before\b/i.test(next);
  if (asksBeforeDeadline && !next.includes(CLOSED_CLARIFICATION_ADVICE)) {
    next = `${next.replace(/\s+$/, "")} ${CLOSED_CLARIFICATION_ADVICE}`;
  }
  return next;
}

export function applyCurrentActions(report: AnalysisReport): AnalysisReport {
  if (report.preview) return report;
  const rewrite = (value: string) => rewriteExpiredDeadlineAdvice(value, report);
  report.compliance = report.compliance.map((item) => ({
    ...item,
    detail: rewrite(item.detail),
    currentAction: rewrite(item.currentAction ?? item.detail),
  }));
  report.redFlags = report.redFlags.map((flag) => ({
    ...flag,
    detail: rewrite(flag.detail),
  }));
  if (report.missingDocuments) {
    report.missingDocuments = {
      ...report.missingDocuments,
      detail: rewrite(report.missingDocuments.detail),
      items: report.missingDocuments.items?.map((item) => ({
        ...item,
        explanation: item.explanation ? rewrite(item.explanation) : item.explanation,
        text: rewrite(item.text),
      })),
    };
  }
  if (report.briefing) {
    report.briefing = {
      summary: rewrite(report.briefing.summary),
      clarificationQuestions: report.briefing.clarificationQuestions.map(rewrite),
      takeaways: report.briefing.takeaways.map(rewrite),
    };
  }
  report.reasons = report.reasons.map(rewrite);
  return report;
}
