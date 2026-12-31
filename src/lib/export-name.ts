import type { AnalysisReport } from "./types";

export function exportStem(report: Pick<AnalysisReport, "reference" | "tenderTitle">): string {
  const source = report.reference?.trim() || report.tenderTitle?.trim() || "tender";
  const slug = source
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72);
  return slug || "tender";
}

export function exportFileName(
  report: Pick<AnalysisReport, "reference" | "tenderTitle">,
  suffix: string,
): string {
  return `${exportStem(report)}-${suffix}`;
}
