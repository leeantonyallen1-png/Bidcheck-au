import { guardRenderedText } from "./output-guard";
import { dateCardLabel, formatCitation, isBaselineCoverGap, supersededExportLabel } from "./report-facts";
import type { TrackedSchedule } from "./schedule-tracker";
import { FICTIONAL_SAMPLE_LABEL, FINDING_CLASS_LABEL, type AnalysisReport } from "./types";

export function complianceCsv(report: AnalysisReport, schedules: TrackedSchedule[] = []): string {
  const multiFile = (report.fileNames?.length ?? 0) > 1;
  const header = [
    "Requirement",
    "Category",
    "Finding class",
    "Status",
    "Detail",
    "Page",
    "Clause",
    "Excerpt",
    "Source file",
    "Note",
  ];
  const note = report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "";
  const rows = [
    ...report.compliance.map((item) => [
      item.requirement,
      item.category,
      isBaselineCoverGap(item) ? "Commercial / statutory NO-GO" : FINDING_CLASS_LABEL[item.findingClass] ?? item.findingClass,
      item.status === "pass" && item.selfReported ? "PASS (self-reported)" : item.status.toUpperCase(),
      item.detail,
      formatCitation(item.citation, multiFile),
      item.citation?.clause ?? "",
      item.citation?.excerpt ?? "",
      item.citation?.fileName ?? report.fileName,
      note,
    ]),
    ...report.redFlags.map((flag) => [
      flag.title,
      "Commercial",
      FINDING_CLASS_LABEL[flag.findingClass] ?? "Commercial Risk",
      flag.severity.toUpperCase(),
      flag.detail,
      formatCitation(flag.citation, multiFile),
      flag.citation?.clause ?? "",
      flag.citation?.excerpt ?? "",
      flag.citation?.fileName ?? report.fileName,
      note,
    ]),
  ];
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(","));
  const scheduleHeader = ["Returnable", "Required", "Done", "Owner", "Due date", "Reference", "Note"];
  const scheduleRows = schedules.map((item) => [
    item.name,
    item.requiredStatus === "optional" ? "Optional" : item.requiredStatus === "conditional" || !item.required ? "If applicable" : "Required",
    item.done ? "Yes" : "No",
    item.owner.trim() || (item.suggestedOwner ? `Suggested: ${item.suggestedOwner}` : ""),
    [item.dueDate, item.dueTime, item.dueTimezone].filter(Boolean).join(" "),
    formatCitation(item.citation, multiFile),
    note,
  ]);
  const scheduleLines = [scheduleHeader, ...scheduleRows].map((row) => row.map(csvCell).join(","));
  const extra: string[] = [];
  if ((report.unreadPages ?? []).length) {
    extra.push(csvLine(["Unread pages", "", "", "", "", "", "", "", "", "", ""], header.length));
    (report.unreadPages ?? []).forEach((item) => extra.push(csvLine([item], header.length)));
  }
  if (report.incompletePack || report.missingDocuments) {
    extra.push(csvLine(["INCOMPLETE PACK — VERIFY MISSING DOCUMENTS"], header.length));
    if (report.missingDocuments) {
      extra.push(csvLine([report.missingDocuments.detail], header.length));
      report.missingDocuments.references.forEach((reference) => extra.push(csvLine([reference], header.length)));
    }
  }
  if (report.hardBlockers?.length) {
    const missingHard = report.compliance.filter((item) => item.findingClass === "hard_blocker" && item.status === "missing");
    extra.push(csvLine([missingHard.length && missingHard.every((item) => isBaselineCoverGap(item)) ? "Commercial / statutory NO-GO" : "Hard submission blockers"], header.length));
    report.hardBlockers.forEach((blocker) => extra.push(csvLine([blocker], header.length)));
  }
  const closing = report.dates.find((item) => item.id === "closing");
  if (closing) {
    extra.push(csvLine(["Controlling closing date", dateCardLabel(closing)], header.length));
    if (closing.citation) extra.push(csvLine([formatCitation(closing.citation, multiFile)], header.length));
    const superseded = supersededExportLabel(closing);
    if (superseded) extra.push(csvLine([superseded], header.length));
    if (closing.verificationWarning) extra.push(csvLine([closing.verificationWarning], header.length));
  }
  const schedulePadded = scheduleLines.map((line, index) => index === 0 ? csvLine(scheduleHeader, header.length) : csvLine(scheduleRows[index - 1] ?? [], header.length));
  const body = [...lines, csvLine(["Returnable schedules"], header.length), ...schedulePadded, ...extra].join("\r\n");
  if (note) {
    return [csvLine([note], header.length), body].join("\r\n");
  }
  return body;
}

function csvLine(values: string[], width: number): string {
  const cells = [...values];
  while (cells.length < width) cells.push("");
  return cells.slice(0, width).map(csvCell).join(",");
}

function csvCell(value: string): string {
  const guarded = guardRenderedText(value, "csv");
  const safe = /^[=+\-@]/.test(guarded) ? `'${guarded}` : guarded;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsv(report: AnalysisReport, schedules: TrackedSchedule[] = []): void {
  const blob = new Blob(["\uFEFF" + complianceCsv(report, schedules)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${(report.reference ?? report.tenderTitle ?? "tender").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "tender"}-compliance-matrix.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
