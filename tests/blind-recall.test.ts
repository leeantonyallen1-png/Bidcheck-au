import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { buildDecisionBrief } from "../src/lib/decision-brief";
import { prioritisedMatrixRows } from "../src/lib/handoff-exports";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function pdf(pages: string[], footer = true): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([595, 842]);
    if (text.trim()) {
      const lines = text.split("\n").flatMap((line) => {
        const chunks: string[] = [];
        for (let index = 0; index < line.length; index += 90) chunks.push(line.slice(index, index + 90));
        return chunks.length ? chunks : [""];
      });
      lines.forEach((line, index) => {
        page.drawText(line, { x: 36, y: 800 - index * 14, size: 10, font });
      });
    }
    if (footer) page.drawText("Synthetic regression fixture for BidCheck parser checks.", { x: 36, y: 48, size: 10, font });
  }
  return doc.save();
}

describe("Blind-scoring recall classes", () => {
  it("extracts mandatory submission obligations, returnable rows and table notes", async () => {
    const pack = await pdf([
      [
        "Tenderers must nominate a site supervisor who holds a current construction competency.",
        "The tenderer shall lodge competency and qualification evidence with the tender.",
        "An outline WHS safety management plan is required as part of the submission.",
        "Tenderers are to include a subcontractor list with licence numbers at lodgement.",
        "A signed form of tender must be returned with the tender.",
        "The completed schedule of rates must be lodged with the tender.",
        "A statutory declaration of solvency is required with the submission.",
        "The undertaking to comply with site rules must be submitted with the tender.",
        "The tenderer must list all addenda received on the tender form.",
        "3.7 Statutory declaration of solvency    Mandatory",
        "Note: The signed Form of Tender must be lodged with the tender.",
        "ISO 14001 is encouraged but is not mandatory for this subcontract.",
      ].join("\n"),
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "submission.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const blob = `${report.compliance.map((item) => `${item.requirement} ${item.detail}`).join("\n")}\n${report.schedules.map((item) => item.name).join("\n")}`;
    for (const needle of [
      /nominat/i,
      /competenc|qualification/i,
      /WHS|safety management/i,
      /subcontractor/i,
      /form of tender/i,
      /schedule of rates/i,
      /statutory declaration/i,
      /undertaking/i,
      /addenda received/i,
    ]) {
      assert.match(blob, needle);
    }
    assert.equal(report.compliance.some((item) => item.findingClass === "hard_blocker" && /ISO 14001/i.test(item.requirement)), false);
  });

  it("files pre-award and pre-commencement obligations separately from submission gates", async () => {
    const pack = await pdf([
      "The contractor must provide the project WHS plan prior to commencement.",
      "Insurance certificates are required within 14 days of award.",
      "A traffic plan shall be submitted before execution.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "preaward.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preAward = report.compliance.filter((item) => item.findingClass === "pre_award" || item.findingClass === "post_award");
    assert.ok(report.compliance.some((item) => item.findingClass === "post_award" && /prior to commencement|WHS plan/i.test(`${item.requirement} ${item.detail}`)));
    assert.ok(preAward.some((item) => /within 14 days of award|before execution/i.test(item.detail)));
    assert.equal(
      report.compliance.some((item) => item.findingClass === "hard_blocker" && /prior to commencement/i.test(item.detail)),
      false,
    );
  });

  it("detects relied-on documents that are not in the uploaded pack", async () => {
    const invitation = await pdf([
      "The works are to be priced against the Head Contract and the Principal's Specification.",
      "See Attachment B, Annexure C, Drawing C-104 and the hazard register.",
      "Appendix D is available on request. Drawing C-104 is to be issued.",
    ]);
    const other = await pdf(["Pricing notes for the fictional package. No attachments are bound in this file."]);
    const report = await analysePdfPack({
      files: [
        { bytes: invitation, fileName: "invitation.pdf" },
        { bytes: other, fileName: "pricing.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const refs = report.missingDocuments?.references.join(" ") ?? "";
    assert.match(refs, /Head Contract/i);
    assert.match(refs, /Principal'?s Specification/i);
    assert.match(refs, /Attachment B|Annexure C|Appendix D|Drawing C-104|register/i);
    assert.equal(report.compliance.find((item) => item.id === "missing-docs")?.citation?.page != null, true);
  });

  it("does not treat a bare standard-form name as a commercial risk", async () => {
    const bare = await pdf([
      "The contract will be AS 4000-1997 General Conditions of Contract.",
      "No special conditions are issued with this invitation.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const amended = await pdf([
      "The contract will be AS 4000-1997 as amended by the Principal's Special Conditions of Contract.",
      "Special Conditions of Contract",
      "The Principal amends clause 34 so that delay damages apply to late practical completion.",
    ]);
    const bareReport = await analysePdfPack({
      files: [{ bytes: bare, fileName: "bare.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const amendedReport = await analysePdfPack({
      files: [{ bytes: amended, fileName: "amended.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(bareReport.redFlags.some((flag) => flag.id === "as4000"), false);
    assert.ok(amendedReport.redFlags.some((flag) => flag.id === "special" || flag.id === "as4000"));
  });

  it("puts every executive-brief finding on the matrix or risk list with a citation", async () => {
    const pack = await pdf([
      "RFT RC-2027-02: Culvert renewal",
      "Public Liability insurance of not less than $20 million is required before award.",
      "Price weighting 40%",
      "Experience weighting 20%",
      "Liquidated damages of $1,800 per day apply.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "brief.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const brief = buildDecisionBrief(report);
    const matrix = prioritisedMatrixRows(report).slice(1);
    const findings = [...brief.mandatory, ...brief.preAward, ...brief.missing, ...brief.commercial, ...brief.evaluation];
    for (const finding of findings) {
      const row = matrix.find((item) => item[0] === finding.title || item[2] === finding.title);
      assert.ok(row, `${finding.title} missing from the matrix`);
      if (finding.evidence === "verified") assert.ok(finding.citation, `${finding.title} was uncited`);
    }
  });

  it("captures evaluation weightings, including an addendum change, as information", async () => {
    const base = await pdf(["Evaluation criteria", "Price weighting 40%", "Methodology weighting 25%"]);
    const addendum = await pdf(["ADDENDUM NO. 1", "The weighting for methodology is amended to 30%."]);
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "criteria.pdf" },
        { bytes: addendum, fileName: "Addendum-1.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const methodology = report.evaluationCriteria?.find((item) => /methodology/i.test(item.criterion));
    assert.equal(methodology?.weighting, "30%");
    assert.equal(methodology?.supersededBy, "Addendum 1");
    assert.equal(report.redFlags.some((flag) => /weighting|methodology/i.test(flag.title)), false);
    const brief = buildDecisionBrief(report);
    assert.ok(brief.evaluation.some((item) => /30%/.test(item.detail)));
  });

  it("reports image-only pages as not read and never scores them as a pass", async () => {
    const pack = await pdf([
      "Request for Tender: Drain renewal. Tenders close at 2:00pm AWST on Thursday 18 March 2027. Public Liability of $20 million is required before award.",
      "",
    ], false);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "mixed.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const brief = buildDecisionBrief(report);
    assert.ok((report.unreadPages ?? []).some((item) => /Page 2 of mixed\.pdf: not read, check manually/i.test(item)));
    assert.ok(brief.confidence.notRead.some((item) => /not read, check manually/i.test(item)));
    assert.equal(report.compliance.some((item) => item.status === "pass" && /page 2/i.test(item.detail)), false);
  });

  it("ignores a negated bid bond and links an LD rate to a cap stated elsewhere", async () => {
    const pack = await pdf([
      "A tender security or bid bond is not required.",
      "Liquidated damages of $2,200 per day apply to late practical completion.",
      "Clause 34.7 The liquidated damages are capped at 10% of the contract sum.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "ld-cap.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.redFlags.some((flag) => /bid bond|tender security/i.test(`${flag.title} ${flag.detail}`)), false);
    const ld = report.redFlags.find((flag) => flag.id === "ld");
    assert.ok(ld);
    assert.match(ld?.detail ?? "", /capped at 10%/i);
    assert.doesNotMatch(ld?.detail ?? "", /uncapped/i);
  });
});
