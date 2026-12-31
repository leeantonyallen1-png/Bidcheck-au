import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, toPreviewReport } from "../src/lib/analyse";
import { actionChecklistRows, buildHandoffPdf } from "../src/lib/handoff-exports";
import { buildTenderIcs } from "../src/lib/ics";
import { classifyReturnable } from "../src/lib/llm-merge";
import { bidDecisionBrief, complianceTally, missingDocumentList } from "../src/lib/report-facts";
import { trackedSchedules } from "../src/lib/schedule-tracker";
import { setStructuredModelCaller } from "../src/lib/structured-extract";
import { extractPdfPages } from "../src/lib/pdf-extract";
import { clauseFromMatch, verifyQuote } from "../src/lib/quote-verify";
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

function datesCaller() {
  return {
    text: JSON.stringify({
      principal: "Northbank Civil Pty Ltd",
      dates: {
        closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AWST", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 },
        questions: { effective: "2027-03-12", time: "5:00 pm", timezone: "AWST", superseded: [], changedBy: null, quote: "Questions close at 5:00pm AWST on Friday 12 March 2027.", file: "pack.pdf", page: 1 },
        siteVisit: null,
        validity: null,
        contractTerm: null,
      },
      evaluation: [],
    }),
    usage: usage(),
  };
}

afterEach(() => setStructuredModelCaller(null));

