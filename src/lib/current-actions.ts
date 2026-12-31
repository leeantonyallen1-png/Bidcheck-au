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

export function briefingPassed(report: Pick<AnalysisReport, "dates" | "assessmentDate">): boolean {
  const briefing = report.dates.find((item) => item.id === "briefing");
  if (!briefing) return false;
  const due = isoDateFromValue(briefing.value);
  const assessment = report.assessmentDate ?? "";
  return Boolean(due && assessment && due < assessment);
}

export function rewriteExpiredDeadlineAdvice(text: string, report: Pick<AnalysisReport, "dates" | "assessmentDate">): string {
  if (!text) return text;
  let next = rewritePassedBriefing(text, report);
  if (!questionsClosed(report)) return next;
  const questions = report.dates.find((item) => item.id === "questions");
  if (questions?.value && next.includes(questions.value) && !/passed/i.test(next)) {
    next = next.replace(questions.value, `${questions.value} (passed)`);
  }
  const asksBeforeDeadline =
    /\b(?:submit|raise|ask|lodge|send).{0,48}(?:question|clarification)/i.test(next) ||
    /\bbefore the (?:q&a |questions |clarification )?deadline\b/i.test(next) ||
    /\braise (?:this|it|issues?) before\b/i.test(next) ||
    /\bask the buyer\b/i.test(next);
  if (asksBeforeDeadline) {
    next = next
      .replace(/[^.?!]*(?:\b(?:submit|raise|ask|lodge|send)\b[^.?!]*(?:question|clarification)|before the (?:q&a |questions |clarification )?deadline|ask the buyer)[^.?!]*[.?!]?/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (questions?.value && !/passed/i.test(next)) next = `${next} Clarification deadline ${questions.value} (passed).`.trim();
    next = `${next} ${CLOSED_CLARIFICATION_ADVICE}`.trim();
  }
  return next;
}

function rewriteClarificationOnly(text: string, report: Pick<AnalysisReport, "dates" | "assessmentDate">): string {
  if (!text || !questionsClosed(report)) return text;
  return rewriteExpiredDeadlineAdvice(text, { ...report, dates: report.dates.filter((item) => item.id !== "briefing") });
}

function rewritePassedBriefing(text: string, report: Pick<AnalysisReport, "dates" | "assessmentDate">): string {
  if (!briefingPassed(report)) return text;
  if (/\bsite conditions?|latent conditions?|ground conditions?\b/i.test(text) && !/\b(?:site visit|site briefing|tender briefing|site walk)\b/i.test(text)) {
    return text;
  }
  const asksToAttend =
    /\b(?:attend|diary)\b.{0,48}\b(?:site visit|site briefing|tender briefing|site walk)\b/i.test(text) ||
    /\b(?:site walk|site visit|site briefing|tender briefing)\b.{0,40}\b(?:attend|diary|required)\b/i.test(text);
  if (!asksToAttend) return text;
  const briefing = report.dates.find((item) => item.id === "briefing");
  const rewritten = text
    .replace(/[^.?!]*(?:\b(?:attend|diary|visit|go to)\b[^.?!]*(?:site|briefing|walk|inspection)|(?:site walk|site visit|site briefing|tender briefing)[^.?!]*(?:attend|diary|required))[^.?!]*[.?!]?/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  const passed = briefing?.value ? `The site visit or briefing on ${briefing.value} has passed.` : "The site visit or briefing has passed.";
  return `${rewritten} ${passed} Record whether attendance occurred and retain any attendance evidence.`.trim();
}

export function applyCurrentActions(report: AnalysisReport): AnalysisReport {
  if (report.preview) return report;
  const rewrite = (value: string) => rewriteExpiredDeadlineAdvice(value, report);
  report.compliance = report.compliance.map((item) => {
    const attendance = item.kind === "site_attendance" || item.kind === "attendance_evidence";
    const rewriteItem = (value: string) => (attendance ? rewrite(value) : rewriteClarificationOnly(value, report));
    return {
      ...item,
      detail: rewriteItem(item.detail),
      currentAction: rewriteItem(item.currentAction ?? item.detail),
    };
  });
  report.redFlags = report.redFlags.map((flag) => ({
    ...flag,
    detail: /\b(?:site visit|site briefing|tender briefing|site walk)\b/i.test(flag.detail) ? rewrite(flag.detail) : rewriteClarificationOnly(flag.detail, report),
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
