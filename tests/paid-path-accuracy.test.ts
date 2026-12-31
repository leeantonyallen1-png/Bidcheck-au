import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, sanitizeProfile } from "../src/lib/analyse";
import { buildDecisionBrief } from "../src/lib/decision-brief";
import { exportFileName } from "../src/lib/export-name";
import { buildTenderIcs } from "../src/lib/ics";
import { clipAtSentence } from "../src/lib/llm";
import { cleanDocumentName, detectMissingDocuments } from "../src/lib/missing-docs";
import { requirementModality } from "../src/lib/modality";
import { parseTender } from "../src/lib/parser";
import { complianceTally, shownCompliance, summaryCounts } from "../src/lib/report-facts";
import { DEFAULT_PROFILE, UNKNOWN_PROFILE } from "../src/lib/types";
import { MAX_PACK_BYTES, MAX_PACK_FILES } from "../src/lib/upload-limits";

async function pdf(pages: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([595, 842]);
    const lines = text.split("\n").flatMap((line) => {
      const chunks: string[] = [];
      for (let index = 0; index < line.length; index += 90) chunks.push(line.slice(index, index + 90));
      return chunks.length ? chunks : [""];
    });
    lines.forEach((line, index) => {
      page.drawText(line, { x: 36, y: 800 - index * 14, size: 10, font });
    });
    page.drawText("Synthetic regression fixture for BidCheck parser checks.", { x: 36, y: 48, size: 10, font });
  }
  return doc.save();
}

