import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { buildDecisionBrief } from "./decision-brief";
import { buildActionRegister, registerMatrixRows, registerPlainText, topRegisterActions } from "./handoff-register";
import { buildTenderIcs } from "./ics";
import { guardRenderedText } from "./output-guard";
import { buildXlsx } from "./xlsx";
import { FICTIONAL_SAMPLE_LABEL, type AnalysisReport } from "./types";

export function prioritisedMatrixRows(report: AnalysisReport): string[][] {
  const label = report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "";
  const register = buildActionRegister(report);
  if (report.registerMode === "onepass") {
    return [
      ["Requirement", "Clause", "Document", "Page", "Status", "Evidence", "Response reference", "Label"],
      ...register.map((row) => [row.requirement, row.clause, row.document, row.page, row.status, row.evidenceQuote, row.id, label]),
    ];
  }
  return [
    ["Requirement", "Clause", "Document", "Page", "Status", "Evidence", "Response reference", "Label"],
    ...report.compliance.map((item) => {
      const row = register.find((entry) => entry.id === item.id);
      return [
        item.requirement,
        item.citation?.clause ?? row?.clause ?? "",
        item.citation?.fileName ?? report.fileName,
        item.citation?.page ? String(item.citation.page) : "",
        row?.status ?? (item.status === "missing" ? "missing" : "to confirm"),
        item.citation?.excerpt ?? "",
        item.id,
        label,
      ];
    }),
    ...report.schedules.map((item) => [
      item.name,
      item.citation?.clause ?? "",
      item.citation?.fileName ?? report.fileName,
      item.citation?.page ? String(item.citation.page) : "",
      register.find((entry) => entry.requirement.toLowerCase().includes(item.name.toLowerCase()) || item.name.toLowerCase().includes(entry.requirement.toLowerCase()))?.status
        ?? (item.description?.startsWith("N/A") ? "n/a" : item.requiredStatus === "optional" ? "optional" : item.requiredStatus === "conditional" || !item.required ? "conditional" : "required"),
      item.citation?.excerpt ?? "",
      item.id,
      label,
    ]),
    ...report.redFlags.map((flag) => [
      flag.title,
      flag.citation?.clause ?? "",
      flag.citation?.fileName ?? report.fileName,
      flag.citation?.page ? String(flag.citation.page) : "",
      "to confirm",
      flag.citation?.excerpt ?? flag.detail,
      flag.id,
      label,
    ]),
    ...report.dates.map((item) => [
      item.label,
      item.citation?.clause ?? "",
      item.citation?.fileName ?? report.fileName,
      item.citation?.page ? String(item.citation.page) : "",
      item.supersededValue ? "superseded" : "to confirm",
      item.citation?.excerpt ?? item.value,
      item.id,
      label,
    ]),
    ...(report.evaluationCriteria ?? []).map((item) => [
      item.criterion,
      item.citation.clause ?? "",
      item.citation.fileName ?? report.fileName,
      item.citation.page ? String(item.citation.page) : "",
      "to confirm",
      item.citation.excerpt,
      item.id,
      label,
    ]),
  ];
}

export function actionChecklistRows(report: AnalysisReport): string[][] {
  const label = report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "";
  const rows = buildActionRegister(report).map((item) => [
    item.action,
    item.owner,
    String(item.priority),
    item.due,
    /Profile says attended/i.test(`${item.finding} ${item.action}`)
      ? "Reported complete pending confirmation"
      : item.status === "optional"
        ? "Optional"
        : item.status === "historical" || item.status === "superseded"
          ? item.status
          : "Open",
    item.sources,
    label,
  ]);
  return [["Action", "Owner", "Priority", "Due date", "Status", "Source", "Label"], ...rows];
}

export function actionRegisterRows(report: AnalysisReport): string[][] {
  return registerMatrixRows(report);
}

