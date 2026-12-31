import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { rewriteExpiredDeadlineAdvice } from "./current-actions";
import { buildDecisionBrief } from "./decision-brief";
import { isoDateFromValue } from "./normalised-date";
import { buildTenderIcs } from "./ics";
import { buildXlsx } from "./xlsx";
import { FICTIONAL_SAMPLE_LABEL, type AnalysisReport } from "./types";

export function prioritisedMatrixRows(report: AnalysisReport): string[][] {
  const brief = buildDecisionBrief(report);
  const label = report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "";
  const header = ["Priority", "Section", "Item", "Status", "Detail", "Source file", "Page", "Clause", "Snippet", "Evidence", "Label"];
  const rows = [
    ...brief.mandatory.map((item, index) => matrixRow(index + 1, "Mandatory Submission Requirements", item, label)),
    ...brief.missing.map((item, index) => matrixRow(index + 1, "Missing Information", item, label)),
    ...brief.unconfirmed.map((item, index) => matrixRow(index + 1, "Unconfirmed information", item, label)),
    ...brief.preAward.map((item, index) => matrixRow(index + 1, "Pre-Award Conditions", item, label)),
    ...brief.postAward.map((item, index) => matrixRow(index + 1, "Post-award / pre-commencement", item, label)),
    ...brief.commercial.map((item, index) => matrixRow(index + 1, "Commercial Risks", item, label)),
    ...brief.evaluation.map((item, index) => matrixRow(index + 1, "Evaluation criteria", item, label)),
    ...report.schedules.map((item, index) =>
      matrixRow(
        index + 1,
        "Returnable schedules",
        {
          title: item.name,
          status: item.requiredStatus === "conditional" || (!item.required && item.requiredStatus !== "optional") ? "If applicable" : item.requiredStatus === "optional" ? "Optional" : "Required",
          detail: item.citation?.excerpt ?? item.name,
          citation: item.citation,
          evidence: item.citation ? "verified" : "manual",
        },
        label,
      ),
    ),
    ...report.compliance
      .filter((item) => item.findingClass === "desirable")
      .map((item, index) =>
        matrixRow(
          index + 1,
          "Other compliance findings",
          {
            title: item.requirement,
            status: item.status,
            detail: item.detail,
            citation: item.citation,
            evidence: item.citation ? "verified" : "manual",
          },
          label,
        ),
      ),
  ];
  return [header, ...rows];
}

