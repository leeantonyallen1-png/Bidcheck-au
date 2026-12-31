import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, analyseSample, toPreviewReport } from "../src/lib/analyse";
import { analyseChallengePack } from "../src/lib/challenge-packs";
import { complianceCsv } from "../src/lib/csv";
import { deriveTitle } from "../src/lib/derive-title";
import { formatDateTime } from "../src/lib/format-datetime";
import { buildActionRegister, registerPlainText } from "../src/lib/handoff-register";
import { buildHandoffPdf, matrixXlsx, registerEmailText, registerXlsx } from "../src/lib/handoff-exports";
import { buildTenderIcs } from "../src/lib/ics";
import { outputGuardIssues, repairOutput } from "../src/lib/output-guard";
import { extractPdfPages } from "../src/lib/pdf-extract";
import { dateCardLabel } from "../src/lib/report-facts";
import { statusConflicts } from "../src/lib/register-final";
import { setStructuredModelCaller } from "../src/lib/structured-extract";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function pdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  let page = doc.addPage([595, 842]);
  let y = 800;
  for (const line of lines) {
    if (y < 48) {
      page = doc.addPage([595, 842]);
      y = 800;
    }
    page.drawText(line.slice(0, 110), { x: 28, y, size: 9, font });
    y -= 13;
  }
  return doc.save();
}

function usage() {
  return { model: "claude-sonnet-5-6", inputTokens: 80, outputTokens: 30, estimatedCostUsd: 0.001 };
}

function assertClean(label: string, value: string) {
  assert.deepEqual(outputGuardIssues(value), [], `${label}: ${value}`);
}

