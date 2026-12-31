import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, toPreviewReport } from "../src/lib/analyse";
import { complianceCsv } from "../src/lib/csv";
import { registerEmailText } from "../src/lib/handoff-exports";
import { buildActionRegister } from "../src/lib/handoff-register";
import { dateCardLabel } from "../src/lib/report-facts";
import { sanitiseText } from "../src/lib/text-hygiene";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function pdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  lines.forEach((line, index) => page.drawText(line.slice(0, 110), { x: 28, y: 800 - index * 13, size: 9, font }));
  return doc.save();
}

const ZONES = ["AWST", "ACST", "ACDT", "AEST", "AEDT"] as const;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ""));
    rows.push(row);
  }
  return rows.filter((item) => item.some((value) => value));
}

describe("v19 register polish", () => {
  it("does not repeat a timezone in the date card or email text for any AU zone", async () => {
    for (const zone of ZONES) {
      const pack = await pdf([
        `Principal: Harbour Civil Pty Ltd`,
        `Tenders close at 2:00 pm ${zone} on Thursday 18 March 2027.`,
        `A signed Form of Tender must be submitted with the tender.`,
      ]);
      const report = await analysePdfPack({
        files: [{ bytes: pack, fileName: "pack.pdf" }],
        profile: DEFAULT_PROFILE,
        source: "upload",
        includeLlm: false,
      });
      const closing = report.dates.find((item) => item.id === "closing");
      const card = dateCardLabel(closing!);
      const email = registerEmailText(report);
      const reportText = `${report.summary} ${report.dates.map((item) => `${item.value} ${item.timezone ?? ""}`).join(" ")} ${card} ${email}`;
      assert.doesNotMatch(card, new RegExp(`\\b${zone}\\b.*\\b${zone}\\b`));
      assert.doesNotMatch(email, new RegExp(`\\b${zone}\\s+${zone}\\b`));
      assert.doesNotMatch(reportText, /\b(AWST|ACST|ACDT|AEST|AEDT)\s+\1\b/);
    }
  });

  it("does not prefix a second imperative verb onto an action", async () => {
    const pack = await pdf([
      "Submit a signed Form of Tender with the tender. This is mandatory.",
      "Acknowledge every addendum in the tender response. This is mandatory.",
      "Completed statutory declaration must be lodged with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    for (const row of buildActionRegister(report)) {
      assert.doesNotMatch(row.action, /^(Complete|Submit|Acknowledge)\s+(Complete|Submit|Acknowledge|Completed)\b/i);
    }
    assert.equal(sanitiseText("Complete Submit the form"), "Submit the form");
    assert.equal(sanitiseText("Complete Acknowledge the addendum"), "Acknowledge the addendum");
    assert.equal(sanitiseText("Complete Completed schedule"), "Complete schedule");
  });

  it("does not add a WA capability row to a non-WA tender, and drops rows without a quote", async () => {
    const pack = await pdf([
      "Principal: Brisbane City Works Pty Ltd",
      "Governing law: Queensland.",
      "Site: Brisbane.",
      "Tenders close at 2:00pm AEST on Thursday 18 March 2027.",
      "A signed Form of Tender must be submitted with the tender.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "qld.pdf" }],
      profile: { ...DEFAULT_PROFILE, waBased: false, waBasedStatus: "no" },
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.jurisdiction, "QLD");
    assert.equal(report.compliance.some((item) => /WA delivery capability/i.test(item.requirement)), false);
    for (const row of buildActionRegister(report)) {
      assert.ok(row.evidenceQuote);
      assert.doesNotMatch(row.evidenceQuote, /No verbatim quote extracted/i);
      assert.ok(row.page);
    }
  });

  it("uses the issuing head contractor as the buyer on a subcontract", async () => {
    const pack = await pdf([
      "Invitation to Quote",
      "Issued by: Northbank Civil Pty Ltd",
      "Contractor means Northbank Civil Pty Ltd.",
      "Principal: Harbour Port Authority",
      "Lodge the quotation with Northbank Civil Pty Ltd.",
      "The works are for the Harbour Port Authority jetty project.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "quote.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(report);
    assert.match(report.principal, /Northbank Civil Pty Ltd/);
    assert.equal(preview.principal, report.principal);
    assert.doesNotMatch(report.principal, /Harbour Port Authority/);
    assert.match(registerEmailText(report), /Northbank Civil Pty Ltd/);
  });

  it("merges a returnable with the mandatory submission row for the same document", async () => {
    const pack = await pdf([
      "Returnable checklist",
      "Schedule A — Form of Tender [Required]",
      "Clause 2.1 A signed Form of Tender must be submitted with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report).filter((row) => /form of tender/i.test(`${row.requirement} ${row.finding}`));
    assert.equal(rows.length, 1);
    assert.match(rows[0]?.finding ?? "", /Returnable reference|Form of Tender/i);
  });

  it("keeps a conditional returnable conditional and marks it N/A when the profile rules it out", async () => {
    const pack = await pdf([
      "Subcontractor schedule is required where subcontracting.",
      "Imported fill schedule is required if imported fill is used.",
      "Pricing Schedule [Required] must be submitted with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, capacity: "Self-perform only, no subcontractors. No imported fill." },
      source: "upload",
      includeLlm: false,
    });
    const subcontract = report.schedules.find((item) => /subcontractor/i.test(item.name));
    if (subcontract) {
      assert.notEqual(subcontract.requiredStatus, "required");
      assert.match(subcontract.description ?? "", /N\/A|where subcontracting/i);
    }
    const row = buildActionRegister(report).find((item) => /subcontractor/i.test(item.requirement));
    if (row) assert.ok(row.status === "conditional" || row.status === "n/a");
    assert.equal(report.schedules.find((item) => /pricing schedule/i.test(item.name))?.requiredStatus, "required");
  });

  it("dues pre-close cutoffs and missing pricing documents before closing day", async () => {
    const pack = await pdf([
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "Portal registration must be verified before questions close.",
      "Refer to the Geotech Report, which is not attached.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report);
    const missing = rows.find((row) => /geotech/i.test(row.requirement));
    if (missing) assert.doesNotMatch(missing.due, /^2027-03-18\b/);
    const portal = rows.find((row) => /portal/i.test(row.requirement));
    if (portal) assert.doesNotMatch(portal.due, /^2027-03-18\b/);
  });

  it("does not list a profile-met certification as unconfirmed in the decision summary", async () => {
    const pack = await pdf([
      "Clause 4.1 The tenderer must hold public liability insurance of $20 million.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, publicLiability: "20m" },
      source: "upload",
      includeLlm: false,
    });
    const row = buildActionRegister(report).find((item) => /public liability/i.test(item.requirement));
    if (row?.status === "Met per profile: attach evidence") {
      assert.doesNotMatch(report.reasons.join(" "), /public liability[^.]*not confirmed/i);
    }
  });

  it("cites the body obligation clause rather than the cover or index", async () => {
    const pack = await pdf([
      "Contents",
      "Form of Tender",
      "Clause 3.1 The tenderer must submit a signed Form of Tender with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const row = buildActionRegister(report).find((item) => /form of tender/i.test(item.requirement));
    if (row) {
      assert.doesNotMatch(row.clause, /cover page|contents|index/i);
      assert.match(`${row.clause} ${row.evidenceQuote}`, /3\.1|must submit a signed Form of Tender/i);
    }
  });

  it("writes a compliance CSV whose rows all match the header column count", async () => {
    const pack = await pdf([
      "A signed Form of Tender must be submitted with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const csv = complianceCsv({
      ...report,
      compliance: report.compliance.map((item, index) => index === 0 ? { ...item, detail: `${item.detail}\nSecond line, with a comma and "quotes"` } : item),
    });
    const rows = parseCsv(csv);
    const width = rows[0]?.length ?? 0;
    assert.ok(width > 1);
    for (const row of rows) assert.equal(row.length, width);
    assert.ok(rows.some((row) => row.some((cell) => /Second line, with a comma and "quotes"/.test(cell))));
  });

  it("does not use certificate-of-currency wording on a non-insurance item", async () => {
    const pack = await pdf([
      "Clause 5.2 The tenderer must hold ISO 9001 certification and submit the certificate with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const row = buildActionRegister(report).find((item) => /iso 9001/i.test(item.requirement));
    if (row) assert.doesNotMatch(row.action, /certificate of currency/i);
  });

  it("keeps preview titles on a word boundary, strips boilerplate and uses title case", async () => {
    const long = "harbour jetty rehabilitation and street lighting upgrade works package for the northern approach";
    const pack = await pdf([
      `Request for Tender: ${long}`,
      "This document is fictitious and for testing only.",
      "Principal: Harbour Civil Pty Ltd",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(report);
    assert.doesNotMatch(preview.tenderTitle, /fictitious|for testing only/i);
    assert.doesNotMatch(preview.tenderTitle, /\s$/);
    if (preview.tenderTitle.endsWith("…")) {
      assert.match(preview.tenderTitle, /\S…$/);
      assert.match(preview.tenderTitle, /\b[A-Za-z]+…$/);
      assert.ok(preview.tenderTitle.length <= 71);
    }
    assert.match(preview.tenderTitle, /^[A-Z]/);
  });
});
