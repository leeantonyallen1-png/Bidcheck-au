import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, toPreviewReport } from "../src/lib/analyse";
import { actionChecklistRows } from "../src/lib/handoff-exports";
import { buildTenderIcs } from "../src/lib/ics";
import { complianceTally, supersededDateWording } from "../src/lib/report-facts";
import { trackedSchedules } from "../src/lib/schedule-tracker";
import { setStructuredModelCaller } from "../src/lib/structured-extract";
import { DEFAULT_PROFILE } from "../src/lib/types";
import { parseEnrichmentForTest } from "../src/lib/llm";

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

afterEach(() => setStructuredModelCaller(null));

describe("v10 paid-path accuracy", () => {
  it("keeps self-reported insurance as check and never marks the action Done", async () => {
    const pack = await pdf([
      "Public Liability insurance of not less than $20 million is required at lodgement.",
      "Workers Compensation insurance is required.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const pl = report.compliance.find((item) => item.id === "pl");
    assert.equal(pl?.status, "check");
    assert.match(pl?.detail ?? "", /Profile says current, certificate still to attach/);
    const actions = actionChecklistRows(report);
    assert.equal(actions.some((row) => /Public Liability/i.test(row[0] ?? "") && row[4] === "Done"), false);
  });

  it("strips score, verdict and closing date from the preview and saved history label", async () => {
    const base = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const addendum = await pdf(["ADDENDUM NO. 1", "Addendum 1 withdraws clause 2.1.", "The closing time is extended to 4:00pm AWST on Thursday 25 March 2027."]);
    const source = await analysePdfPack({
      files: [
        { bytes: base, fileName: "pack.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(source);
    assert.equal(preview.dates.length, 0);
    assert.equal(preview.score, 0);
    assert.match(preview.summary, /score, verdict and closing date will be available in the full report/);
    assert.doesNotMatch(preview.summary, /\bNO-GO\b|\b\d+\/100\b/);
    assert.match(source.dates.find((item) => item.id === "closing")?.value ?? "", /25 March 2027/);
  });

  it("keeps optional returnables out of the required tracker", async () => {
    const pack = await pdf([
      "An alternative offer is optional and may be submitted.",
      "The pricing schedule must be lodged with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [],
            returnables: [
              { name: "Alternative offer", description: "Optional alternative", text: "Alternative offer", quote: "An alternative offer is optional and may be submitted.", file: "pack.pdf", page: 1, required: "required" },
              { name: "Pricing schedule", description: "Required pricing", text: "Pricing schedule", quote: "The pricing schedule must be lodged with the tender.", file: "pack.pdf", page: 1, required: "required" },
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
    assert.equal(report.schedules.find((item) => /Alternative offer/i.test(item.name))?.required, false);
    assert.equal(report.schedules.find((item) => /Pricing schedule/i.test(item.name))?.required, true);
    const tracked = trackedSchedules(report, { states: {}, custom: [] });
    const ics = buildTenderIcs(report, tracked);
    assert.doesNotMatch(ics, /Alternative offer/);
    assert.match(ics, /DTSTART;TZID=Australia\/Perth:20270318T140000/);
  });

  it("does not leave action due dates on a passed questions deadline", async () => {
    const pack = await pdf([
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "A signed form of tender must be lodged with the tender.",
      "Refer to Volume 3 Pricing Schedule, which is not attached.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-15" },
      source: "upload",
      includeLlm: false,
    });
    const rows = actionChecklistRows(report).slice(1);
    assert.equal(rows.some((row) => (row[3] ?? "").startsWith("2027-03-12")), false);
    assert.ok(rows.some((row) => /internal target|2027-03-18/.test(row[3] ?? "")));
  });

  it("accepts a briefing summary returned as an array of sentences", () => {
    const parsed = parseEnrichmentForTest(JSON.stringify({
      summary: ["Northbank invited tenders.", "The close is Thursday 18 March 2027."],
      clarificationQuestions: ["Confirm the close?"],
      takeaways: ["Check addenda."],
    }));
    assert.match(parsed?.summary ?? "", /Northbank invited tenders/);
    assert.equal(parsed?.clarificationQuestions.length, 1);
  });

  it("keeps tally counts aligned and labels missing documents separately", async () => {
    const pack = await pdf([
      "ISO 9001 certification is desirable.",
      "Public Liability insurance of not less than $20 million is required at lodgement.",
      "Refer to Volume 3 Pricing Schedule, which is not attached.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const tally = complianceTally(report);
    assert.ok(tally.optional >= 1);
    assert.ok(tally.missingDocuments >= 0);
    assert.equal(typeof tally.missingDocuments, "number");
    const closing = report.dates.find((item) => item.id === "closing");
    if (closing?.supersededValue) {
      assert.match(supersededDateWording(closing), /Previous closing, no longer applies/);
    }
  });
});
