import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { buildTenderIcs } from "../src/lib/ics";
import { profileSummaryLine } from "../src/lib/profile-state";
import { DEFAULT_PROFILE, UNKNOWN_PROFILE } from "../src/lib/types";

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

describe("Date regression and leftover extraction", () => {
  it("shows the amended closing as a date and time, and puts that close on the calendar", async () => {
    const base = await pdf([
      "Issue date 1 March 2027",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const addendum = await pdf([
      "ADDENDUM NO. 1",
      "AD1.2 Closing Time.",
      "The closing time is extended from 2:00pm AWST on Thursday 18 March 2027",
      "to 4:00pm AWST on Thursday 25 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "base.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const closing = report.dates.find((item) => item.id === "closing");
    assert.match(closing?.value ?? "", /4:00pm/);
    assert.match(closing?.value ?? "", /25 March 2027/);
    assert.match(closing?.value ?? "", /AWST/);
    assert.doesNotMatch(closing?.value ?? "", /AD1\.2|Closing Time/);
    assert.match(closing?.supersededValue ?? "", /18 March 2027/);
    assert.doesNotMatch(closing?.supersededValue ?? "", /10:00|1 March 2027/);
    assert.match(buildTenderIcs(report, []), /BEGIN:VEVENT/);
    assert.match(buildTenderIcs(report, []), /Tender Close/);
  });

  it("does not treat an unchanged closing restatement as a supersession", async () => {
    const base = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const addendum = await pdf([
      "ADDENDUM NO. 1",
      "AD1.2 Closing Time.",
      "The closing time is unchanged and remains 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "base.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const closing = report.dates.find((item) => item.id === "closing");
    assert.match(closing?.value ?? "", /18 March 2027/);
    assert.equal(closing?.supersededBy ?? null, null);
  });

  it("binds the questions deadline to its own label and applies the addendum", async () => {
    const base = await pdf([
      "Issue date 1 March 2027.",
      "Questions close at 5:00pm AWST on Friday 12 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const addendum = await pdf([
      "ADDENDUM NO. 1",
      "The questions deadline is extended to 5:00pm AWST on Tuesday 16 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "base.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const questions = report.dates.find((item) => item.id === "questions");
    assert.match(questions?.value ?? "", /16 March 2027/);
    assert.doesNotMatch(questions?.value ?? "", /1 March 2027/);
    assert.match(questions?.supersededValue ?? "", /12 March 2027/);
  });

  it("keeps the contract term as duration text", async () => {
    const pack = await pdf([
      "Contract term: 24 months from the commencement date.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "term.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.match(report.dates.find((item) => item.id === "term")?.value ?? "", /24 months/);
    assert.doesNotMatch(report.dates.find((item) => item.id === "term")?.value ?? "", /18 March 2027/);
  });

  it("normalises missing appendix names and ignores an appendix heading in the pack", async () => {
    const part = await pdf(["APPENDIX 2", "Site rules for the fictional package."]);
    const invitation = await pdf([
      "Tenderers must read Appendix 2 and submit it with its tender.",
      "Appendix 2 Mandatory.",
      "Attachment D Isolation Procedure is issued separately.",
    ]);
    const report = await analysePdfPack({
      files: [
        { bytes: invitation, fileName: "invitation.pdf" },
        { bytes: part, fileName: "part-b.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const refs = report.missingDocuments?.references.join(" | ") ?? "";
    assert.match(refs, /Attachment D/);
    assert.doesNotMatch(refs, /Appendix 2|submit it|Mandatory/);
  });

  it("keeps returnables to checklist rows and explicit submit items", async () => {
    const pack = await pdf([
      "Returnable checklist. Complete and return with the tender.",
      "1 Pricing schedule",
      "2 Form of tender",
      "The tenderer must consider the weather and the program.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "returns.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.ok(report.schedules.some((item) => /pricing schedule/i.test(item.name)));
    assert.equal(report.schedules.some((item) => /weather and the program/i.test(item.name)), false);
    assert.ok(report.schedules.length <= 8);
  });

  it("reads a principal from the title and strips junk prefixes", async () => {
    const pack = await pdf([
      "Northbank Civil Pty Ltd",
      "Request for Tender: culvert renewal",
      "Subcontract Tenderers Head Contractor the Northbank Civil Pty Ltd",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "principal.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.match(report.principal, /Northbank Civil Pty Ltd/);
    assert.doesNotMatch(report.principal, /^the |Subcontract|Head Contractor/i);
  });

  it("extracts evaluation weightings and the addendum amendment", async () => {
    const base = await pdf(["Evaluation criteria", "Price 40%", "Experience 60%"]);
    const addendum = await pdf([
      "ADDENDUM NO. 1",
      "Price weighting is amended to 35%.",
      "Synthetic regression fixture for BidCheck parser checks.",
    ]);
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "base.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const price = report.evaluationCriteria?.find((item) => /^price$/i.test(item.criterion));
    assert.equal(price?.weighting, "35%");
    assert.equal(price?.supersededBy, "Addendum 1");
  });

  it("treats an entered ABN as recorded and shows unknown WA status", async () => {
    const pack = await pdf([
      "The tenderer must provide an ABN.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Synthetic regression fixture for BidCheck parser checks.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "abn.pdf" }],
      profile: { ...DEFAULT_PROFILE, abn: "51824753556" },
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.compliance.find((item) => item.id === "abn")?.status, "check");
    assert.match(report.compliance.find((item) => item.id === "abn")?.detail ?? "", /profile contains the identifier/i);
    assert.match(profileSummaryLine({ ...UNKNOWN_PROFILE, waBasedStatus: "unknown" }), /Unknown/);
  });

  it("does not require contract works insurance when tenderers are not required to arrange it", async () => {
    const pack = await pdf([
      "Tenderers are not required to arrange contract works insurance.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Synthetic regression fixture for BidCheck parser checks.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "works.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.compliance.some((item) => item.id === "contract-works"), false);
  });

  it("does not cut a long tender title in the middle of a word", async () => {
    const pack = await pdf([
      "RFT HB-2027-014: Reconstruction of the fictional harbour access road and associated drainage",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Synthetic regression fixture for BidCheck parser checks.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "title.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.doesNotMatch(report.tenderTitle, /drainag$/);
    assert.doesNotMatch(report.tenderTitle, /\S{71,}/);
    if (report.tenderTitle.endsWith("…")) assert.match(report.tenderTitle, /\b[A-Za-z]+…$/);
    else assert.match(report.tenderTitle, /drainage$/i);
  });
});
