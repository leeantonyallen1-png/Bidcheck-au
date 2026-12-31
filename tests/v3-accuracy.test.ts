import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { buildTenderIcs } from "../src/lib/ics";
import { actionChecklistRows } from "../src/lib/handoff-exports";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function pdf(pages: string[], footer = true): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([595, 842]);
    text.split("\n").forEach((line, index) => {
      if (line) page.drawText(line.slice(0, 95), { x: 36, y: 800 - index * 14, size: 10, font });
    });
    if (footer && text.trim()) {
      page.drawText("Synthetic regression fixture for BidCheck parser checks.", { x: 36, y: 48, size: 10, font });
    }
  }
  return doc.save();
}

describe("V3 accuracy defect classes", () => {
  it("extracts every returnables checklist row as its own mandatory item", async () => {
    const pack = await pdf([
      [
        "Returnable checklist. Complete and return with the tender.",
        "1 Pricing schedule",
        "2 Attendance evidence",
        "3 Safety statistics",
        "4 Relevant experience",
      ].join("\n"),
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "checklist.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    for (const name of ["Pricing schedule", "Attendance evidence", "Safety statistics", "Relevant experience"]) {
      assert.ok(report.schedules.some((item) => item.name.includes(name)), name);
    }
  });

  it("applies the latest addendum closing time and keeps the superseded value", async () => {
    const base = await pdf(["Cover", "Issue date 1 March 2027", "Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const addendum = await pdf(["ADDENDUM NO. 1", "The closing time is extended to 4:00pm AWST on Thursday 18 March 2027."]);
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
    assert.match(closing?.supersededValue ?? "", /2:00pm/);
    assert.equal(closing?.supersededBy, "Addendum 1");
  });

  it("binds the site visit date to the labelled event, not the first cover date", async () => {
    const pack = await pdf([
      "Issue date 1 March 2027. Mandatory site inspection 10 March 2027 at 10:00am AWST. Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "dates.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.match(report.dates.find((item) => item.id === "briefing")?.value ?? "", /10 March 2027/);
    assert.doesNotMatch(report.dates.find((item) => item.id === "briefing")?.value ?? "", /1 March 2027/);
  });

  it("lists an image-only page explicitly and does not treat it as read", async () => {
    const pack = await pdf([
      "Request for Tender: culvert works. Tenders close at 2:00pm AWST on Thursday 18 March 2027. Public liability of $20 million is required before award.",
      "",
    ], false);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "scan.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.ok((report.unreadPages ?? []).includes("Page 2 of scan.pdf: not read, check manually"));
  });

  it("does not treat a bound appendix or the word register as a missing document", async () => {
    const invitation = await pdf([
      "Appendix B Site Rules",
      "Appendix B is bound in this invitation.",
      "The principal will register attendees at the briefing.",
      "Attachment D Isolation Procedure is issued separately and is not bound.",
    ]);
    const other = await pdf(["Pricing notes for the fictional package."]);
    const report = await analysePdfPack({
      files: [
        { bytes: invitation, fileName: "invitation.pdf" },
        { bytes: other, fileName: "pricing.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const refs = report.missingDocuments?.references.join(" | ") ?? "";
    assert.match(refs, /Attachment D Isolation Procedure/);
    assert.doesNotMatch(refs, /Appendix B|register attendees|^register$/i);
  });

  it("places pre-commencement security and plans outside mandatory submission", async () => {
    const pack = await pdf([
      "The contractor must provide a bank guarantee within 14 days of award.",
      "A pre-start safety plan is required prior to commencement.",
      "The electrical contractor licence must be lodged with the tender.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "stages.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.ok(report.compliance.some((item) => item.findingClass === "pre_award" && /bank guarantee|14 days of award/i.test(item.detail)));
    assert.ok(report.compliance.some((item) => item.findingClass === "post_award" && /prior to commencement/i.test(item.detail)));
    assert.equal(report.compliance.some((item) => item.findingClass === "hard_blocker" && /prior to commencement/i.test(item.detail)), false);
  });

  it("does not invent a clause number and keeps calendar labels honest", async () => {
    const base = await pdf([
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Clause 2.1 applies.",
      "A signed form of tender must be lodged with the tender.",
    ]);
    const addendum = await pdf(["ADDENDUM NO. 1", "Tenders close at 2:00pm AWST on Thursday 25 March 2027."]);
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
    if (closing?.citation?.clause) assert.match(closing.citation.excerpt, new RegExp(closing.citation.clause, "i"));
    const ics = buildTenderIcs(report, []);
    assert.doesNotMatch(ics, /MISSING ADDENDUM/);
    const actions = actionChecklistRows(report);
    const dueIndex = actions[0]?.indexOf("Due date") ?? 2;
    const due = actions.slice(1).map((row) => row[dueIndex]).find((value) => /^\d{4}-\d{2}-\d{2}$/.test(value)) ?? "";
    assert.match(due, /^2027-03-25$/);
  });

  it("does not flag principal-held or if-held insurance as the tenderer's obligation", async () => {
    const pack = await pdf([
      "Contract works insurance is held by the Principal.",
      "Professional indemnity is required only if held.",
      "Public liability of $20 million is required before award.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "insurance.pdf" }],
      profile: { ...DEFAULT_PROFILE, professionalIndemnity: "unknown" },
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.compliance.some((item) => item.id === "contract-works"), false);
    assert.equal(report.compliance.some((item) => item.id === "pi" && /not treated as met/i.test(item.detail)), false);
  });

  it("uses the tender state for workers compensation and licence labels", async () => {
    const pack = await pdf([
      "This tender is for works in Queensland.",
      "Workers compensation insurance is required.",
      "An electrical contractor licence is required.",
      "Tenders close at 2:00pm AEST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "qld.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.jurisdiction, "QLD");
    assert.doesNotMatch(report.compliance.find((item) => item.id === "wc")?.requirement ?? "", /\bWA\b/);
    assert.doesNotMatch(report.compliance.find((item) => item.id === "elec")?.requirement ?? "", /WA Building and Energy/);
  });

  it("does not list a contract site-rules schedule as a returnable", async () => {
    const pack = await pdf(["Contract schedule: Site rules apply to all persons on the site.", "The contractor shall comply with the site rules."]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "contract.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.schedules.some((item) => /^site rules$/i.test(item.name)), false);
  });

  it("reads the principal from the cover header", async () => {
    const pack = await pdf(["Northbank Regional Council", "Request for Tender", "Drain renewal", "Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "cover.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.match(report.principal, /Northbank Regional Council/);
  });

  it("counts days remaining from the profile assessment date", async () => {
    const pack = await pdf(["Tenders close at 2:00pm AWST on Thursday 18 March 2027."]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "close.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-10" },
      source: "upload",
      includeLlm: false,
    });
    assert.ok(report.reasons.some((reason) => /8 days remain/.test(reason)));
  });

  it("keeps a missed mandatory site visit as NO-GO when the pack is incomplete", async () => {
    const pack = await pdf([
      "Mandatory site inspection 10 March 2027. A tenderer who did not attend is non-conforming.",
      "Attachment D is issued separately and is not bound.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const other = await pdf(["Conditions of tendering for the fictional package."]);
    const report = await analysePdfPack({
      files: [
        { bytes: pack, fileName: "visit.pdf" },
        { bytes: other, fileName: "conditions.pdf" },
      ],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-12", siteVisitStatus: "no", siteVisitAttended: false },
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.verdict, "NO-GO");
    assert.ok(report.missingDocuments);
  });

  it("extracts common commercial clauses", async () => {
    const pack = await pdf([
      "The subcontract is back-to-back with the Head Contract.",
      "Payment is made only after the principal pays the head contractor.",
      "The principal may set-off amounts owing.",
      "An extension of time is available only if notice is given within 5 days.",
      "Liability is capped at the contract sum and consequential loss is excluded.",
      "A rise and fall rate adjustment applies to fuel.",
      "Quantities are indicative only.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "commercial.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    for (const id of ["back-to-back", "payment-conditions", "set-off", "eot", "liability-cap", "rate-adjustment", "indicative-qty"]) {
      assert.ok(report.redFlags.some((flag) => flag.id === id), id);
    }
  });
});
