import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { bidDecisionBrief, complianceTally } from "../src/lib/report-facts";
import { clauseFromMatch, verifyQuote } from "../src/lib/quote-verify";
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

describe("v8 paid-path accuracy", () => {
  it("keeps appendix, footnote and table submission items in Mandatory Submission", async () => {
    const pack = await pdf([
      "Northbank Civil Pty Ltd",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Appendix B. The signed form of tender must be lodged with the tender.",
      "Footnote 2. Attach the statutory declaration with the tender.",
      "Table 3. Returnable: pricing schedule, required with the tender.",
      "A bank guarantee is due before contract execution.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [
              { text: "Signed form of tender", quote: "The signed form of tender must be lodged with the tender.", file: "pack.pdf", page: 1, stage: "submission" },
              { text: "Statutory declaration", quote: "Attach the statutory declaration with the tender.", file: "pack.pdf", page: 1, stage: "pre_award" },
              { text: "Pricing schedule", quote: "Returnable: pricing schedule, required with the tender.", file: "pack.pdf", page: 1, stage: "submission" },
            ],
            returnables: [
              { name: "Pricing schedule", description: "Complete the pricing schedule", text: "Pricing schedule", quote: "Returnable: pricing schedule, required with the tender.", file: "pack.pdf", page: 1, required: "required", stage: "submission" },
            ],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) {
        return { text: JSON.stringify({ preAward: [{ text: "Bank guarantee", quote: "A bank guarantee is due before contract execution.", file: "pack.pdf", page: 1, stage: "post_award" }], postAward: [], missingDocuments: [] }), usage: usage() };
      }
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2:00pm AWST Thursday 18 March 2027", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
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
    const mandatory = report.compliance.filter((item) => item.findingClass === "hard_blocker").map((item) => item.requirement).join(" | ");
    assert.match(mandatory, /Signed form of tender/);
    assert.match(mandatory, /Statutory declaration/);
    assert.match(mandatory, /Pricing schedule/);
    assert.equal(report.compliance.some((item) => item.findingClass === "pre_award" && /Statutory declaration/i.test(item.requirement)), false);
    assert.ok(report.compliance.some((item) => item.findingClass === "pre_award" && /Bank guarantee/i.test(item.requirement)));
    assert.equal(report.analysisLabel, "AI extraction, quotes verified");
  });

  it("keeps a long list of commercial risks CONDITIONAL with an explanatory reason", async () => {
    const pack = await pdf([
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Liquidated damages are $2,000 per day.",
      "The principal may set off any amount.",
      "Delay costs are not recoverable.",
      "Latent conditions are a contractor risk.",
      "The superintendent has broad discretion.",
    ]);
    const risks = [
      "Liquidated damages are $2,000 per day.",
      "The principal may set off any amount.",
      "Delay costs are not recoverable.",
      "Latent conditions are a contractor risk.",
      "The superintendent has broad discretion.",
    ];
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("commercialRisks")) {
        return {
          text: JSON.stringify({
            commercialRisks: risks.map((quote) => ({
              title: quote.slice(0, 40),
              text: quote,
              severity: "high",
              action: "Price a contingency and seek a cap.",
              quote,
              file: "pack.pdf",
              page: 1,
              stage: "commercial",
            })),
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2:00pm AWST Thursday 18 March 2027", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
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
    assert.equal(report.verdict, "CONDITIONAL");
    assert.match(report.reasons.join("\n"), /Commercial review is required/);
    assert.equal(report.redFlags.every((flag) => flag.severity === "high"), true);
    assert.ok(report.redFlags[0]?.title.length);
  });

  it("removes paraphrased rule duplicates and does not restore optional or superseded rows as mandatory", async () => {
    const pack = await pdf([
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Tenderers must lodge a signed form of tender with the tender.",
      "A capability statement is optional and desirable.",
      "Addendum 1 withdraws the requirement to submit a company brochure.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [{ text: "Signed tender form", quote: "Tenderers must lodge a signed form of tender with the tender.", file: "pack.pdf", page: 1, stage: "submission" }],
            returnables: [{ name: "Form of tender", description: "Signed form", text: "Form of tender", quote: "Tenderers must lodge a signed form of tender with the tender.", file: "pack.pdf", page: 1, required: "required" }],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2:00pm AWST Thursday 18 March 2027", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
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
    const mandatory = report.compliance.filter((item) => item.findingClass === "hard_blocker" && item.id.startsWith("ob-"));
    assert.equal(mandatory.filter((item) => /form of tender|tender form/i.test(item.requirement)).length, 1);
    assert.equal(report.compliance.some((item) => item.findingClass === "hard_blocker" && /capability statement|company brochure/i.test(item.requirement)), false);
  });

  it("does not let a wrong rule date dispute a verified AI closing date", async () => {
    const pack = await pdf([
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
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
            closing: { effective: "2:00pm AWST Thursday 18 March 2027", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1, mandatory: true },
            questions: { effective: "5:00pm AWST Friday 12 March 2027", superseded: [], changedBy: null, quote: "Questions close at 5:00pm AWST on Friday 12 March 2027.", file: "pack.pdf", page: 1 },
            siteVisit: null,
            validity: { effective: "90 days", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 },
            contractTerm: null,
          },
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
    assert.match(closing?.value ?? "", /18 March 2027/);
    assert.doesNotMatch(closing?.value ?? "", /Rule parser|model/);
    assert.equal(closing?.verificationWarning ?? null, null);
    assert.equal(report.dates.find((item) => item.id === "validity")?.value, "90 days");
  });

  it("keeps short evaluation-table rows and extracts clause headings", async () => {
    const pages = [
      {
        page: 1,
        fileName: "pack.pdf",
        text: "Appendix C Evaluation\nPrice 40%\nClause 4.2 Closing Time. Tenders close at 2:00pm.\nSchedule 2 Insurance\nAD-1.2 Closing Time is extended.\nSee Clause 9.1 for the form.",
      },
    ];
    assert.ok(verifyQuote(pages, { quote: "Price 40%", file: "pack.pdf", page: 1 }));
    assert.match(clauseFromMatch(pages[0].text, "Tenders close at 2:00pm.") ?? "", /4\.2|Clause 4\.2/);
    assert.match(clauseFromMatch(pages[0].text, "Price 40%") ?? "", /Appendix C/);
    assert.match(clauseFromMatch("Schedule 2 Insurance\nPublic liability is required.", "Public liability is required.") ?? "", /Schedule 2/);
    assert.match(clauseFromMatch("AD-1.2 Closing Time is extended.", "Closing Time is extended.") ?? "", /AD-1\.2/);

    const pack = await pdf(["Appendix C Evaluation", "Price 40%", "Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: { closing: { effective: "2:00pm AWST Thursday 18 March 2027", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 }, questions: null, siteVisit: null, validity: null, contractTerm: null },
          evaluation: [{ criterion: "Price", effective: "40%", superseded: null, changedBy: null, text: "Price", quote: "Price 40%", file: "pack.pdf", page: 1 }],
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
    assert.ok(report.evaluationCriteria?.some((item) => item.criterion === "Price" && /40/.test(item.weighting)));
  });

  it("reflects current insurance and a past attended briefing in the tally and next actions", async () => {
    const pack = await pdf([
      "Workers Compensation insurance is required.",
      "A mandatory site briefing will be held on 1 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, workersComp: true, wcExpiry: "2027-12-31", assessmentDate: "2027-03-10", siteVisitAttended: true, siteVisitStatus: "yes" },
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.compliance.find((item) => item.id === "wc")?.status, "check");
    assert.match(report.compliance.find((item) => item.id === "wc")?.detail ?? "", /Profile says current, certificate still to attach/);
    const tally = complianceTally(report);
    assert.ok(tally.selfReported >= 1);
    const actions = bidDecisionBrief(report).nextActions.join(" ");
    assert.doesNotMatch(actions, /Diary the mandatory site briefing/);
  });
});
