import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { buildDecisionBrief } from "./decision-brief";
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
          status: item.required ? "Required" : "If applicable",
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
  const close = report.dates.find((item) => item.id === "closing")?.value ?? "";
  const questions = report.dates.find((item) => item.id === "questions")?.value ?? close;
  const label = report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "";
  const rows: Array<[string, string, string, string, string, string, string]> = [
    ...brief.mandatory.map((item) => [item.title, "Estimator", "1", isoDate(close), item.status === "pass" ? "Done" : "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
    ...brief.missing.map((item) => [item.title, "Bid manager", "1", isoDate(questions), "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
    ...brief.preAward.map((item) => [item.title, "Commercial manager", "2", "Before award", item.status === "pass" ? "Done" : "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
    ...brief.postAward.map((item) => [item.title, "Project manager", "3", "Before commencement", "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
    ...brief.commercial.map((item) => [item.title, "Commercial manager", item.status === "high" ? "1" : "2", isoDate(questions), "Open", citationLabel(item), label] as [string, string, string, string, string, string, string]),
  ];
  return [
    ["Action", "Owner", "Priority", "Due date", "Status", "Source", "Label"],
    ...rows,
  ];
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
  const lines = [
    report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "BidCheck AU handoff pack",
    `${brief.verdict} - ${report.principal} - ${report.tenderTitle}`,
    "Decision support only. Verify every item against the original documents.",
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

function isoDate(value: string): string {
  const named = value.match(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b/i);
  if (!named) return "";
  const months: Record<string, string> = {
    january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
    july: "07", august: "08", september: "09", october: "10", november: "11", december: "12",
  };
  return `${named[3]}-${months[named[2].toLowerCase()]}-${named[1].padStart(2, "0")}`;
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

function citationLabel(item: { citation: AnalysisReport["compliance"][number]["citation"] }): string {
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
