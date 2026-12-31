import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, toPreviewReport } from "../src/lib/analyse";
import { actionChecklistRows } from "../src/lib/handoff-exports";
import { buildTenderIcs } from "../src/lib/ics";
import { isoDateFromValue, parseClock } from "../src/lib/normalised-date";
import { clauseFromMatch } from "../src/lib/quote-verify";
import { bidDecisionBrief } from "../src/lib/report-facts";
import { setStructuredModelCaller } from "../src/lib/structured-extract";
import { DEFAULT_PROFILE } from "../src/lib/types";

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

describe("v9 paid-path accuracy", () => {
  it("does not mark a document task passed just because a profile insurance fact exists", async () => {
    const pack = await pdf([
      "Attach a public liability certificate of currency with the tender.",
      "Complete the respondent experience form and lodge it with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [
              { text: "Attach public liability certificate", quote: "Attach a public liability certificate of currency with the tender.", file: "pack.pdf", page: 1, profileCheck: "document" },
              { text: "Complete respondent experience form", quote: "Complete the respondent experience form and lodge it with the tender.", file: "pack.pdf", page: 1, profileCheck: "document" },
            ],
            returnables: [],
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
      profile: { ...DEFAULT_PROFILE, publicLiability: "20m", assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    const certificate = report.compliance.find((item) => /public liability certificate/i.test(item.requirement));
    const experience = report.compliance.find((item) => /experience form/i.test(item.requirement));
    assert.notEqual(certificate?.status, "pass");
    assert.notEqual(experience?.status, "pass");
    const actions = actionChecklistRows(report);
    const certificateRow = actions.find((row) => /public liability certificate/i.test(row[0] ?? ""));
    assert.notEqual(certificateRow?.[4], "Done");
  });

  it("keeps the unpaid preview preliminary and never shows a contradicted verdict", async () => {
    const pack = await pdf([
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "ADDENDUM 1. The closing time is extended to 4:00pm AWST on Thursday 25 March 2027.",
    ]);
    const previewSource = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-20" },
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(previewSource);
    assert.equal(preview.preview, true);
    assert.match(preview.summary, /Preliminary signal only/);
    assert.doesNotMatch(preview.summary, /\bNO-GO\b/);
    assert.equal(preview.hardBlockerOverride, false);
    assert.match(preview.previewNote ?? "", /paid analysis verifies every item/);
    assert.equal(preview.highRedFlagCount, 0);
    assert.equal(preview.returnableScheduleCount, 0);

    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2027-03-25", time: "4:00 pm", timezone: "AWST", superseded: ["18 March 2027"], changedBy: "Addendum 1", quote: "The closing time is extended to 4:00pm AWST on Thursday 25 March 2027.", file: "pack.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
          evaluation: [],
        }),
        usage: usage(),
      };
    });
    const paid = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-20" },
      source: "upload",
      includeLlm: true,
    });
    assert.notEqual(paid.verdict, "NO-GO");
    assert.notEqual(preview.summary.includes("NO-GO"), true);
    if (preview.verdict !== paid.verdict) {
      assert.match(paid.paidAnalysisNote ?? paid.reasons.join("\n"), /preliminary parser signal|verifies every item/i);
    }
  });

  it("keeps times on dates, ISO due dates and timed calendar events", async () => {
    assert.deepEqual(parseClock("14:00"), { hours: 14, minutes: 0 });
    assert.equal(isoDateFromValue("2027-03-18"), "2027-03-18");
    assert.equal(isoDateFromValue("Thursday 18 March 2027"), "2027-03-18");
    const pack = await pdf(["Tenders close at 14:00 AWST on Thursday 18 March 2027."]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [{ text: "Signed form of tender", quote: "Tenders close at 14:00 AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 }],
            returnables: [],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2027-03-18", time: "", timezone: "AWST", superseded: [], changedBy: null, quote: "Tenders close at 14:00 AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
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
    const closing = report.dates.find((item) => item.id === "closing");
    assert.match(closing?.value ?? "", /2:00 pm|14:00/);
    assert.match(closing?.value ?? "", /Thursday/);
    const ics = buildTenderIcs(report, []);
    assert.match(ics, /DTSTART;TZID=Australia\/Perth:20270318T140000/);
    const due = actionChecklistRows(report).slice(1).map((row) => row[3]).find((value) => /^\d{4}-\d{2}-\d{2}$/.test(value ?? ""));
    assert.equal(due, "2027-03-18");
  });

  it("extracts lettered clauses and keeps missing-document names short", async () => {
    assert.match(clauseFromMatch("C4.2 Closing Time\nTenders close at 2:00pm.", "Tenders close at 2:00pm.") ?? "", /C4\.2/);
    assert.match(clauseFromMatch("Schedule 2\n2.1 Insurance\nPublic liability is required.", "Public liability is required.") ?? "", /2\.1|Schedule 2/);
    const pack = await pdf([
      "Refer to Volume 3 Pricing Schedule, which is not attached.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      if (prompt.includes("preAward")) {
        return {
          text: JSON.stringify({
            preAward: [],
            postAward: [],
            missingDocuments: [{ name: "Volume 3 Pricing Schedule", explanation: "Needed to price the works.", text: "Volume 3 Pricing Schedule", quote: "Refer to Volume 3 Pricing Schedule, which is not attached.", file: "pack.pdf", page: 1 }],
          }),
          usage: usage(),
        };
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
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    const missing = report.compliance.find((item) => item.findingClass === "missing_information");
    assert.equal(missing?.requirement, "Volume 3 Pricing Schedule");
    assert.match(missing?.detail ?? "", /Needed to price the works/);
    assert.doesNotMatch(missing?.detail ?? "", /Volume 3 Pricing Schedule was referenced but not supplied/);
    assert.match(report.reasons.join("\n"), /missing from the uploaded pack/);
    assert.equal(report.reasons.some((reason) => /^(?:NO-GO|CONDITIONAL|GO):/.test(reason)), false);
  });

  it("does not start next actions with an optional desirable item", async () => {
    const pack = await pdf([
      "ISO 9001 certification is desirable.",
      "Public Liability insurance of not less than $20 million is required at lodgement.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, iso9001: false, publicLiability: "none", workersComp: false, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const actions = bidDecisionBrief(report).nextActions.join(" ");
    assert.doesNotMatch(actions, /starting with ISO 9001/i);
  });
});
