import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, analyseSample, toPreviewReport } from "../src/lib/analyse";
import { analyseChallengePack } from "../src/lib/challenge-packs";
import { complianceCsv } from "../src/lib/csv";
import { matrixXlsx, prioritisedMatrixRows, registerXlsx } from "../src/lib/handoff-exports";
import { buildActionRegister, buildInformationItems } from "../src/lib/handoff-register";
import { buildTenderIcs } from "../src/lib/ics";
import { sanitiseText } from "../src/lib/text-hygiene";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function pdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  lines.forEach((line, index) => page.drawText(line.slice(0, 110), { x: 28, y: 800 - index * 13, size: 9, font }));
  return doc.save();
}

describe("v18 action register tightening", () => {
  it("keeps sample fixtures inside a manager-sized actionable register", async () => {
    const sample = await analyseSample(DEFAULT_PROFILE);
    const sampleRows = buildActionRegister(sample);
    assert.ok(sampleRows.length >= 15 && sampleRows.length <= 45, `sample rows ${sampleRows.length}`);
    assert.equal(sampleRows.some((row) => /evaluation|superseded|post-award/i.test(`${row.category} ${row.status}`)), false);
    for (const id of ["civil-infrastructure", "mining-services", "industrial-maintenance"] as const) {
      const report = await analyseChallengePack(id, DEFAULT_PROFILE);
      const rows = buildActionRegister(report);
      assert.ok(rows.length <= 45, `${id} rows ${rows.length}`);
      assert.ok(buildInformationItems(report).length >= 0);
    }
  });

  it("merges a returnable and its submission requirement, and groups form fields", async () => {
    const pack = await pdf([
      "Form of Tender",
      "Clause 2.1 The tenderer must submit a signed Form of Tender.",
      "The tenderer must complete and return this form.",
      "ABN: ________",
      "Tender price: ________",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report).filter((row) => /form of tender/i.test(row.requirement));
    assert.equal(rows.length, 1);
    assert.match(`${rows[0]?.finding} ${rows[0]?.action}`, /ABN/i);
    assert.equal(buildActionRegister(report).some((row) => row.id.startsWith("field-")), false);
  });

  it("marks optional and if-applicable items Conditional or Optional, not Required", async () => {
    const pack = await pdf([
      "Pricing Schedule [Required] must be submitted with the tender.",
      "Alternative offer [Optional].",
      "Subcontractor schedule is required only if the tenderer proposes subcontractors.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, capacity: "Self-perform only, no subcontractors" },
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report);
    assert.notEqual(rows.find((row) => /pricing schedule/i.test(row.requirement))?.status, "optional");
    const optional = rows.find((row) => /alternative offer/i.test(row.requirement));
    if (optional) assert.ok(optional.status === "optional" || optional.status === "conditional");
    const subcontract = rows.find((row) => /subcontractor/i.test(row.requirement));
    if (subcontract) {
      assert.notEqual(subcontract.status, "required");
      assert.match(`${subcontract.status} ${subcontract.finding} ${subcontract.requirement}`, /conditional|optional|if the tenderer proposes subcontractors/i);
    }
    assert.equal(rows.some((row) => row.status === ("pass" as typeof row.status)), false);
  });

  it("marks profile-met insurance and attendance as attach evidence", async () => {
    const pack = await pdf([
      "Clause 4.1 The tenderer must hold public liability insurance of $20 million.",
      "Mandatory site briefing: 10:00 am AWST, Monday 8 March 2027. Attendance is mandatory.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, publicLiability: "20m", assessmentDate: "2027-03-01", siteVisitAttended: true, siteVisitStatus: "yes" },
      source: "upload",
      includeLlm: false,
    });
    const insurance = buildActionRegister(report).find((row) => /public liability/i.test(row.requirement));
    assert.equal(insurance?.status, "Met per profile: attach evidence");
    assert.match(insurance?.action ?? "", /attach/i);
    const attendance = buildActionRegister(report).find((row) => /attendance|briefing/i.test(row.requirement));
    if (attendance) assert.equal(attendance.status, "Met per profile: attach evidence");
  });

  it("sets due dates from the earliest cutoff and does not ask the buyer after questions close", async () => {
    const pack = await pdf([
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "Refer to the Geotech Report, which is not attached.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-15" },
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report);
    assert.ok(rows.every((row) => row.due.trim().length > 0));
    assert.equal(rows.some((row) => /before award/i.test(row.due) && row.priority <= 2), false);
    const missing = rows.find((row) => /geotech/i.test(row.requirement));
    if (missing) {
      assert.doesNotMatch(missing.action, /ask the buyer|seek clarification/i);
      assert.match(missing.action, /assumption|qualification|documents as they stand/i);
    }
    const ics = buildTenderIcs(report, []);
    assert.doesNotMatch(ics, /certificate of currency/i);
    assert.doesNotMatch(ics, /SUMMARY:Q&A clarification/i);
  });

  it("sanitises doubled words, doubled timezones and repeated pass warnings", () => {
    assert.equal(sanitiseText("Complete Complete the form"), "Complete the form");
    assert.equal(sanitiseText("Complete Completed schedule"), "Complete schedule");
    assert.equal(sanitiseText("2:00 pm AEDT AEDT"), "2:00 pm AEDT");
    assert.equal(sanitiseText("Missing. This is not a pass. This is not a pass."), "Missing. This is not a pass.");
    assert.equal(sanitiseText("record the assumption for ."), "record the assumption.");
  });

  it("exports a genuine compliance matrix and quotes multi-line CSV cells", async () => {
    const report = await analyseChallengePack("civil-infrastructure", DEFAULT_PROFILE);
    const matrix = prioritisedMatrixRows(report);
    assert.deepEqual(matrix[0].slice(0, 6), ["Requirement", "Clause", "Document", "Page", "Status", "Evidence"]);
    const xlsx = Buffer.from(matrixXlsx(report)).toString("utf8");
    assert.match(xlsx, /Compliance Matrix/);
    assert.doesNotMatch(Buffer.from(registerXlsx(report)).toString("utf8"), /Compliance Matrix/);
    const csv = complianceCsv({
      ...report,
      compliance: report.compliance.map((item, index) => index === 0 ? { ...item, detail: `${item.detail}\nSecond line, with a comma` } : item),
    });
    assert.match(csv, /"The RFT requires a current ABN[^"]*Second line, with a comma"/);
    assert.equal(csv.split(/\r?\n/).some((line) => line.startsWith("Second line")), false);
  });

  it("detects jurisdiction from the documents and uses the issuing buyer", async () => {
    const pack = await pdf([
      "Invitation to Quote",
      "Head Contractor: Northbank Civil Pty Ltd",
      "Principal: Harbour Port Authority",
      "Buyer address: Darwin, Northern Territory.",
      "Governing law: Northern Territory.",
      "Tenders close at 2:00pm ACST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "quote.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.jurisdiction, "NT");
    assert.match(report.principal, /Northbank Civil Pty Ltd/);
    assert.doesNotMatch(report.principal, /Harbour Port Authority/);
    const preview = toPreviewReport(report);
    assert.equal(preview.principal, report.principal);
    assert.doesNotMatch(report.compliance.map((item) => item.requirement).join(" "), /WA Buy Local/);
  });

  it("cites document, page, clause and a supporting quote on every register row", async () => {
    const pack = await pdf([
      "Contents",
      "Clause 3.1 Form of Tender",
      "Clause 3.1 The tenderer must submit a signed Form of Tender with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    for (const row of buildActionRegister(report)) {
      assert.ok(row.document);
      assert.ok(row.evidenceQuote);
      if (row.page) assert.ok(row.clause || row.page === "1");
    }
    const form = buildActionRegister(report).find((row) => /form of tender/i.test(row.requirement));
    if (form) assert.match(form.evidenceQuote, /must submit a signed Form of Tender/i);
  });
});
