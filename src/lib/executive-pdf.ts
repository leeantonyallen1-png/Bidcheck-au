import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { BIDCHECK_MARK_PATHS } from "@/lib/bidcheck-mark";
import {
  bidMeetingSummary,
  briefingStatus,
  closingFacts,
  complianceTally,
  contractForm,
  formatCitation,
  isBaselineCoverGap,
  supersededExportLabel,
  highRedFlagCount,
} from "./report-facts";
import type { TrackedSchedule } from "./schedule-tracker";
import {
  FICTIONAL_SAMPLE_LABEL,
  FINDING_CLASS_LABEL,
  INCOMPLETE_PACK_LABEL,
  type AnalysisReport,
  type VerificationRecord,
} from "./types";

const NAVY = rgb(15 / 255, 23 / 255, 42 / 255);
const AMBER = rgb(234 / 255, 88 / 255, 12 / 255);
const OCHRE = rgb(0.769, 0.518, 0.165);
const INK = rgb(0.102, 0.09, 0.078);
const MUTED = rgb(0.36, 0.337, 0.306);

export async function downloadExecutivePdf(
  report: AnalysisReport,
  schedules: TrackedSchedule[] = [],
  verification?: VerificationRecord | null,
): Promise<void> {
  const bytes = await buildExecutivePdf(report, schedules, verification);
  const blob = new Blob([Uint8Array.from(bytes)], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName(report.reference ?? report.tenderTitle ?? "tender")}-executive-brief.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function buildExecutivePdf(
  report: AnalysisReport,
  schedules: TrackedSchedule[] = [],
  verification?: VerificationRecord | null,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const writer = new PdfWriter(pdf, font, bold, Boolean(report.fictionalSample || report.source === "sample"));
  const multiFile = (report.fileNames?.length ?? 0) > 1;

  writer.banner();
  if (report.fictionalSample || report.source === "sample") {
    writer.sampleBanner(FICTIONAL_SAMPLE_LABEL);
  }
  writer.heading(report.tenderTitle);
  if ((report.unreadPages ?? []).length) {
    writer.section("Unread pages");
    (report.unreadPages ?? []).forEach((item) => writer.paragraph(`• ${item}`));
  }
  writer.muted(
    `${report.principal}${report.reference ? `  ·  ${report.reference}` : ""}  ·  ${report.fileName}  ·  ${report.pageCount} pages`,
  );
  writer.gap(8);
  writer.line(
    `${report.hardBlockerOverride ? "Verdict: NO-GO (Hard Blocker Override)" : `Verdict: ${report.verdict}`}     Score: ${report.score}/100     Analysis: ${report.analysisLabel ?? (report.analysisMode === "ai" ? "AI extraction, quotes verified" : "AU/WA parser")}`,
  );
  if (report.hardBlockers?.length) {
    writer.muted(
      report.compliance.some((item) => isBaselineCoverGap(item)) &&
        report.compliance.filter((item) => item.findingClass === "hard_blocker" && item.status === "missing").every((item) => isBaselineCoverGap(item))
        ? "Commercial / statutory NO-GO"
        : "Hard submission blockers",
    );
    report.hardBlockers.forEach((blocker) => writer.paragraph(`• ${blocker}`));
  }
  if (report.incompletePack || report.missingDocuments) {
    writer.section(INCOMPLETE_PACK_LABEL);
    if (report.missingDocuments) {
      writer.paragraph(report.missingDocuments.detail);
      report.missingDocuments.references.forEach((reference) => writer.paragraph(`• ${reference}`));
    }
  }

  const close = closingFacts(report);
  writer.section("Key facts");
  writer.line(`Closing: ${close.value}${close.timezone && !close.value.includes(close.timezone) ? ` ${close.timezone}` : ""}`);
  writer.line(`Timezone: ${report.timezoneLabel || report.timezoneNote}`);
  writer.line(
    close.closed
      ? "Status: CLOSED"
      : close.daysLeft !== null
        ? `Days left: ${close.daysLeft}`
        : "Days left: check the RFT",
  );
  writer.line(`Site briefing: ${briefingStatus(report)}`);
  writer.line(`Contract form: ${contractForm(report)}`);
  writer.line(`High red flags: ${highRedFlagCount(report)}     Total red flags: ${report.redFlagCount}`);
  if (!report.preview) {
    const tally = complianceTally(report);
    writer.line(`Compliance: ${tally.pass} pass  ·  ${tally.check} check  ·  ${tally.missing} missing`);
  }

  writer.section("Commercial summary");
  writer.paragraph(report.briefing?.summary || report.summary);

  if (report.briefing) {
    writer.section("Estimator briefing notes");
    if (report.briefing.clarificationQuestions.length) {
      writer.muted(report.tenderPortal ? `${report.tenderPortal} clarification questions` : "Clarification questions for the buyer's tender portal");
      report.briefing.clarificationQuestions.forEach((question, index) => {
        writer.paragraph(`${index + 1}. ${question}`);
      });
    }
    if (report.briefing.takeaways.length) {
      writer.muted("Bid-strategy takeaways");
      report.briefing.takeaways.forEach((item) => writer.paragraph(`• ${item}`));
    }
  }

  writer.section("Key reasons");
  report.reasons.forEach((reason) => writer.paragraph(`• ${reason}`));
  if (report.blockers.length) {
    writer.muted("Blockers");
    report.blockers.forEach((blocker) => writer.paragraph(`• ${blocker}`));
  }

  if (!report.preview) {
    writer.section("Critical dates");
    report.dates.forEach((item) => {
      writer.paragraph(`${item.label}: ${item.value}${item.time && !item.value.includes(item.time) ? ` ${item.time}` : ""}${item.timezone ? ` (${item.timezone})` : ""}`);
      if (item.calendarNote) writer.muted(item.calendarNote);
      const superseded = supersededExportLabel(item);
      if (superseded) writer.muted(superseded);
      if (item.verificationWarning) writer.muted(item.verificationWarning);
      writer.muted(`${formatCitation(item.citation, multiFile)}${item.citation?.excerpt ? ` — ${item.citation.excerpt}` : ""}`);
    });

    writer.section("Compliance summary");
    report.compliance.forEach((item) => {
      writer.paragraph(
        `${item.status === "pass" && item.selfReported ? "PASS (self-reported)" : item.status.toUpperCase()}  ·  ${isBaselineCoverGap(item) ? "Commercial / statutory NO-GO" : FINDING_CLASS_LABEL[item.findingClass] ?? item.findingClass}  ·  ${item.title ?? item.requirement}${item.detail && item.detail !== (item.title ?? item.requirement) ? ` — ${item.detail}` : ""}`,
      );
      writer.muted(`${formatCitation(item.citation, multiFile)}${item.citation?.excerpt ? ` — ${item.citation.excerpt}` : ""}`);
    });

    writer.section("Returnable schedules");
    const tracked = schedules.length
      ? schedules
      : report.schedules.map((item) => ({ ...item, done: false, owner: "", dueDate: "", suggestedOwner: "Estimator", dueTime: null, dueTimezone: null }));
    if (!tracked.length) writer.paragraph("No returnable schedules were clearly listed.");
    tracked.forEach((item) => {
      writer.paragraph(
        `${item.done ? "Done" : "Open"}  ·  ${item.requiredStatus === "optional" ? "Optional" : item.requiredStatus === "conditional" || !item.required ? "If applicable" : "Required"}  ·  ${item.name}`,
      );
      writer.muted(
        `Owner: ${item.owner.trim() || (item.suggestedOwner ? `Suggested: ${item.suggestedOwner}` : "Unassigned")}  ·  Due: ${[item.dueDate, item.dueTime, item.dueTimezone].filter(Boolean).join(" ") || "Not set"}  ·  ${formatCitation(item.citation, multiFile)}${
          item.citation?.excerpt ? ` — ${item.citation.excerpt}` : ""
        }`,
      );
    });

    writer.section("Evaluation criteria");
    if (!(report.evaluationCriteria ?? []).length) writer.paragraph("No evaluation weightings were extracted.");
    (report.evaluationCriteria ?? []).forEach((item) => {
      writer.paragraph(`${item.criterion}: ${item.weighting}${item.supersededBy ? ` · updated by ${item.supersededBy}` : ""}`);
      writer.muted(`${formatCitation(item.citation, multiFile)} — ${item.citation.excerpt}`);
    });

    writer.section("Commercial red flags");
    if (!report.redFlags.length) writer.paragraph("No standard commercial red flags were extracted.");
    report.redFlags.forEach((flag) => {
      writer.paragraph(
        `${flag.severity.toUpperCase()}  ·  ${FINDING_CLASS_LABEL[flag.findingClass] ?? "Commercial Risk"}  ·  ${flag.title} — ${flag.detail}`,
      );
      writer.muted(`${formatCitation(flag.citation, multiFile)}${flag.citation?.excerpt ? ` — ${flag.citation.excerpt}` : ""}`);
    });
  }

  if (verification && (verification.reviewer || verification.verifiedOn || verification.notes)) {
    writer.section("AI-Use and Human Verification Record");
    writer.paragraph(`Reviewer: ${verification.reviewer || "Not recorded"}`);
    writer.paragraph(`Verification date: ${verification.verifiedOn || "Not recorded"}`);
    if (verification.notes) writer.paragraph(`Notes: ${verification.notes}`);
  }

  writer.gap(10);
  writer.muted(report.disclaimer);
  writer.gap(6);
  writer.muted(bidMeetingSummary(report).split("\n")[0] ?? "BidCheck AU");
  return pdf.save();
}

class PdfWriter {
  private page: PDFPage;
  private y: number;
  private readonly width = 595;
  private readonly height = 842;
  private readonly margin = 48;

  constructor(
    private readonly pdf: PDFDocument,
    private readonly font: PDFFont,
    private readonly bold: PDFFont,
    private readonly fictionalSample = false,
  ) {
    this.page = pdf.addPage([this.width, this.height]);
    this.y = this.height - this.margin;
  }

  banner() {
    this.page.drawRectangle({ x: 0, y: this.height - 54, width: this.width, height: 54, color: rgb(1, 1, 1) });
    this.page.drawRectangle({ x: 0, y: this.height - 56, width: this.width, height: 2, color: AMBER });
    if (this.fictionalSample) this.drawSampleWatermark();
    const markScale = 0.145;
    this.drawMark(this.margin - 112 * markScale, this.height - 13 + 253 * markScale, markScale);
    const titleX = this.margin + 40;
    const titleY = this.height - 30;
    this.page.drawText("BidCheck", { x: titleX, y: titleY, size: 13, font: this.bold, color: NAVY });
    const bidWidth = this.bold.widthOfTextAtSize("BidCheck", 13);
    this.page.drawText("AU", { x: titleX + bidWidth + 5, y: titleY, size: 13, font: this.bold, color: AMBER });
    const auWidth = this.bold.widthOfTextAtSize("AU", 13);
    this.page.drawText("EXECUTIVE BRIEF", {
      x: titleX + bidWidth + auWidth + 16,
      y: titleY + 1,
      size: 9,
      font: this.bold,
      color: MUTED,
    });
    this.y = this.height - 76;
  }

  sampleBanner(text: string) {
    this.ensure(22);
    this.page.drawRectangle({
      x: this.margin,
      y: this.y - 6,
      width: this.width - this.margin * 2,
      height: 20,
      color: rgb(1, 0.95, 0.8),
    });
    this.page.drawText(text, { x: this.margin + 8, y: this.y, size: 8, font: this.bold, color: AMBER });
    this.y -= 24;
  }

  private drawSampleWatermark() {
    this.page.drawText(FICTIONAL_SAMPLE_LABEL, {
      x: 70,
      y: 400,
      size: 11,
      font: this.bold,
      color: rgb(0.85, 0.55, 0.2),
      opacity: 0.18,
    });
  }

  private drawMark(x: number, y: number, scale: number) {
    const paths = [
      [BIDCHECK_MARK_PATHS.upperB, NAVY],
      [BIDCHECK_MARK_PATHS.lowerB, NAVY],
      [BIDCHECK_MARK_PATHS.check, NAVY],
      [BIDCHECK_MARK_PATHS.checkTip, AMBER],
    ] as const;
    for (const [path, color] of paths) {
      this.page.drawSvgPath(path, { x, y, scale, color });
    }
  }

  heading(text: string) {
    this.ensure(28);
    this.drawWrapped(text, this.bold, 16, INK, 20);
  }

  section(text: string) {
    this.gap(12);
    this.ensure(22);
    this.page.drawText(text.toUpperCase(), { x: this.margin, y: this.y, size: 10, font: this.bold, color: OCHRE });
    this.y -= 16;
  }

  line(text: string) {
    this.paragraph(text);
  }

  muted(text: string) {
    this.drawWrapped(text, this.font, 9, MUTED, 12);
  }

  paragraph(text: string) {
    this.drawWrapped(text, this.font, 10, INK, 13);
  }

  gap(amount: number) {
    this.y -= amount;
  }

  private drawWrapped(text: string, font: PDFFont, size: number, color: ReturnType<typeof rgb>, leading: number) {
    const lines = wrapText(text, font, size, this.width - this.margin * 2);
    for (const line of lines) {
      this.ensure(leading + 2);
      this.page.drawText(line, { x: this.margin, y: this.y, size, font, color });
      this.y -= leading;
    }
  }

  private ensure(needed: number) {
    if (this.y - needed > this.margin) return;
    this.page = this.pdf.addPage([this.width, this.height]);
    this.banner();
  }
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";
  const pushWord = (word: string) => {
    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      current = word;
      return;
    }
    let chunk = "";
    for (const char of word) {
      const next = chunk + char;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) chunk = next;
      else {
        if (chunk) lines.push(chunk);
        chunk = char;
      }
    }
    current = chunk;
  };
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      current = next;
    } else {
      if (current) lines.push(current);
      pushWord(word);
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function safeName(value: string): string {
  return value.replace(/[^\w.\-]+/g, "-").slice(0, 60) || "bidcheck";
}