describe("Paid-path accuracy regressions", () => {
  it("never treats encouraged or non-mandatory wording as a hard requirement", async () => {
    assert.equal(requirementModality("Holding ISO 14001 certification is encouraged but is not mandatory for this subcontract."), "optional");
    const pack = await pdf([
      "Invitation to Quote: Plant shutdown support",
      "Head Contractor: Northline Civil Pty Ltd",
      "Holding ISO 14001 certification is encouraged but is not mandatory for this subcontract.",
      "ISO 45001 is desirable and preferred.",
      "An electrical licence may be supplied if held.",
      "Public liability of $20 million is not required at submission.",
      "A site visit is encouraged but not mandatory.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "optional.pdf" }],
      profile: { ...DEFAULT_PROFILE, iso45001: false, electricalLicence: false },
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.compliance.some((item) => item.id === "iso14001" && item.findingClass === "hard_blocker"), false);
    assert.equal(report.compliance.some((item) => item.id === "iso45001" && item.findingClass === "hard_blocker"), false);
    assert.equal(report.hardBlockers.some((item) => /ISO 14001|ISO 45001|electrical/i.test(item)), false);
    assert.notEqual(report.verdict, "NO-GO");
  });

  it("lets an addendum closing date win when base documents conflict, including a reversing second addendum", async () => {
    const cover = await pdf([
      "Harrowfield Water Corporation",
      "Request for Tender: Reservoir lining",
      "Principal: Harrowfield Water Corporation",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const conditions = await pdf([
      "Conditions of Tendering",
      "Clause 2.1 Closing",
      "Tenders close at 2:00pm AWST on Friday 19 March 2027.",
      "Written queries close at 5:00pm AWST on Thursday 11 March 2027.",
    ]);
    const addendum1 = await pdf([
      "ADDENDUM NO. 1",
      "The closing date is extended to 2:00pm AWST on Thursday 25 March 2027.",
      "The deadline for questions is 5:00pm AWST on Thursday 18 March 2027.",
    ]);
    const addendum2 = await pdf([
      "ADDENDUM NO. 2",
      "Addendum 1 is reversed. Tenders close at 2:00pm AWST on Thursday 1 April 2027.",
      "Written queries close at 5:00pm AWST on Thursday 25 March 2027.",
    ]);
    const conflicted = await analysePdfPack({
      files: [
        { bytes: cover, fileName: "cover.pdf" },
        { bytes: conditions, fileName: "conditions.pdf" },
        { bytes: addendum1, fileName: "Addendum_01.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const closing = conflicted.dates.find((item) => item.id === "closing");
    assert.match(closing?.value ?? "", /25 March 2027/);
    assert.match(closing?.supersededValue ?? "", /18 March 2027/);
    assert.match(closing?.supersededValue ?? "", /19 March 2027/);
    assert.equal(closing?.supersededBy, "Addendum 1");
    assert.doesNotMatch(closing?.verificationWarning ?? "", /Conflicting dates/);
    const ics = buildTenderIcs(conflicted, []);
    assert.match(ics, /20270325/);
    assert.doesNotMatch(ics, /DTSTART;TZID=Australia\/Perth:20270318T140000/);

    const reversed = await analysePdfPack({
      files: [
        { bytes: cover, fileName: "cover.pdf" },
        { bytes: conditions, fileName: "conditions.pdf" },
        { bytes: addendum1, fileName: "Addendum_01.pdf" },
        { bytes: addendum2, fileName: "Addendum_02.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.match(reversed.dates.find((item) => item.id === "closing")?.value ?? "", /1 April 2027/);
    assert.equal(reversed.dates.find((item) => item.id === "closing")?.supersededBy, "Addendum 2");
    assert.match(reversed.dates.find((item) => item.id === "questions")?.value ?? "", /25 March 2027/);
  });

  it("does not bind a motor or plant limit to workers compensation", async () => {
    const pack = await pdf([
      "Insurance schedule",
      "Workers Compensation: statutory cover under the WCIM Act, including common law liability.",
      "Motor vehicle and mobile plant third party: not less than $30 million.",
      "Plant and equipment insurance is required before award.",
      "Contract works insurance is maintained by the Head Contractor.",
      "Public Liability insurance of not less than $20 million is required before award.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "covers.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const wc = report.compliance.find((item) => item.id === "wc");
    assert.ok(wc);
    assert.doesNotMatch(wc?.requirement ?? "", /\$30 million/);
    assert.equal(report.compliance.some((item) => item.id === "motor"), true);
    assert.equal(report.redFlags.some((flag) => flag.id === "works"), false);
  });

  it("extracts tabular returnables and addendum items that remain mandatory", async () => {
    const pack = await pdf([
      "Returnable schedules",
      "Complete and return the following.",
      "3.7 Statutory declaration of solvency - Mandatory",
      "3.8 Optional capability statement - Optional",
    ]);
    const addendum = await pdf([
      "ADDENDUM NO. 1",
      "Undertaking to comply with the isolation procedure remains mandatory.",
    ]);
    const report = await analysePdfPack({
      files: [
        { bytes: pack, fileName: "returnables.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.ok(report.schedules.some((item) => /Statutory declaration of solvency/i.test(item.name)));
    assert.ok(report.schedules.some((item) => /Undertaking to comply with the isolation procedure/i.test(item.name)));
    assert.equal(report.schedules.find((item) => /capability statement/i.test(item.name))?.required ?? true, false);
  });

  it("trims missing attachment names and does not call them a missing addendum", async () => {
    assert.equal(
      cleanDocumentName("Attachment C Isolation and Permit Procedure is issued separately and is not bound"),
      "Attachment C Isolation and Permit Procedure",
    );
    const invitation = await pdf([
      "Panel invitation",
      "Attachment C Isolation and Permit Procedure is issued separately and is not bound in this volume.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const addendum = await pdf([
      "ADDENDUM NO. 1",
      "Attachment D Confined Space Register has not yet been issued.",
    ]);
    const report = await analysePdfPack({
      files: [
        { bytes: invitation, fileName: "invitation.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const missing = report.compliance.find((item) => item.id === "missing-docs");
    assert.equal(missing?.findingClass, "missing_information");
    assert.match(report.missingDocuments?.references.join(" ") ?? "", /Attachment C Isolation and Permit Procedure/);
    assert.doesNotMatch(report.missingDocuments?.references.join(" ") ?? "", /issued separately/);
    assert.match(report.missingDocuments?.detail ?? "", /attachment/i);
    assert.doesNotMatch(report.missingDocuments?.detail ?? "", /MISSING ADDENDUM/);
    assert.match(report.missingDocuments?.references.join(" ") ?? "", /Attachment D Confined Space Register/);
    const brief = buildDecisionBrief(report);
    assert.equal(brief.preAward.some((item) => item.id === "missing-docs"), false);
    assert.equal(brief.missing.some((item) => item.id === "missing-docs"), true);
    assert.notEqual(report.verdict, "GO");
  });

  it("keeps the full legal principal, strips boilerplate titles, and reads written-query deadlines", async () => {
    const pack = await pdf([
      "Harrowfield Water Corporation",
      "INVITATION TO TENDER",
      "Invitation to Tender: Dam safety surveillance",
      "Principal: Harrowfield Water Corporation",
      "Written queries close at 4:00pm AWST on Thursday 11 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const parsed = parseTender([{ page: 1, text: "Harrowfield Water Corporation\nInvitation to Tender: Dam safety surveillance\nPrincipal: Harrowfield Water Corporation\nWritten queries close at 4:00pm AWST on Thursday 11 March 2027.\nTenders close at 2:00pm AWST on Thursday 18 March 2027.\nSynthetic regression fixture for BidCheck parser checks.", fileName: "cover.pdf" }]);
    assert.match(parsed.principal, /Harrowfield Water Corporation/);
    assert.doesNotMatch(parsed.tenderTitle, /Invitation to Tender/i);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "harrowfield.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.match(report.dates.find((item) => item.id === "questions")?.value ?? "", /11 March 2027/);
    const ics = buildTenderIcs(report, []);
    assert.match(ics, /20270311/);
  });

  it("de-duplicates the blocker in the reasons list and keeps counts on the shown compliance list", async () => {
    const pack = await pdf([
      "ISO 45001 certification is mandatory at tender submission.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Public Liability insurance of not less than $20 million is required before award.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "iso.pdf" }],
      profile: { ...DEFAULT_PROFILE, iso45001: false },
      source: "upload",
      includeLlm: false,
    });
    const isoReasons = report.reasons.filter((reason) => /ISO 45001/i.test(reason));
    assert.equal(isoReasons.length, 1);
    const shown = shownCompliance(report).filter((item) => item.findingClass !== "desirable");
    const tally = complianceTally(report);
    assert.equal(tally.pass + tally.check + tally.missing, shown.length);
    assert.equal(
      summaryCounts(report).preAwardGapCount,
      shown.filter((item) => item.findingClass === "pre_award" && item.status !== "pass").length,
    );
  });

  it("quotes the operative risk sentence and names exports from the tender reference", async () => {
    const pack = await pdf([
      "RFT HW-2027-11: Dam safety surveillance",
      "Special Conditions of Contract",
      "The contractor indemnifies the Principal against all claims arising from the Works and the indemnity is not capped.",
      "Liquidated damages of $2,500 per day apply to late Practical Completion.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "risks.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const special = report.redFlags.find((flag) => flag.id === "special" || flag.id === "indemnity");
    assert.ok(special);
    assert.match(special?.detail ?? "", /indemnif|not capped|Liquidated damages|contractor/i);
    assert.doesNotMatch(special?.detail ?? "", /^Special Conditions of Contract$/);
    assert.equal(exportFileName(report, "matrix.csv").startsWith("bidcheck-"), false);
    assert.match(exportFileName(report, "matrix.csv"), /hw-2027-11|rft/);
  });

  it("treats unknown profile answers as check, never as met or as none", async () => {
    const pack = await pdf([
      "ISO 45001 certification is mandatory at tender submission.",
      "Workers Compensation insurance is required.",
      "Public Liability insurance of not less than $20 million is required before award.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const profile = sanitizeProfile(UNKNOWN_PROFILE);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "unknown.pdf" }],
      profile,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.compliance.find((item) => item.id === "pl")?.status, "check");
    assert.equal(report.compliance.find((item) => item.id === "wc")?.status, "check");
    assert.notEqual(report.compliance.find((item) => item.id === "iso45001")?.status, "pass");
    assert.notEqual(report.compliance.find((item) => item.id === "iso45001")?.status, "missing");
  });

  it("raises the upload cap and clips summaries on a sentence boundary", () => {
    assert.equal(MAX_PACK_FILES, 12);
    assert.equal(MAX_PACK_BYTES, 50 * 1024 * 1024);
    assert.equal(clipAtSentence("First sentence. Second sentence is cut here extra", 28), "First sentence.");
    assert.doesNotMatch(clipAtSentence("Alpha beta gamma delta", 12), /delt$/);
  });

  it("detects a missing attachment from extracted page text", () => {
    const warning = detectMissingDocuments(
      [{ page: 1, text: "Attachment C Isolation and Permit Procedure is issued separately and is not bound.", fileName: "a.pdf" }],
      ["a.pdf", "b.pdf"],
    );
    assert.ok(warning);
    assert.deepEqual(warning?.references, ["Attachment C Isolation and Permit Procedure"]);
  });
});