async function assertReportClean(report: Awaited<ReturnType<typeof analyseSample>>) {
  assertClean("title", report.tenderTitle);
  assertClean("summary", report.summary);
  for (const reason of report.reasons) assertClean("reason", reason);
  for (const item of report.dates) assertClean(`date ${item.id}`, dateCardLabel(item));
  for (const row of buildActionRegister(report)) {
    assertClean(`action ${row.id}`, row.action);
    assertClean(`due ${row.id}`, row.due);
    assertClean(`finding ${row.id}`, row.finding);
  }
  for (const line of registerEmailText(report).split("\n")) assertClean("email", line);
  for (const line of registerPlainText(report).split("\n")) assertClean("plain", line);
  for (const line of complianceCsv(report).split(/\r?\n/)) assertClean("csv", line.replace(/"/g, ""));
  const pdfText = (await extractPdfPages(await buildHandoffPdf(report), "handoff.pdf")).map((page) => page.text).join("\n");
  for (const line of pdfText.split("\n")) assertClean("pdf", line);
  const xlsx = Buffer.from(registerXlsx(report)).toString("utf8") + Buffer.from(matrixXlsx(report)).toString("utf8");
  assert.doesNotMatch(xlsx, /\b(AWST|ACST|ACDT|AEST|AEDT)\s+\1\b/);
  assert.equal(statusConflicts(report).length, 0, statusConflicts(report).join("; "));
}

afterEach(() => setStructuredModelCaller(null));

describe("v21 output hygiene and status safety", () => {
  it("keeps fixture and sample output inside the final guard", async () => {
    const reports = [
      await analyseSample(DEFAULT_PROFILE),
      await analyseChallengePack("civil-infrastructure", DEFAULT_PROFILE),
      await analyseChallengePack("mining-services", DEFAULT_PROFILE),
      await analyseChallengePack("industrial-maintenance", DEFAULT_PROFILE),
    ];
    for (const report of reports) await assertReportClean(report);
    assert.equal(repairOutput("Complete Verify portal registration"), "Verify portal registration");
    assert.equal(repairOutput("required if if imported fill"), "required if imported fill");
  });

  it("formats every date card once and keeps cutoff times and zones", async () => {
    const pack = await pdf([
      "Issue date: 10:00 am AEDT on Monday 1 February 2027.",
      "Portal verification must be completed by 5:00 pm AEDT on Friday 12 March 2027.",
      "Tenders close at 2:00 pm AEDT on Thursday 18 March 2027.",
      "Tender validity: 16 June 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return { text: JSON.stringify({ mandatorySubmission: [{ text: "Portal verification", quote: "Portal verification must be completed by 5:00 pm AEDT on Friday 12 March 2027.", file: "pack.pdf", page: 1 }], returnables: [] }), usage: usage() };
      }
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Harbour Civil Pty Ltd",
          dates: {
            closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AEDT", superseded: [], changedBy: null, quote: "Tenders close at 2:00 pm AEDT on Thursday 18 March 2027.", file: "pack.pdf", page: 1 },
            questions: null,
            siteVisit: null,
            validity: { effective: "2027-06-16", time: "", timezone: "AEDT", superseded: [], changedBy: null, quote: "Tender validity: 16 June 2027.", file: "pack.pdf", page: 1 },
            contractTerm: null,
          },
          otherDates: [{ type: "issue", label: "Issue date", effective: "2027-02-01", time: "10:00 am", timezone: "AEDT", quote: "Issue date: 10:00 am AEDT on Monday 1 February 2027.", file: "pack.pdf", page: 1 }],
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
    for (const item of report.dates) {
      const card = dateCardLabel(item);
      assert.equal(card, formatDateTime(item, item.timezone));
      assert.doesNotMatch(card, /\b(AEDT|AEST)\s+\1\b/);
      if (!item.time && !/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.test(item.value)) assert.doesNotMatch(card, /\bAEDT\b/);
    }
    const issue = report.dates.find((item) => /issue/i.test(item.label) || item.id === "issue");
    if (issue) assert.match(dateCardLabel(issue), /10:00 am · AEDT|AEDT/);
    const portal = buildActionRegister(report).find((row) => /portal/i.test(row.requirement));
    if (portal) {
      assert.match(portal.due, /5:00 pm|17:00/);
      assert.match(portal.due, /AEDT/);
      assert.doesNotMatch(portal.due, /^2027-03-18\b/);
    }
    assert.match(buildTenderIcs(report, []), /AEDT/);
    assert.doesNotMatch(registerEmailText(report), /\bAEDT\s+AEDT\b/);
    await assertReportClean(report);
  });

  it("derives one title for preview and the full report", async () => {
    const long = "Southern Freight Terminal Upgrade and Associated Civil Works Including Drainage";
    assert.equal(deriveTitle(`${long} Head Contract All Agencies, Sites, Prequalification References, Contacts and Dates are fictitious.`).includes("All Agencies"), false);
    const clipped = deriveTitle(long);
    assert.ok(clipped.length <= 71);
    assert.match(clipped, /…$/);
    assert.doesNotMatch(clipped, /Freight Te$/);
    assert.match(clipped, /\S+…$/);
    const pack = await pdf([
      `Request for Tender: ${long}`,
      "Head Contract All Agencies, Sites, Prequalification References, Contacts and Dates are fictitious. For testing only.",
      "Principal: Hobart Civil Pty Ltd",
      "Tenders close at 2:00pm AEST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({ files: [{ bytes: pack, fileName: "pack.pdf" }], profile: DEFAULT_PROFILE, source: "upload", includeLlm: false });
    const preview = toPreviewReport(report);
    assert.equal(preview.tenderTitle, report.tenderTitle);
    assert.doesNotMatch(report.tenderTitle, /All Agencies|fictitious|for testing/i);
    assert.doesNotMatch(report.tenderTitle, /Freight Te$/);
  });

  it("keeps a mandatory pricing schedule required across register, tracker, matrix and checklist", async () => {
    const pack = await pdf([
      "Schedule 2 Pricing Schedule must be submitted with the tender. The tenderer may offer an alternative methodology.",
      "An alternative offer is optional and may be submitted.",
      "Imported fill schedule is required if imported fill is used.",
      "Mandatory site inspection attendance is required.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [
              { text: "Pricing Schedule", quote: "Schedule 2 Pricing Schedule must be submitted with the tender.", file: "pack.pdf", page: 1 },
              { text: "Site inspection attendance", quote: "Mandatory site inspection attendance is required.", file: "pack.pdf", page: 1 },
            ],
            returnables: [
              { name: "Schedule 2 Pricing Schedule", text: "Schedule 2 Pricing Schedule", quote: "Schedule 2 Pricing Schedule must be submitted with the tender. The tenderer may offer an alternative methodology.", file: "pack.pdf", page: 1, requiredStatus: "optional" },
              { name: "Bill of quantities", text: "Bill of quantities", quote: "Schedule 2 Pricing Schedule must be submitted with the tender.", file: "pack.pdf", page: 1, requiredStatus: "required" },
              { name: "Imported fill schedule", text: "Imported fill schedule", quote: "Imported fill schedule is required if imported fill is used.", file: "pack.pdf", page: 1, requiredStatus: "required" },
              { name: "Schedule 2 - Site Attendance", text: "Schedule 2 - Site Attendance", quote: "Mandatory site inspection attendance is required.", file: "pack.pdf", page: 1, requiredStatus: "required" },
              { name: "Alternative offer", text: "Alternative offer", quote: "An alternative offer is optional and may be submitted.", file: "pack.pdf", page: 1, requiredStatus: "optional" },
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
    const pricing = report.schedules.find((item) => /pricing schedule|bill of quantities/i.test(item.name));
    assert.equal(pricing?.requiredStatus, "required");
    const rows = buildActionRegister(report);
    const pricingRows = rows.filter((row) => /pricing schedule|bill of quantities/i.test(row.requirement));
    assert.equal(pricingRows.length, 1);
    assert.notEqual(pricingRows[0]?.status, "optional");
    assert.doesNotMatch(pricingRows[0]?.action ?? "", /include only if you choose/i);
    assert.equal(rows.filter((row) => /site attendance|site inspection/i.test(row.requirement)).length, 1);
    const fill = rows.find((row) => /imported fill/i.test(row.requirement));
    if (fill) {
      assert.equal(fill.status, "conditional");
      assert.match(fill.evidenceQuote, /imported fill/i);
      assert.doesNotMatch(fill.evidenceQuote, /site inspection/i);
      assert.doesNotMatch(`${fill.finding} ${fill.action}`, /if if/i);
    }
    const checklist = report.compliance.find((item) => /pricing/i.test(item.requirement));
    if (checklist) assert.equal(checklist.findingClass === "hard_blocker" || checklist.status !== "pass", true);
    assert.equal(statusConflicts(report).length, 0);
    await assertReportClean(report);
  });

  it("cites the addendum that changed closing and does not borrow unrelated quotes", async () => {
    const base = await pdf([
      "Clause 1.2 Tender validity is 90 days after the closing date.",
      "Clause 2.1 A signed Form of Tender must be submitted with the tender.",
      "Clause 4.4 Portal registration must be completed before lodgement.",
      "Clause 8.1 Retention is 5 percent of the contract sum.",
      "Clause 12.3 Disputes are referred to expert determination.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const addendum = await pdf([
      "Addendum 2. Clause 1.1 The closing time is extended to 2:00pm AWST on Thursday 25 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: base, fileName: "rft.pdf" }, { bytes: addendum, fileName: "addendum-2.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const closing = report.dates.find((item) => item.id === "closing");
    assert.match(closing?.citation?.excerpt ?? "", /25 March 2027|extended/i);
    assert.doesNotMatch(closing?.citation?.excerpt ?? "", /validity|Form of Tender/i);
    assert.match(report.reasons.join(" "), /25 March 2027|controlling closing/i);
    for (const row of buildActionRegister(report)) {
      if (row.evidenceQuote === "Source not located - check") continue;
      if (/retention/i.test(row.requirement)) assert.doesNotMatch(row.evidenceQuote, /Disputes are referred/i);
      if (/form of tender/i.test(row.requirement)) assert.doesNotMatch(row.evidenceQuote, /Portal registration/i);
    }
  });
});
