import { formatCitation } from "./report-facts";
import { FICTIONAL_SAMPLE_LABEL, FINDING_CLASS_LABEL, type AnalysisReport } from "./types";

export function complianceCsv(report: AnalysisReport): string {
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
      FINDING_CLASS_LABEL[item.findingClass] ?? item.findingClass,
      item.status.toUpperCase(),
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
  if (note) {
    return [`"${note}"`, ...lines].join("\r\n");
  }
  return lines.join("\r\n");
}

function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsv(report: AnalysisReport): void {
  const blob = new Blob(["\uFEFF" + complianceCsv(report)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${report.reference ?? "bidcheck"}-compliance-matrix.csv`;
  link.click();
  URL.revokeObjectURL(url);
}