export function commercialRiskRows(report: AnalysisReport): string[][] {
  const label = report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "";
  const risks = buildActionRegister(report).filter((row) => row.category === "Commercial risk");
  return [
    ["Risk", "Severity", "Detail", "Source file", "Page", "Clause", "Snippet", "Label"],
    ...risks.map((row) => [row.requirement, row.priority === 3 ? "high" : "medium", row.finding, row.document, row.page, row.clause, row.evidenceQuote, label]),
  ];
}

export function rowsToCsv(rows: string[][]): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\n");
}

export function matrixXlsx(report: AnalysisReport): Uint8Array {
  return buildXlsx("Compliance Matrix", prioritisedMatrixRows(report));
}

export function registerXlsx(report: AnalysisReport): Uint8Array {
  return buildXlsx("Action Register", registerMatrixRows(report));
}

export function registerEmailText(report: AnalysisReport): string {
  return registerPlainText(report).split("\n").map((line) => guardRenderedText(line, "email")).join("\n");
}

export async function buildHandoffPdf(report: AnalysisReport): Promise<Uint8Array> {
  const brief = buildDecisionBrief(report);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const register = buildActionRegister(report);
  const topActions = topRegisterActions(report);
  const sections: Array<{ title: string; lines: string[] }> = [
    {
      title: "Action register",
      lines: [
        report.fictionalSample || report.source === "sample" ? FICTIONAL_SAMPLE_LABEL : "BidCheck AU action register",
        `${brief.verdict} - ${report.principal} - ${report.tenderTitle}`,
        "Decision support only. Verify every item against the original documents.",
        "Priority 1 blockers, then mandatory returnables by due date, then commercial risks, then later obligations, then optional items.",
        "Owners and internal dates are suggested assignments.",
        "",
        "Top actions",
        ...topActions.map((row, index) => `${index + 1}. ${row.requirement} · ${row.action} · ${row.owner} · ${row.due}`),
      ],
    },
    {
      title: "Register rows",
      lines: register.map(
        (row) =>
          `${row.id} · P${row.priority} · ${row.requirement} · ${row.status} · “${row.evidenceQuote}” · ${row.document} p.${row.page || "?"} ${row.clause} · ${row.action} · ${row.owner} · ${row.due}`,
      ),
    },
    {
      title: "Summary",
      lines: ["Recommendation reasons", ...brief.reasons.map((item) => `- ${item.detail}`), "", "Key dates", ...report.dates.map((item) => `- ${item.label}: ${item.value}`)],
    },
  ];

  for (const section of sections) {
    let page = pdf.addPage([842, 595]);
    let y = 560;
    page.drawText(section.title, { x: 28, y, size: 12, font: bold, color: rgb(0.1, 0.12, 0.16) });
    y -= 18;
    for (const line of section.lines) {
      const chunks = wrap(guardRenderedText(line, "pdf"), 130);
      for (const chunk of chunks) {
        if (y < 36) {
          page = pdf.addPage([842, 595]);
          y = 560;
          page.drawText(`${section.title} continued`, { x: 28, y, size: 11, font: bold, color: rgb(0.1, 0.12, 0.16) });
          y -= 16;
        }
        page.drawText(chunk || " ", { x: 28, y, size: 8, font: chunk.startsWith("Top") || chunk.startsWith("Recommendation") || chunk.startsWith("Key dates") ? bold : font, color: rgb(0.1, 0.12, 0.16) });
        y -= 11;
      }
    }
  }
  return pdf.save();
}

export function handoffCalendar(report: AnalysisReport): string {
  const ics = buildTenderIcs(report, []);
  if (!(report.fictionalSample || report.source === "sample")) return ics;
  return ics.replace("BEGIN:VCALENDAR", `BEGIN:VCALENDAR\nX-WR-CALNAME:${FICTIONAL_SAMPLE_LABEL}`);
}

function csvCell(value: string): string {
  return `"${value.replace(/\r\n|\n|\r/g, " ").replace(/"/g, '""')}"`;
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
