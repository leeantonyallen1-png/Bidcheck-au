import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, toPreviewReport } from "../src/lib/analyse";
import { actionChecklistRows } from "../src/lib/handoff-exports";
import { classifyReturnable } from "../src/lib/llm-merge";
import { bidDecisionBrief, complianceTally, missingDocumentList } from "../src/lib/report-facts";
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

describe("v11 paid-path accuracy", () => {
  it("keeps an optional alternative offer optional even when a later phrase says must", () => {
    assert.equal(
      classifyReturnable("An alternative offer is optional. It must be clearly identified.", "required"),
      "optional",
    );
  });

  it("does not assign principal-held contract works insurance to the tenderer", async () => {
    const pack = await pdf([
      "Contract works insurance is held by the Principal.",
      "Public Liability insurance of not less than $20 million is required at lodgement.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) {
        return {
          text: JSON.stringify({
            preAward: [{ text: "Public Liability $20 million", quote: "Public Liability insurance of not less than $20 million is required at lodgement.", file: "pack.pdf", page: 1, profileCheck: "public_liability" }],
            postAward: [],
            missingDocuments: [],
          }),
          usage: usage(),
        };
      }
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
    assert.equal(report.compliance.some((item) => /contract works/i.test(item.requirement) && item.category === "Insurance"), false);
  });

  it("does not tell the user to increase cover the profile already meets", async () => {
    const pack = await pdf([
      "Public Liability insurance of not less than $20 million is required before award.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, publicLiability: "20m", assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const actions = bidDecisionBrief(report).nextActions.join(" ");
    assert.doesNotMatch(actions, /Increase Public Liability/i);
    assert.match(actions, /Profile says current, certificate still to attach/);
  });

  it("closes a recorded attended site visit and keeps evidence as a separate task", async () => {
    const pack = await pdf([
      "Mandatory tender briefing and site inspection: 10:00 am AWST, Monday 1 March 2027. Attendance is mandatory.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-10", siteVisitAttended: true, siteVisitStatus: "yes" },
      source: "upload",
      includeLlm: false,
    });
    const actions = actionChecklistRows(report).flat().join(" ");
    assert.match(actions, /Profile says attended; retain attendance evidence|retain attendance evidence/i);
    assert.doesNotMatch(report.reasons.join(" "), /Unresolved mandatory requirements:.*site/i);
  });

  it("counts only the named missing-document list", async () => {
    const pack = await pdf([
      "Refer to Volume 3 Pricing Schedule, which is not attached.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    assert.equal(complianceTally(report).missingDocuments, missingDocumentList(report).length);
  });

  it("strips preview counts and never says zero red flags were found", async () => {
    const pack = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const source = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(source);
    assert.equal(preview.openMandatoryCheckCount, 0);
    assert.equal(preview.preAwardGapCount, 0);
    assert.equal(preview.redFlagCount, 0);
    assert.equal(preview.dates.length, 0);
    assert.doesNotMatch(preview.summary, /0 red flags found|verifies every item/i);
    assert.match(preview.previewNote ?? "", /full report/);
  });

  it("keeps an intention-to-tender registration requirement", async () => {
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
    assert.ok(report.compliance.some((item) => /intention to tender/i.test(item.requirement)));
    assert.equal(complianceTally(report).missingDocuments, missingDocumentList(report).length);
  });
});
