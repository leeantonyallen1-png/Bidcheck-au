import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, toPreviewReport } from "../src/lib/analyse";
import { complianceCsv } from "../src/lib/csv";
import { buildHandoffPdf, prioritisedMatrixRows } from "../src/lib/handoff-exports";
import { buildTenderIcs } from "../src/lib/ics";
import { extractPdfPages } from "../src/lib/pdf-extract";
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
    page.drawText(line, { x: 28, y, size: 9, font });
    y -= 13;
  }
  return doc.save();
}

function usage() {
  return { model: "claude-sonnet-5-6", inputTokens: 100, outputTokens: 40, estimatedCostUsd: 0.001 };
}

afterEach(() => setStructuredModelCaller(null));

const COMBINED_INSURANCE =
  "The Head Contractor maintains contract works insurance and the Subcontractor must hold public liability insurance of $20 million, workers compensation insurance and motor vehicle insurance.";

describe("v16 live regression classes", () => {
  it("keeps the other-party insurance note off the subcontractor PL, WC and motor rows", async () => {
    const pack = await pdf([
      "Invitation to Quote - Subcontract",
      "Head Contractor: Northbank Civil Pty Ltd",
      "The Head Contractor maintains contract works insurance and the Subcontractor must hold",
      "public liability insurance of $20 million, workers compensation insurance and motor vehicle insurance.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) {
        return {
          text: JSON.stringify({
            preAward: [
              { text: "Public liability insurance", quote: COMBINED_INSURANCE, file: "subcontract.pdf", page: 1, profileCheck: "public_liability" },
              { text: "Workers compensation insurance", quote: COMBINED_INSURANCE, file: "subcontract.pdf", page: 1 },
              { text: "Motor vehicle insurance", quote: COMBINED_INSURANCE, file: "subcontract.pdf", page: 1 },
              { text: "Contract works insurance", quote: COMBINED_INSURANCE, file: "subcontract.pdf", page: 1 },
            ],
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
          dates: {
            closing: {
              effective: "2027-03-18",
              time: "2:00 pm",
              timezone: "AWST",
              superseded: [],
              changedBy: null,
              quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
              file: "subcontract.pdf",
              page: 1,
            },
            questions: null,
            siteVisit: null,
            validity: null,
            contractTerm: null,
          },
          evaluation: [],
        }),
        usage: usage(),
      };
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "subcontract.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: true,
    });
    const note = /not a tenderer submission requirement|not tenderer requirements|maintains this insurance/i;
    const tendererRows = report.compliance.filter((item) => /public liability|workers compensation|motor vehicle/i.test(item.requirement));
    assert.ok(tendererRows.length >= 3, report.compliance.map((item) => item.requirement).join(" | "));
    for (const item of tendererRows) {
      assert.equal(Boolean(item.carriedBy), false, item.requirement);
      assert.doesNotMatch(item.detail, note);
    }
    const matrix = prioritisedMatrixRows(report);
    for (const row of matrix.slice(1)) {
      if (/public liability|workers compensation|motor vehicle/i.test(`${row[0] ?? ""} ${row[2] ?? ""}`)) assert.doesNotMatch(row.join(" "), note);
    }
    const csv = complianceCsv(report);
    for (const line of csv.split("\n")) {
      if (/public liability|workers compensation|motor vehicle/i.test(line)) assert.doesNotMatch(line, note);
    }
    const handoff = await extractPdfPages(await buildHandoffPdf(report), "handoff.pdf");
    const handoffText = handoff.map((page) => page.text).join("\n");
    assert.match(handoffText, /Public liability|Workers compensation|Motor vehicle/i);
    assert.doesNotMatch(
      handoffText.split("\n").filter((line) => /public liability|workers compensation|motor vehicle/i.test(line)).join("\n"),
      note,
    );
    assert.ok(report.compliance.some((item) => /contract works/i.test(item.requirement) && note.test(item.detail)));
  });

  it("exports NT ACST events in Australia/Darwin even when Perth is mentioned", async () => {
    const pack = await pdf([
      "Principal: Darwin Port Authority",
      "Site: East Arm, Darwin.",
      "Governing law: Northern Territory.",
      "Head office correspondence may be sent to Perth.",
      "Tenders close at 2:00pm ACST on Thursday 18 March 2027.",
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "nt.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.jurisdiction, "NT");
    const ics = buildTenderIcs(report, []);
    const closing = ics.split("BEGIN:VEVENT").find((block) => /Tender Close/.test(block)) ?? "";
    const questions = ics.split("BEGIN:VEVENT").find((block) => /Q&A clarification/.test(block)) ?? "";
    assert.match(closing, /DTSTART;TZID=Australia\/Darwin:20270318T140000/);
    assert.doesNotMatch(closing, /Australia\/Adelaide/);
    assert.match(questions, /DTSTART;TZID=Australia\/Perth:20270312T170000/);
  });

  it("rejects boilerplate buyer phrases and keeps the reference out of adjacent text", async () => {
    const pack = await pdf([
      "Request for Proposal: East Arm Wharf Rehabilitation Works Package",
      "The Principal is not obliged to seek clarification.",
      "The Principal is not obliged to accept the lowest priced or any proposal.",
      "Northbank Civil Pty Ltd invites proposals.",
      "Reference RFT NC-2027-04Invitation to Quote",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "rfp.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(report);
    assert.match(preview.principal, /Northbank Civil Pty Ltd/);
    assert.doesNotMatch(preview.principal, /Not Obliged|Lowest Priced/i);
    assert.equal(preview.reference, "RFT NC-2027-04");
    assert.doesNotMatch(preview.tenderTitle, /Rehabilitatio$/);
    assert.match(preview.tenderTitle, /Rehabilitation|East Arm Wharf/);
  });

  it("uses full requirement names in key reasons", async () => {
    const pack = await pdf([
      "Lodge by email or portal before the closing time stated on the cover. This is mandatory.",
      "Subcontract Tender Form, signed by an authorised officer, must be submitted with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const reasons = report.reasons.join(" ");
    assert.doesNotMatch(reasons, /Lodge by email or portal before(?! the closing)/);
    assert.doesNotMatch(reasons, /Subcontract Tender Form, signed by a(?!n authorised)/);
    if (/Unresolved mandatory requirements/.test(reasons)) {
      assert.match(reasons, /Lodge by email or portal before the closing time|Subcontract Tender Form, signed by an authorised officer/);
    }
  });

  it("does not attach a past site-visit note to an unrelated site-condition action", async () => {
    const pack = await pdf([
      "Optional site briefing: 10:00 am ACST, Monday 1 March 2027.",
      "Tenderers must inspect site conditions prior to commencement and allow for latent ground conditions.",
      "Governing law: Northern Territory.",
      "Tenders close at 2:00pm ACST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-10" },
      source: "upload",
      includeLlm: false,
    });
    const siteCondition = report.compliance.filter((item) => /site conditions|latent ground/i.test(`${item.requirement} ${item.detail}`));
    assert.ok(siteCondition.length >= 1);
    for (const item of siteCondition) {
      assert.doesNotMatch(`${item.detail} ${item.currentAction ?? ""}`, /site visit or briefing on .* has passed/i);
    }
  });
});
