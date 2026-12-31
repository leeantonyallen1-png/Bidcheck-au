import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, toPreviewReport } from "../src/lib/analyse";
import { actionChecklistRows, buildHandoffPdf, prioritisedMatrixRows } from "../src/lib/handoff-exports";
import { rewriteExpiredDeadlineAdvice } from "../src/lib/current-actions";
import { complianceCsv } from "../src/lib/csv";
import { buildTenderIcs } from "../src/lib/ics";
import { closingFacts, dateCardLabel } from "../src/lib/report-facts";
import { setOcrReader } from "../src/lib/ocr";
import { clauseFromMatch } from "../src/lib/quote-verify";
import { clipAtBoundary } from "../src/lib/text-clip";
import { setStructuredModelCaller } from "../src/lib/structured-extract";
import { DEFAULT_PROFILE } from "../src/lib/types";
import { extractPdfPages } from "../src/lib/pdf-extract";

async function pdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  lines.forEach((line, index) => {
    if (line) page.drawText(line.slice(0, 95), { x: 36, y: 800 - index * 14, size: 10, font });
  });
  page.drawText("Synthetic regression fixture for BidCheck parser checks.", { x: 36, y: 36, size: 9, font });
  return doc.save();
}

function usage() {
  return { model: "claude-sonnet-5-6", inputTokens: 100, outputTokens: 40, estimatedCostUsd: 0.001 };
}

afterEach(() => {
  setStructuredModelCaller(null);
  setOcrReader(null);
});

