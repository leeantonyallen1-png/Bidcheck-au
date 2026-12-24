import type { AnalysisReport } from "./types";

export function complianceCsv(report: AnalysisReport): string {
  const header = ["Requirement", "Category", "Status", "Detail", "Page", "Clause", "Excerpt"];
  const rows = report.compliance.map((item) => [
    item.requirement,
    item.category,
    item.status.toUpperCase(),
    item.detail,
    item.citation?.page?.toString() ?? "",
    item.citation?.clause ?? "",
    item.citation?.excerpt ?? "",
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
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