export function actionChecklistRows(report: AnalysisReport): string[][] {
  const brief = buildDecisionBrief(report);
  const close = report.dates.find((item) => item.id === "closing");
  const questions = report.dates.find((item) => item.id === "questions");
  const label = report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "";
  const closeDue = formatActionDue(close);
  const internalDue = internalTargetDue(report) || closeDue;
  const questionDue = deadlinePassed(questions?.value, report) ? `${internalDue} (internal target; official clarification is closed)` : formatActionDue(questions) || internalDue;
  const complianceById = new Map(report.compliance.map((item) => [item.id, item]));
  const rows: Array<[string, string, string, string, string, string, string]> = [
    ...brief.mandatory.map((item) => attendanceAction({ ...item, kind: complianceById.get(item.id)?.kind, attendanceReported: complianceById.get(item.id)?.attendanceReported }, report, closeDue, label)),
    ...brief.preAward.filter((item) => complianceById.get(item.id)?.kind === "site_attendance" || complianceById.get(item.id)?.kind === "attendance_evidence").map((item) => attendanceAction({ ...item, kind: complianceById.get(item.id)?.kind, attendanceReported: complianceById.get(item.id)?.attendanceReported }, report, closeDue, label)),
    ...(report.dates.some((date) => date.id === "briefing" && date.mandatory) && !report.compliance.some((item) => item.kind === "site_attendance")
      ? [attendanceAction({ title: "Mandatory site briefing attendance", detail: "Retain attendance evidence", status: "check", kind: "site_attendance" }, report, closeDue, label)]
      : []),
    ...(report.unreadPages ?? []).map((item) => [item, "Estimator", "1", closeDue, "Open", "Manual page review", label] as [string, string, string, string, string, string, string]),
    ...brief.missing.map((item) => [rewriteExpiredDeadlineAdvice(deadlinePassed(questions?.value, report) ? `${item.title} — price an allowance or take a stated departure` : item.title, report), "Bid manager", "1", questionDue, "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
    ...brief.preAward.filter((item) => complianceById.get(item.id)?.kind !== "site_attendance" && complianceById.get(item.id)?.kind !== "attendance_evidence").map((item) => [item.title, "Commercial manager", actionPriority(item, complianceById.get(item.id)), "Before award", actionDone(item) ? "Done" : "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
    ...brief.postAward.map((item) => [item.title, "Project manager", "3", postAwardDue(item.title, item.detail), "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
    ...brief.commercial
      .filter((item) => !brief.missing.some((missing) => missing.title.toLowerCase() === item.title.toLowerCase() || item.title.toLowerCase().includes(missing.title.toLowerCase())))
      .map((item) => [rewriteExpiredDeadlineAdvice(item.detail || item.title, report), "Commercial manager", item.status === "high" ? "1" : "2", questionDue, "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
  ];
  return [
    ["Action", "Owner", "Priority", "Due date", "Status", "Source", "Label"],
    ...rows,
  ];
}

function attendanceAction(
  item: { title: string; status?: string; detail: string; citation?: AnalysisReport["compliance"][number]["citation"]; kind?: AnalysisReport["compliance"][number]["kind"]; attendanceReported?: boolean },
  report: AnalysisReport,
  closeDue: string,
  label: string,
): [string, string, string, string, string, string, string] {
  const briefing = report.dates.find((date) => date.id === "briefing");
  const attended = Boolean(report.siteVisitAttended);
  if (item.kind === "attendance_evidence") {
    return [item.title, "Estimator", "2", closeDue, "Open", citationLabel(item), label];
  }
  if (item.kind === "site_attendance" && briefing && deadlinePassed(briefing.value, report) && (attended || item.attendanceReported)) {
    return ["Profile says attended; retain attendance evidence", "Estimator", "3", closeDue, "Reported complete pending confirmation", citationLabel(item), label];
  }
  if (item.kind === "site_attendance" && briefing?.mandatory && deadlinePassed(briefing.value, report) && !attended) {
    return ["Confirm site attendance; attendance is not recorded", "Estimator", "1", closeDue, "Open", citationLabel(item), label];
  }
  if (item.kind === "site_attendance" && briefing && !briefing.mandatory) {
    return [item.title, "Estimator", "3", closeDue, "Optional", citationLabel(item), label];
  }
  const due = deadlinePassed(report.dates.find((date) => date.id === "questions")?.value, report) ? internalTargetDue(report) || closeDue : closeDue;
  return [item.title, "Estimator", actionPriority(item), due, actionDone(item) ? "Done" : overdueLabel(report.dates.find((date) => date.id === "closing")?.value, report), citationLabel(item), label];
}

function actionPriority(item: { title: string; detail?: string; status?: string }, compliance?: AnalysisReport["compliance"][number]): string {
  const text = `${item.title} ${item.detail ?? ""} ${compliance?.requirement ?? ""}`;
  if (compliance?.findingClass === "hard_blocker" || /pric|schedule of rates|bill of quantities|form of tender/i.test(text)) return "1";
  if (compliance?.findingClass === "missing_information" || /cannot price|unable to price/i.test(text)) return "1";
  if (item.status === "high" || /unlimited|uncapped/i.test(text)) return "1";
  if (compliance?.findingClass === "pre_award") return "2";
  return "2";
}

function internalTargetDue(report: AnalysisReport): string {
  const close = report.dates.find((item) => item.id === "closing");
  const due = isoDateFromValue(close?.value ?? "");
  if (!due) return formatActionDue(close);
  const previous = new Date(`${due}T00:00:00`);
  previous.setDate(previous.getDate() - 1);
  const stamp = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}-${String(previous.getDate()).padStart(2, "0")}`;
  if (report.assessmentDate && stamp <= report.assessmentDate) return `${due} (internal target before close)`;
  return `${stamp} (internal target before close)`;
}

function formatActionDue(item: AnalysisReport["dates"][number] | undefined): string {
  if (!item) return "";
  return [isoDateFromValue(item.value), item.time, item.timezone].filter(Boolean).join(" ");
}

function deadlinePassed(value: string | undefined, report: AnalysisReport): boolean {
  if (!value) return false;
  const due = isoDateFromValue(value);
  const assessment = report.assessmentDate ?? "";
  return Boolean(due && assessment && due < assessment);
}

function overdueLabel(value: string | undefined, report: AnalysisReport): string {
  return deadlinePassed(value, report) ? "Overdue" : "Open";
}

function postAwardDue(title: string, detail: string): string {
  const text = `${title} ${detail}`;
  if (/within \d+ days of award|before contract execution|before award/i.test(text)) return "Before award";
  if (/payment claim|during the works|monthly/i.test(text)) return "During performance";
  if (/practical completion|completion/i.test(text)) return "At completion";
  return "Before commencement";
}

export function commercialRiskRows(report: AnalysisReport): string[][] {
  const label = report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "";
  return [
    ["Risk", "Severity", "Detail", "Source file", "Page", "Clause", "Snippet", "Label"],
    ...report.redFlags.map((flag) => [
      flag.title,
      flag.severity,
      flag.detail,
      flag.citation?.fileName ?? "",
      flag.citation?.page ? String(flag.citation.page) : "",
      flag.citation?.clause ?? "",
      flag.citation?.excerpt ?? "",
      label,
    ]),
  ];
}

export function rowsToCsv(rows: string[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

export function matrixXlsx(report: AnalysisReport): Uint8Array {
  return buildXlsx("Compliance Matrix", prioritisedMatrixRows(report));
}

export async function buildHandoffPdf(report: AnalysisReport): Promise<Uint8Array> {
  const brief = buildDecisionBrief(report);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const topActions = actionChecklistRows(report).slice(1).sort((left, right) => Number(left[2]) - Number(right[2])).slice(0, 5);
  const lines = [
    report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "BidCheck AU handoff pack",
    `${brief.verdict} - ${report.principal} - ${report.tenderTitle}`,
    "Decision support only. Verify every item against the original documents.",
    ...((report.unreadPages ?? []).length ? ["", "Unread pages", ...(report.unreadPages ?? []).map((item) => `- ${item}`)] : []),
    "",
    "Top actions",
    ...topActions.map((row, index) => `${index + 1}. ${row[0]} · priority ${row[2]} · ${row[3]}`),
    "",
    "Recommendation reasons",
    ...brief.reasons.map((item) => `- ${item.detail}`),
    "",
    "Mandatory Submission Requirements",
    ...brief.mandatory.map((item) => `- ${item.title}: ${item.detail}${citationSuffix(item)}`),
    "",
    "Pre-Award Conditions",
    ...brief.preAward.map((item) => `- ${item.title}: ${item.detail}${citationSuffix(item)}`),
    "",
    "Post-award / pre-commencement",
    ...brief.postAward.map((item) => `- ${item.title}: ${item.detail}${citationSuffix(item)}`),
    "",
    "Missing Information",
    ...(brief.missing.length ? brief.missing.map((item) => `- ${item.title}: ${item.detail}${citationSuffix(item)}`) : ["- None extracted. Still check the portal."]),
    "",
    "Commercial Risks",
    ...brief.commercial.map((item) => `- ${item.title}: ${item.detail}${citationSuffix(item)}`),
    "",
    "Confidence and limits",
    brief.confidence.ocr,
    ...brief.confidence.portalChecks,
    ...brief.confidence.assumptions,
    "",
    "Key dates",
    ...report.dates.map((item) => `- ${item.label}: ${item.value}`),
  ];
  let page = pdf.addPage([595, 842]);
  let y = 800;
  for (const line of lines) {
    const chunks = wrap(line, 95);
    for (const chunk of chunks) {
      if (y < 48) {
        page = pdf.addPage([595, 842]);
        y = 800;
      }
      page.drawText(chunk || " ", { x: 36, y, size: 9, font: chunk.startsWith("-") ? font : bold, color: rgb(0.1, 0.12, 0.16) });
      y -= 12;
    }
  }
  return pdf.save();
}

export function handoffCalendar(report: AnalysisReport): string {
  const ics = buildTenderIcs(report, []);
  if (!(report.fictionalSample || report.source === "sample")) return ics;
  return ics.replace("BEGIN:VCALENDAR", `BEGIN:VCALENDAR\nX-WR-CALNAME:${FICTIONAL_SAMPLE_LABEL}`);
}

function actionDone(item: { title: string; status?: string; detail: string; evidenceState?: string }): boolean {
  return item.evidenceState === "verified" || item.evidenceState === "user_completed";
}

function matrixRow(priority: number, section: string, item: { title: string; status?: string; detail: string; citation: AnalysisReport["compliance"][number]["citation"]; evidence: string }, label: string): string[] {
  return [
    String(priority),
    section,
    item.title,
    item.status ?? "",
    item.detail,
    item.citation?.fileName ?? "",
    item.citation?.page ? String(item.citation.page) : "",
    item.citation?.clause ?? "",
    item.citation?.excerpt ?? "",
    item.evidence === "manual" ? "Requires manual portal check" : "Verified from uploaded documents",
    label,
  ];
}

function citationSuffix(item: { citation: AnalysisReport["compliance"][number]["citation"] }): string {
  if (!item.citation) return "";
  return ` [${item.citation.fileName ?? "document"} p.${item.citation.page ?? "?"} ${item.citation.clause ?? ""}]`.replace(/\s+]/, "]");
}

function citationLabel(item: { citation?: AnalysisReport["compliance"][number]["citation"] }): string {
  if (!item.citation) return "Requires manual check";
  return `${item.citation.fileName ?? "document"} p${item.citation.page ?? "?"} ${item.citation.clause ?? ""}`.trim();
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function wrap(text: string, width: number): string[] {
  if (!text) return [""];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > width) {
      if (current) lines.push(current);
      current = word;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines;
}

export function downloadBytes(bytes: Uint8Array, fileName: string, type: string): void {
  const blob = new Blob([Uint8Array.from(bytes)], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadText(text: string, fileName: string, type: string): void {
  downloadBytes(new TextEncoder().encode(text), fileName, type);
}
