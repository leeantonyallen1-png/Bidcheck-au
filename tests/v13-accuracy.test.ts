import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { buildTenderIcs } from "../src/lib/ics";
import { dateCardLabel } from "../src/lib/report-facts";
import { shortTitle } from "../src/lib/requirement-extract";
import { AnalysisUnavailableError, classifyProviderFailure } from "../src/lib/provider-error";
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

async function pdfPack(pages: string[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage([595, 842]);
    lines.forEach((line, index) => {
      if (line) page.drawText(line.slice(0, 95), { x: 36, y: 800 - index * 14, size: 10, font });
    });
  }
  return doc.save();
}

function usage() {
  return { model: "claude-sonnet-5-6", inputTokens: 100, outputTokens: 40, estimatedCostUsd: 0.001 };
}

afterEach(() => setStructuredModelCaller(null));

describe("v13 validation fixes", () => {
  it("classifies a low credit balance as a non-retryable provider error", () => {
    const failure = classifyProviderFailure(400, '{"type":"error","error":{"type":"invalid_request_error","message":"credit balance is too low"}}');
    assert.equal(failure.code, "PROVIDER_CREDIT");
    assert.equal(failure.retryable, false);
    assert.equal(failure.contentIssue, false);
  });

  it("does not deliver a degraded paid report when every AI section fails on billing", async () => {
    const pack = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    setStructuredModelCaller(async () => {
      throw new Error("400 invalid_request_error credit balance is too low");
    });
    await assert.rejects(
      () => analysePdfPack({
        files: [{ bytes: pack, fileName: "pack.pdf" }],
        profile: DEFAULT_PROFILE,
        source: "upload",
        includeLlm: true,
      }),
      (error: unknown) => error instanceof AnalysisUnavailableError && error.code === "PROVIDER_CREDIT",
    );
  });

  it("keeps per-section fallback when only one section fails", async () => {
    const pack = await pdf([
      "A signed form of tender must be lodged with the tender.",
      "Liquidated damages are $5,000 per day with no cap.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("commercialRisks")) throw new Error("timeout");
      if (prompt.includes("mandatorySubmission")) {
        return { text: JSON.stringify({ mandatorySubmission: [{ text: "Signed form of tender", quote: "A signed form of tender must be lodged with the tender.", file: "pack.pdf", page: 1 }], returnables: [] }), usage: usage() };
      }
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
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
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: true,
    });
    assert.match(report.summary, /Reduced accuracy mode for: commercial/);
  });

  it("exports an NT tender calendar in Australia/Darwin", async () => {
    const pack = await pdf([
      "This tender is for works in the Northern Territory.",
      "Tenders close at 2:00pm ACST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "nt.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.jurisdiction, "NT");
    const ics = buildTenderIcs(report, []);
    assert.match(ics, /Australia\/Darwin/);
    assert.doesNotMatch(ics, /Australia\/Adelaide/);
  });

  it("uses the latest addendum evaluation weighting in bid-strategy advice", async () => {
    const base = await pdfPack([
      ["Price weighting 40%", "Experience weighting 60%", "Tenders close at 2:00pm AWST on Thursday 18 March 2027."],
    ]);
    const addendum = await pdf([
      "ADDENDUM NO. 1",
      "Price weighting is amended to 50%",
      "Experience weighting is amended to 50%",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AWST", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "base.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
          evaluation: [
            { criterion: "Price", effective: "40%", superseded: null, changedBy: null, text: "Price", quote: "Price weighting 40%", file: "base.pdf", page: 1 },
            { criterion: "Experience", effective: "60%", superseded: null, changedBy: null, text: "Experience", quote: "Experience weighting 60%", file: "base.pdf", page: 1 },
          ],
        }),
        usage: usage(),
      };
    });
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "base.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: true,
    });
    assert.equal(report.evaluationCriteria?.find((item) => /price/i.test(item.criterion))?.weighting, "50%");
    report.briefing = {
      summary: "Price is weighted at 40%.",
      clarificationQuestions: [],
      takeaways: ["Treat Price 40% as the main commercial driver."],
    };
    const { rewriteBriefingFromEvaluation } = await import("../src/lib/reconcile");
    const rewritten = rewriteBriefingFromEvaluation(report);
    assert.match(rewritten.takeaways.join(" "), /50%/);
    assert.doesNotMatch(rewritten.takeaways.join(" "), /40%/);
  });

  it("shows time and timezone on date cards when the source gives a time", async () => {
    const pack = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const closing = report.dates.find((item) => item.id === "closing");
    assert.ok(closing);
    const label = dateCardLabel(closing!);
    assert.match(label, /2:00\s*pm/i);
    assert.match(label, /AWST/);
  });

  it("keeps a short title and the full requirement text", () => {
    const full = "The tenderer must submit a signed statutory declaration covering conflicts of interest and canvassing with the tender.";
    const title = shortTitle(full);
    assert.ok(title.length < full.length);
    assert.equal(full.startsWith(title) || full.includes(title), true);
    assert.doesNotMatch(title, /\s\S{1,2}$/);
    assert.equal(title.includes(" "), true);
  });
});
