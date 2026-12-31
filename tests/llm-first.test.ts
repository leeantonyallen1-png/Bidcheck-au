import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { buildTenderIcs } from "../src/lib/ics";
import { setStructuredModelCaller } from "../src/lib/structured-extract";
import { verifyQuote } from "../src/lib/quote-verify";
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

function modelJson(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    principal: "Northbank Civil Pty Ltd",
    mandatorySubmission: [
      {
        text: "Signed form of tender",
        quote: "A signed form of tender must be lodged with the tender.",
        file: "base.pdf",
        page: 1,
      },
    ],
    preAward: [],
    postAward: [
      {
        text: "Bank guarantee after award",
        quote: "A bank guarantee is due within 14 days of award.",
        file: "base.pdf",
        page: 1,
      },
    ],
    missingDocuments: [],
    dates: {
      closing: {
        effective: "4:00pm AWST Thursday 25 March 2027",
        superseded: ["2:00pm AWST Thursday 18 March 2027"],
        changedBy: "Addendum 1",
        quote: "The closing time is extended to 4:00pm AWST on Thursday 25 March 2027.",
        file: "Addendum-1.pdf",
        page: 1,
      },
      questions: {
        effective: "5:00pm AWST Friday 12 March 2027",
        superseded: [],
        changedBy: null,
        quote: "Questions close at 5:00pm AWST on Friday 12 March 2027.",
        file: "base.pdf",
        page: 1,
      },
      siteVisit: null,
      validity: null,
      contractTerm: {
        effective: "24 months",
        superseded: [],
        changedBy: null,
        quote: "Contract term: 24 months from commencement.",
        file: "base.pdf",
        page: 1,
      },
    },
    evaluation: [],
    commercialRisks: [],
    returnables: [
      {
        text: "Form of tender",
        quote: "A signed form of tender must be lodged with the tender.",
        file: "base.pdf",
        page: 1,
      },
    ],
    ...overrides,
  });
}

afterEach(() => setStructuredModelCaller(null));

describe("LLM-first paid extraction", () => {
  it("uses the addendum closing and does not treat the questions deadline as closing", async () => {
    const base = await pdf([
      "Northbank Civil Pty Ltd",
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "A signed form of tender must be lodged with the tender.",
      "A bank guarantee is due within 14 days of award.",
      "Contract term: 24 months from commencement.",
    ]);
    const addendum = await pdf(["ADDENDUM NO. 1", "The closing time is extended to 4:00pm AWST on Thursday 25 March 2027."]);
    setStructuredModelCaller(async () => ({
      text: modelJson(),
      usage: { model: "claude-sonnet-5-6", inputTokens: 1200, outputTokens: 400, estimatedCostUsd: 0.0096 },
    }));
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "base.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-20" },
      source: "upload",
      includeLlm: true,
    });
    const closing = report.dates.find((item) => item.id === "closing");
    assert.match(closing?.value ?? "", /25 March 2027/);
    assert.doesNotMatch(closing?.value ?? "", /12 March 2027/);
    assert.match(report.dates.find((item) => item.id === "questions")?.value ?? "", /12 March 2027/);
    assert.notEqual(report.verdict, "NO-GO");
    assert.equal(report.compliance.some((item) => item.findingClass === "hard_blocker" && /bank guarantee/i.test(item.requirement)), false);
    assert.ok(report.compliance.some((item) => /Signed form of tender/i.test(`${item.requirement} ${item.detail}`)));
    assert.equal(report.compliance.some((item) => /rule-detected, check/i.test(item.detail)), false);
  });

  it("drops a finding whose quote is not on the cited page", async () => {
    const pages = [{ page: 1, fileName: "base.pdf", text: "Tenders close at 2:00pm AWST on Thursday 18 March 2027." }];
    assert.equal(
      verifyQuote(pages, { quote: "This sentence is not on the page at all.", file: "base.pdf", page: 1 }),
      null,
    );
    const pack = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    setStructuredModelCaller(async () => ({
      text: modelJson({
        mandatorySubmission: [
          {
            text: "Invented insurance warranty",
            quote: "The tenderer must provide a fictional warranty that is absent.",
            file: "base.pdf",
            page: 1,
          },
        ],
        dates: {
          closing: {
            effective: "2:00pm AWST Thursday 18 March 2027",
            superseded: [],
            changedBy: null,
            quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
            file: "base.pdf",
            page: 1,
          },
          questions: null,
          siteVisit: null,
          validity: null,
          contractTerm: null,
        },
        returnables: [],
        postAward: [],
      }),
      usage: { model: "claude-sonnet-5-6", inputTokens: 800, outputTokens: 200, estimatedCostUsd: 0.0054 },
    }));
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "base.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: true,
    });
    assert.equal(report.compliance.some((item) => /Invented insurance warranty/i.test(item.requirement)), false);
  });

  it("falls back to the rule parser and labels reduced accuracy mode", async () => {
    const pack = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    setStructuredModelCaller(async () => {
      throw new Error("timeout");
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "base.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: true,
    });
    assert.match(report.summary, /Reduced accuracy mode/);
    assert.match(report.dates.find((item) => item.id === "closing")?.value ?? "", /18 March 2027/);
  });

  it("uses Australia/Brisbane for a Queensland tender calendar", async () => {
    const pack = await pdf([
      "This tender is for works in Queensland.",
      "Tenders close at 2:00pm AEST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "qld.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.match(buildTenderIcs(report, []), /Australia\/Brisbane/);
  });
});