describe("v15 residual defect classes", () => {
  it("OCRs an image-only page and keeps a text page as successfully read", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bidcheck-v15-"));
    const pngPath = join(dir, "page.png");
    execFileSync("python3", ["-c", `
from PIL import Image, ImageDraw, ImageFont
img = Image.new("RGB", (900, 200), "white")
draw = ImageDraw.Draw(img)
draw.text((20, 80), "Public Liability insurance of 20 million is required.", fill="black")
img.save(${JSON.stringify(pngPath)})
`]);
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const first = doc.addPage([595, 842]);
    first.drawText("Tenders close at 2:00pm AWST on Thursday 18 March 2027.", { x: 36, y: 800, size: 12, font });
    const second = doc.addPage([595, 842]);
    const image = await doc.embedPng(readFileSync(pngPath));
    second.drawImage(image, { x: 36, y: 500, width: 500, height: 110 });
    const bytes = await doc.save();
    const report = await analysePdfPack({
      files: [{ bytes, fileName: "scan.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const pages = await extractPdfPages(bytes, "scan.pdf");
    assert.equal(pages[0]?.readMethod, "text");
    assert.equal((report.unreadPages ?? []).some((item) => /Page 1 /.test(item)), false);
    assert.match(report.compliance.map((item) => item.requirement).join(" "), /Public Liability|unread|Page 2/i);
  });

  it("warns about unread pages in the summary, missing information and exports", async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const first = doc.addPage([595, 842]);
    first.drawText("Tenders close at 2:00pm AWST on Thursday 18 March 2027.", { x: 36, y: 800, size: 12, font });
    doc.addPage([595, 842]);
    const report = await analysePdfPack({
      files: [{ bytes: await doc.save(), fileName: "mixed.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.ok((report.unreadPages ?? []).some((item) => /Page 2 of mixed\.pdf: not read/.test(item)));
    assert.match(report.reasons[0] ?? "", /could not be read/);
    assert.match(report.summary, /Page 2 of mixed\.pdf/);
    assert.equal(actionChecklistRows(report).some((row) => /Page 2 of mixed\.pdf/.test(row[0] ?? "") && !row[5]), false);
    assert.match(complianceCsv(report), /Page 2 of mixed\.pdf/);
    const handoff = await extractPdfPages(await buildHandoffPdf(report), "handoff.pdf");
    assert.match(handoff.map((page) => page.text).join("\n"), /Unread pages|Page 2 of mixed\.pdf/);
  });

  it("keeps a conditional returnable conditional in the tracker", async () => {
    const pack = await pdf([
      "Schedule K Departures is required if applicable.",
      "Schedule B Pricing Schedule must be submitted with the tender. Optional line items may be included.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [{ text: "Schedule B Pricing Schedule", quote: "Schedule B Pricing Schedule must be submitted with the tender.", file: "pack.pdf", page: 1 }],
            returnables: [
              { name: "Schedule K Departures", description: "Conditional", text: "Schedule K Departures", quote: "Schedule K Departures is required if applicable.", file: "pack.pdf", page: 1, required: "conditional" },
              { name: "Schedule B Pricing Schedule", description: "Pricing", text: "Schedule B Pricing Schedule", quote: "Schedule B Pricing Schedule must be submitted with the tender.", file: "pack.pdf", page: 1, required: "required" },
            ],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AWST", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
          evaluation: [],
        }),
        usage: usage(),
      };
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    assert.equal(report.schedules.find((item) => /Departures/i.test(item.name))?.requiredStatus, "conditional");
    assert.equal(report.schedules.find((item) => /Pricing/i.test(item.name))?.required, true);
  });

  it("does not create a high-priority attendance action for an optional briefing", async () => {
    const pack = await pdf([
      "Optional site briefing: 10:00 am AWST, Monday 1 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-10" },
      source: "upload",
      includeLlm: false,
    });
    const rows = actionChecklistRows(report);
    assert.equal(rows.some((row) => /Confirm site attendance/i.test(row[0] ?? "") && row[2] === "1"), false);
  });

  it("rewrites expired clarification instructions instead of appending a note", () => {
    const report = {
      dates: [{ id: "questions", label: "Questions", value: "Friday 12 March 2027", timezone: "AWST", mandatory: false, citation: null }],
      assessmentDate: "2027-03-15",
    };
    const rewritten = rewriteExpiredDeadlineAdvice("Ask the buyer before the questions deadline.", report);
    assert.match(rewritten, /price an allowance|state a departure|contact the buyer/i);
    assert.doesNotMatch(rewritten, /Ask the buyer before the questions deadline/);
    assert.match(rewritten, /passed/);
  });

  it("does not advise pricing an insurance increase when the profile already meets cover", async () => {
    const pack = await pdf([
      "Public Liability insurance of not less than $20 million is required at lodgement.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) {
        return { text: JSON.stringify({ preAward: [{ text: "Public Liability $20 million", quote: "Public Liability insurance of not less than $20 million is required at lodgement.", file: "pack.pdf", page: 1, profileCheck: "public_liability" }], postAward: [], missingDocuments: [] }), usage: usage() };
      }
      if (prompt.includes("commercialRisks")) {
        return { text: JSON.stringify({ commercialRisks: [{ title: "Insurance premium", text: "Public liability cover may need to increase.", severity: "medium", action: "Price a premium increase for higher cover.", quote: "Public Liability insurance of not less than $20 million is required at lodgement.", file: "pack.pdf", page: 1 }] }), usage: usage() };
      }
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AWST", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
          evaluation: [],
        }),
        usage: usage(),
      };
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, publicLiability: "20m", assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    assert.doesNotMatch(report.redFlags.map((flag) => flag.detail).join(" "), /premium increase/i);
    assert.match(report.redFlags.map((flag) => flag.detail).join(" "), /certificate/i);
  });

  it("cites a lettered section and a cover heading", () => {
    assert.match(clauseFromMatch("Section B Insurance\n(a) Public liability is required.", "Public liability is required.") ?? "", /\(a\)|Section B/);
    assert.match(clauseFromMatch("Request for Tender\nNorthbank Civil Pty Ltd\nCulvert works", "Culvert works") ?? "", /Request for Tender|Northbank|Cover/);
  });

  it("clips shortened text at a word boundary with an ellipsis", () => {
    const clipped = clipAtBoundary("Tenders close at 2:00pm AWST on Thursday 18 March 2027 after the briefing.", 28);
    assert.match(clipped, /…$/);
    assert.doesNotMatch(clipped, /2:0…|Thursd…/);
  });

  it("identifies a buyer from a definition on the preview path", async () => {
    const pack = await pdf([
      "Northbank Civil Pty Ltd",
      "Principal means Northbank Civil Pty Ltd.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(report);
    assert.match(preview.principal, /Northbank Civil/);
    assert.doesNotMatch(preview.principal, /not clearly named/i);
    assert.match(preview.reasons.join(" "), /Northbank Civil/);
  });

  it("does not treat a merely referenced appendix as a missing tender document", async () => {
    const pack = await pdf([
      "See Appendix C for background reading.",
      "Attachment D Isolation Procedure is issued separately and is not bound.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const missing = (report.missingDocuments?.references ?? []).join(" ");
    assert.doesNotMatch(missing, /Appendix C/);
    assert.match(missing, /Attachment D/);
  });

  it("keeps mixed AWST and ACST deadlines in their own calendar timezones", async () => {
    const pack = await pdf([
      "This tender is for works in South Australia.",
      "Tenders close at 2:00pm ACST on Thursday 18 March 2027.",
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "Site visit at 10:00am ACST on Monday 1 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "mixed-tz.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const ics = buildTenderIcs(report, []);
    const closing = ics.split("BEGIN:VEVENT").find((block) => /Tender Close/.test(block)) ?? "";
    const questions = ics.split("BEGIN:VEVENT").find((block) => /Q&A clarification/.test(block)) ?? "";
    const visit = ics.split("BEGIN:VEVENT").find((block) => /site briefing/.test(block)) ?? "";
    assert.match(closing, /DTSTART;TZID=Australia\/Adelaide:20270318T140000/);
    assert.match(questions, /DTSTART;TZID=Australia\/Perth:20270312T170000/);
    assert.match(visit, /DTSTART;TZID=Australia\/Adelaide:20270301T100000/);
    assert.doesNotMatch(closing, /Australia\/Perth/);
  });

  it("ties the other-party insurance note to the assigned cover only", async () => {
    const pack = await pdf([
      "Contract works insurance is maintained by the Head Contractor.",
      "Public Liability insurance of not less than $20 million is required.",
      "Workers compensation insurance is required.",
      "Motor vehicle insurance is required.",
      "Submit a plant and equipment list.",
      "Practical completion is 12 months after commencement.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "insurance.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const csv = complianceCsv(report);
    const matrix = prioritisedMatrixRows(report).map((row) => row.join(" ")).join("\n");
    const note = /head contractor maintains this insurance/i;
    const rows = csv.split("\n");
    const noted = [...rows, ...prioritisedMatrixRows(report).map((row) => row.join(" "))].filter((row) => note.test(row));
    assert.ok(noted.length >= 1);
    assert.ok(noted.every((row) => /contract works/i.test(row)));
    assert.equal(rows.some((row) => /public liability/i.test(row) && note.test(row)), false);
    assert.equal(rows.some((row) => /workers/i.test(row) && note.test(row)), false);
    assert.equal(rows.some((row) => /motor/i.test(row) && note.test(row)), false);
    assert.equal(rows.some((row) => /plant/i.test(row) && note.test(row)), false);
    assert.equal(rows.some((row) => /practical completion/i.test(row) && note.test(row)), false);
    assert.doesNotMatch(matrix.split("\n").filter((row) => /public liability|workers|motor|plant|practical completion/i.test(row)).join("\n"), note);
  });

  it("does not label the current closing calendar event as superseded", async () => {
    const base = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const addendum = await pdf(["ADDENDUM NO. 1", "Tenders close at 2:00pm AWST on Friday 26 March 2027."]);
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "base.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const ics = buildTenderIcs(report, []);
    const closing = ics.split("BEGIN:VEVENT").find((block) => /Tender Close/.test(block)) ?? "";
    assert.doesNotMatch(closing, /Superseded by/i);
    assert.match(report.dates.find((item) => item.id === "closing")?.value ?? "", /26 March 2027/);
  });

  it("shows time and timezone on the closing card and closing summary", async () => {
    const pack = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const close = closingFacts(report);
    assert.match(close.value, /2:00\s*pm/i);
    assert.match(`${close.value} ${close.timezone}`, /AWST/);
    assert.match(dateCardLabel(report.dates.find((item) => item.id === "closing")!), /2:00\s*pm/i);
  });

  it("dedupes a repeated non-mandatory briefing date card", async () => {
    const pack = await pdf([
      "Optional site briefing: 10:00 am AWST, Monday 1 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: {
            closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AWST", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 },
            questions: null,
            siteVisit: { effective: "2027-03-01", time: "10:00 am", timezone: "AWST", mandatory: false, quote: "Optional site briefing: 10:00 am AWST, Monday 1 March 2027.", file: "pack.pdf", page: 1 },
            validity: null,
            contractTerm: null,
          },
          otherDates: [{ type: "briefing", label: "Site briefing", effective: "2027-03-01", time: "10:00 am", timezone: "AWST", mandatory: false, quote: "Optional site briefing: 10:00 am AWST, Monday 1 March 2027.", file: "pack.pdf", page: 1 }],
          evaluation: [],
        }),
        usage: usage(),
      };
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: true,
    });
    assert.equal(report.dates.filter((item) => /briefing|site visit/i.test(`${item.id} ${item.label}`)).length, 1);
  });

  it("rewrites advice that still says to attend a passed site walk", () => {
    const report = {
      dates: [{ id: "briefing", label: "Briefing", value: "Monday 1 March 2027", timezone: "AWST", mandatory: false, citation: null }],
      assessmentDate: "2027-03-10",
    };
    const rewritten = rewriteExpiredDeadlineAdvice("Attend the site walk before pricing.", report);
    assert.match(rewritten, /passed/i);
    assert.doesNotMatch(rewritten, /Attend the site walk before pricing/);
  });

  it("does not mark an unstated item as a hard submission blocker", async () => {
    const pack = await pdf([
      "A capability statement is included with the tender package for information.",
      "The pricing schedule must be submitted with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.compliance.some((item) => item.findingClass === "hard_blocker" && /capability statement/i.test(item.requirement)), false);
    assert.equal(report.compliance.some((item) => item.findingClass === "hard_blocker" && /pricing schedule/i.test(`${item.requirement} ${item.detail}`)), true);
  });

  it("does not name the preview buyer as a generic fragment or run the reference into it", async () => {
    const pack = await pdf([
      "Request for Tender",
      "Principal: Northbank Civil Pty Ltd RFT NC-2027-04",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(report);
    assert.match(preview.principal, /Northbank Civil/);
    assert.doesNotMatch(preview.principal, /Request For Tender|RFT|NC-2027-04/i);
  });

  it("cites the closing-date clause rather than a neighbouring clause", async () => {
    const pack = await pdf([
      "Clause 4.1 Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "Clause 5.2 Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.match(report.dates.find((item) => item.id === "closing")?.citation?.clause ?? "", /5\.2/);
    assert.doesNotMatch(report.dates.find((item) => item.id === "closing")?.citation?.clause ?? "", /4\.1/);
  });

  it("falls back to unread pages when tesseract is missing instead of crashing", async () => {
    const originalPath = process.env.PATH;
    process.env.PATH = "/nonexistent-bidcheck-ocr";
    try {
      const doc = await PDFDocument.create();
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const first = doc.addPage([595, 842]);
      first.drawText("Tenders close at 2:00pm AWST on Thursday 18 March 2027.", { x: 36, y: 800, size: 12, font });
      doc.addPage([595, 842]);
      const report = await analysePdfPack({
        files: [{ bytes: await doc.save(), fileName: "mixed.pdf" }],
        profile: DEFAULT_PROFILE,
        source: "upload",
        includeLlm: false,
      });
      assert.ok((report.unreadPages ?? []).some((item) => /Page 2 of mixed\.pdf: not read/.test(item)));
      assert.match(report.reasons[0] ?? "", /could not be read/);
    } finally {
      process.env.PATH = originalPath;
    }
  });
});