describe("v12 residual polish", () => {
  it("does not assign principal-maintained insurance from any extracted section", async () => {
    const pack = await pdf([
      "The Principal maintains contract works insurance for the Works.",
      "Public Liability insurance of not less than $20 million is required at lodgement.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [{ text: "Contract works insurance", quote: "The Principal maintains contract works insurance for the Works.", file: "pack.pdf", page: 1, stage: "submission" }],
            returnables: [],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) {
        return {
          text: JSON.stringify({
            preAward: [{ text: "Public Liability $20 million", quote: "Public Liability insurance of not less than $20 million is required at lodgement.", file: "pack.pdf", page: 1, profileCheck: "public_liability" }],
            postAward: [{ text: "Contract works cover", quote: "The Principal maintains contract works insurance for the Works.", file: "pack.pdf", page: 1 }],
            missingDocuments: [],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return datesCaller();
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    assert.equal(report.compliance.some((item) => /contract works/i.test(item.requirement) && !item.carriedBy && item.findingClass !== "desirable"), false);
    assert.doesNotMatch(bidDecisionBrief(report).nextActions.join(" "), /Increase Contract Works/i);
    const motor = report.compliance.find((item) => /motor/i.test(item.requirement));
    if (motor) assert.notEqual(motor.coverageComparison, "insufficient");
  });

  it("keeps a mandatory pricing document required when a subsection is optional", () => {
    assert.equal(
      classifyReturnable("Schedule B Pricing Schedule must be submitted with the tender. Optional line items may be included.", "conditional", "Schedule B Pricing Schedule"),
      "required",
    );
    assert.equal(classifyReturnable("An alternative offer is optional and may be submitted.", "required", "Alternative offer"), "optional");
    assert.equal(classifyReturnable("Schedule K Departures is required if applicable.", "required", "Schedule K Departures"), "conditional");
  });

  it("keeps a mandatory returnable required in the tracker and calendar", async () => {
    const pack = await pdf([
      "Schedule B Pricing Schedule must be submitted with the tender.",
      "Optional line items may be included.",
      "An alternative offer is optional and may be submitted.",
      "Schedule K Departures is required if applicable.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [{ text: "Schedule B Pricing Schedule", quote: "Schedule B Pricing Schedule must be submitted with the tender.", file: "pack.pdf", page: 1 }],
            returnables: [
              { name: "Schedule B Pricing Schedule", description: "Pricing with optional line items", text: "Schedule B Pricing Schedule", quote: "Schedule B Pricing Schedule must be submitted with the tender.", file: "pack.pdf", page: 1, required: "conditional" },
              { name: "Alternative offer", description: "Optional alternative", text: "Alternative offer", quote: "An alternative offer is optional and may be submitted.", file: "pack.pdf", page: 1, required: "optional" },
              { name: "Schedule K Departures", description: "Conditional departures", text: "Schedule K Departures", quote: "Schedule K Departures is required if applicable.", file: "pack.pdf", page: 1, required: "conditional" },
            ],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return datesCaller();
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    const pricing = report.schedules.find((item) => /Pricing Schedule/i.test(item.name));
    assert.equal(pricing?.required, true);
    assert.equal(pricing?.requiredStatus, "required");
    const tracked = trackedSchedules(report, { states: {}, custom: [] });
    const ics = buildTenderIcs(report, tracked);
    assert.match(ics, /Pricing Schedule/);
    assert.match(ics, /Schedule K Departures/);
    assert.doesNotMatch(ics, /Alternative offer/);
    assert.ok((report.calendarOmittedReturnables ?? []).some((name) => /Alternative offer/i.test(name)));
  });

  it("closes only the attendance item and leaves attendance evidence open", async () => {
    const pack = await pdf([
      "Mandatory site briefing: 10:00 am AWST, Monday 1 March 2027.",
      "Attendance is mandatory.",
      "The tenderer must include attendance evidence with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [
              { text: "Attend the mandatory site briefing", quote: "Mandatory site briefing: 10:00 am AWST, Monday 1 March 2027.", file: "pack.pdf", page: 1 },
              { text: "Include attendance evidence", quote: "The tenderer must include attendance evidence with the tender.", file: "pack.pdf", page: 1 },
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
          dates: {
            closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AWST", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 },
            questions: null,
            siteVisit: { effective: "2027-03-01", time: "10:00 am", timezone: "AWST", mandatory: true, quote: "Mandatory site briefing: 10:00 am AWST, Monday 1 March 2027.", file: "pack.pdf", page: 1 },
            validity: null,
            contractTerm: null,
          },
          evaluation: [],
        }),
        usage: usage(),
      };
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-10", siteVisitAttended: true, siteVisitStatus: "yes" },
      source: "upload",
      includeLlm: true,
    });
    const attendance = report.compliance.find((item) => item.kind === "site_attendance");
    const evidence = report.compliance.find((item) => item.kind === "attendance_evidence");
    assert.equal(attendance?.attendanceReported, true);
    assert.ok(evidence);
    const rows = actionChecklistRows(report);
    assert.ok(rows.some((row) => /Reported complete pending confirmation/i.test(row[4] ?? "")));
    assert.ok(rows.some((row) => /attendance evidence/i.test(row[0] ?? "") && row[4] === "Open"));
  });

  it("rewrites expired clarification advice while keeping the passed deadline as a fact", async () => {
    const pack = await pdf([
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "Raise insurance queries before the questions deadline.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Refer to Volume 3 Pricing Schedule, which is not attached.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) {
        return {
          text: JSON.stringify({
            commercialRisks: [{ title: "Insurance query", text: "Raise insurance queries before the questions deadline.", severity: "medium", action: "Ask the buyer before the questions deadline.", quote: "Raise insurance queries before the questions deadline.", file: "pack.pdf", page: 1 }],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) {
        return {
          text: JSON.stringify({
            preAward: [],
            postAward: [],
            missingDocuments: [{ name: "Volume 3 Pricing Schedule", explanation: "Raise this before the questions deadline.", text: "Volume 3 Pricing Schedule", quote: "Refer to Volume 3 Pricing Schedule, which is not attached.", file: "pack.pdf", page: 1 }],
          }),
          usage: usage(),
        };
      }
      return datesCaller();
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-15" },
      source: "upload",
      includeLlm: true,
    });
    const blob = [
      report.missingDocuments?.detail ?? "",
      ...(report.missingDocuments?.items ?? []).map((item) => item.explanation ?? item.text),
      ...report.compliance.map((item) => item.detail),
      ...report.redFlags.map((flag) => flag.detail),
      actionChecklistRows(report).flat().join(" "),
    ].join(" ");
    assert.match(blob, /price an allowance|stated departure|contact the buyer/i);
    const rows = actionChecklistRows(report).slice(1);
    assert.equal(rows.some((row) => (row[3] ?? "").startsWith("2027-03-12")), false);
  });

  it("cites the body clause when a contents list shares the page", () => {
    const text = [
      "Contents",
      "Appendix A Insurance .......... 12",
      "1.2 Invitation",
      "Clause 4.2 Closing Time. Tenders close at 2:00pm.",
      "Form of Tender",
      "The tenderer must sign this form.",
    ].join("\n");
    assert.match(clauseFromMatch(text, "Tenders close at 2:00pm.") ?? "", /4\.2/);
    assert.doesNotMatch(clauseFromMatch(text, "Tenders close at 2:00pm.") ?? "", /Appendix A/);
    assert.match(clauseFromMatch(text, "The tenderer must sign this form.") ?? "", /Form of Tender|1\.2|Clause/);
    const pages = [{ page: 1, fileName: "pack.pdf", text }];
    assert.equal(verifyQuote(pages, { quote: "Tenders close at 2:00pm.", file: "pack.pdf", page: 1 })?.clause?.includes("Appendix A"), false);
  });

  it("shows unconfirmed registration as its own finding class", async () => {
    const pack = await pdf([
      "Tenderers must register an intention to tender to receive addenda.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [{ text: "Register an intention to tender", quote: "Tenderers must register an intention to tender to receive addenda.", file: "pack.pdf", page: 1 }],
            returnables: [],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return datesCaller();
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    const unconfirmed = report.compliance.find((item) => item.id === "unconfirmed-registration");
    assert.equal(unconfirmed?.findingClass, "unconfirmed_information");
    assert.equal(complianceTally(report).optional, report.compliance.filter((item) => item.findingClass === "desirable" && !item.carriedBy).length);
    assert.equal(complianceTally(report).missingDocuments, missingDocumentList(report).length);
    assert.ok(report.compliance.some((item) => /intention to tender/i.test(item.requirement)));
  });

  it("keeps preview titles intact and asks the user to confirm citations", async () => {
    const pack = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const source = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(source);
    assert.equal(preview.tenderTitle, source.tenderTitle);
    assert.doesNotMatch(JSON.stringify(preview), /verifies every item/);
    assert.doesNotMatch(bidDecisionBrief(preview).shouldBid.join(" "), /verifies every item/);
    assert.match(bidDecisionBrief(preview).shouldBid.join(" "), /Confirm citations/);
  });

  it("puts top actions at the start of the handoff PDF and uses an internal target before close", async () => {
    const pack = await pdf([
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "A signed form of tender must be lodged with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-15" },
      source: "upload",
      includeLlm: false,
    });
    const pdfBytes = await buildHandoffPdf(report);
    const pages = await extractPdfPages(pdfBytes, "handoff.pdf");
    assert.match(pages.map((page) => page.text).join("\n"), /Top actions/);
    const rows = actionChecklistRows(report).slice(1);
    assert.ok(rows.some((row) => /internal target before close|2027-03-17/.test(row[3] ?? "")));
  });
});
