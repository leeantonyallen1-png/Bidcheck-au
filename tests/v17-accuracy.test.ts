import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, toPreviewReport } from "../src/lib/analyse";
import { actionChecklistRows, actionRegisterRows, buildHandoffPdf, prioritisedMatrixRows, registerEmailText, registerXlsx } from "../src/lib/handoff-exports";
import { buildActionRegister } from "../src/lib/handoff-register";
import { buildTenderIcs } from "../src/lib/ics";
import { extractPdfPages } from "../src/lib/pdf-extract";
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

describe("v17 action register and gap classes", () => {
  it("builds one priority-ordered register with evidence, owners and due dates", async () => {
    const pack = await pdf([
      "Northbank Civil Pty Ltd invites tenders.",
      "Clause 2.1 The tenderer must submit a signed Form of Tender.",
      "Clause 2.2 Pricing Schedule [Required] must be submitted with the tender.",
      "Clause 2.3 Alternative offer [Optional].",
      "Clause 8.1 Liquidated damages are $2,000 per day.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report);
    assert.ok(rows.length > 3);
    for (const row of rows) {
      assert.ok(row.id);
      assert.ok(row.requirement);
      assert.ok(row.status);
      assert.ok(row.evidenceQuote);
      assert.ok(row.action);
      assert.notEqual(row.action, row.requirement);
      assert.ok(row.owner);
      assert.ok(row.due);
      assert.notEqual(row.status, "pass");
    }
    for (let index = 1; index < rows.length; index += 1) {
      assert.ok(rows[index].priority >= rows[index - 1].priority);
    }
    const actions = rows.map((row) => row.action);
    assert.equal(new Set(actions).size, actions.length);
    const optionalIndex = rows.findIndex((row) => row.status === "optional");
    const requiredIndex = rows.findIndex((row) => /pricing schedule/i.test(row.requirement));
    if (optionalIndex >= 0 && requiredIndex >= 0) assert.ok(optionalIndex > requiredIndex);
    const csv = actionRegisterRows(report);
    assert.deepEqual(csv[0].slice(0, 4), ["ID", "Priority", "Category", "Requirement"]);
    assert.match(registerEmailText(report), /Action|Requirement|Owner/);
    assert.equal(String.fromCharCode(...registerXlsx(report).slice(0, 2)), "PK");
    const handoff = (await extractPdfPages(await buildHandoffPdf(report), "handoff.pdf")).map((page) => page.text).join("\n");
    assert.match(handoff, /Action register/);
    const top = rows.filter((row) => row.priority <= 2).slice(0, 5);
    for (const row of top) assert.match(handoff, new RegExp(row.owner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  });

  it("keeps certificate advice on insurance rows and names missing documents in the action", async () => {
    const pack = await pdf([
      "Clause 4.1 The tenderer must hold public liability insurance of $20 million.",
      "Clause 9.2 Latent ground conditions are a contractor risk.",
      "Refer to Volume 3 Pricing Schedule, which is not attached.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, publicLiability: "20m", assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report);
    for (const row of rows) {
      if (/certificate of currency/i.test(row.action)) {
        assert.match(row.requirement, /insurance|certificate|liability|compensation|indemnity/i);
      }
      if (/latent|ground condition/i.test(row.requirement)) {
        assert.doesNotMatch(row.action, /certificate of currency/i);
        assert.match(`${row.finding} ${row.action}`, /latent|ground|condition|price/i);
      }
    }
    const missing = rows.find((row) => /volume 3/i.test(row.requirement));
    if (missing) {
      assert.match(missing.action, /Volume 3/i);
      assert.doesNotMatch(missing.action, /price an allowance or take a stated departure/i);
    }
  });

  it("uses the same returnable status in the register, matrix and calendar", async () => {
    const pack = await pdf([
      "Returnable checklist",
      "Pricing Schedule [Required]",
      "Alternative offer [Optional]",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const pricing = report.schedules.find((item) => /pricing schedule/i.test(item.name));
    const optional = report.schedules.find((item) => /alternative offer/i.test(item.name));
    assert.equal(pricing?.requiredStatus, "required");
    assert.equal(optional?.requiredStatus, "optional");
    const rows = buildActionRegister(report);
    assert.equal(rows.find((row) => /pricing schedule/i.test(row.requirement))?.status === "optional", false);
    assert.equal(rows.find((row) => /alternative offer/i.test(row.requirement))?.status, "optional");
    const matrix = prioritisedMatrixRows(report).flat().join(" ");
    assert.match(matrix, /Pricing Schedule/i);
    const ics = buildTenderIcs(report, []);
    if (pricing) assert.match(ics, /Pricing Schedule/i);
    assert.doesNotMatch(ics, /Alternative offer/i);
  });

  it("turns a blank required form field into its own instruction", async () => {
    const pack = await pdf([
      "Form of Tender",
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
    const blob = [...report.compliance.map((item) => `${item.requirement} ${item.detail}`), ...buildActionRegister(report).map((row) => `${row.requirement} ${row.action}`)].join(" ");
    assert.match(blob, /Complete the ABN field/i);
    assert.match(blob, /Complete the Tender price field/i);
  });

  it("restores a commercial term when a later addendum withdraws the change", async () => {
    const base = await pdf([
      "Clause 8.1 Liquidated damages are $1,500 per day.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const first = await pdf(["Addendum 1", "Clause 8.1 Liquidated damages are amended to $4,000 per day."]);
    const second = await pdf(["Addendum 2", "The Addendum 1 change to liquidated damages no longer applies. The previous rate applies."]);
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "rft.pdf" },
        { bytes: first, fileName: "addendum-1.pdf" },
        { bytes: second, fileName: "addendum-2.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const flag = report.redFlags.find((item) => /liquidated damages/i.test(item.title));
    assert.ok(flag);
    assert.match(flag?.detail ?? "", /1,500|1500/);
    assert.match(flag?.detail ?? "", /withdrew|no longer applies|earlier term/i);
  });

  it("does not treat a post-award agreement as a missing tender document", async () => {
    const pack = await pdf([
      "The successful tenderer will execute the Formal Instrument of Agreement after award.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal((report.missingDocuments?.references ?? []).some((item) => /instrument of agreement/i.test(item)), false);
    assert.equal(buildActionRegister(report).some((row) => row.status === "missing" && /instrument of agreement/i.test(row.requirement)), false);
  });

  it("raises a date conflict only when the same event has two values", async () => {
    const pack = await pdf([
      "Issued on Monday 1 March 2027.",
      "Optional site briefing: 10:00 am AWST, Monday 8 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const briefing = report.dates.find((item) => item.id === "briefing");
    assert.doesNotMatch(briefing?.verificationWarning ?? "", /conflict/i);
    assert.doesNotMatch(briefing?.calendarNote ?? "", /1 Mar/);
  });

  it("keeps decision reasons as complete sentences and separates preparation tasks", async () => {
    const pack = await pdf([
      "The tenderer must provide an ABN.",
      "A signed Form of Tender must be submitted with the tender.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    for (const reason of report.reasons) {
      assert.match(reason, /[.!?]$/);
    }
    assert.equal(report.compliance.find((item) => item.id === "abn")?.findingClass, "pre_award");
    assert.match(report.reasons.join(" "), /Preparation task/);
  });

  it("uses the issuing party as the preview buyer and matches the paid report", async () => {
    const pack = await pdf([
      "Harbour Civil Pty Ltd invites tenders for jetty repairs.",
      "The project owner is the local port authority.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(report);
    assert.match(preview.principal, /Harbour Civil Pty Ltd/);
    assert.equal(preview.principal, report.principal);
  });

  it("exports an NT closing in Australia/Darwin at the stated clock time", async () => {
    const pack = await pdf([
      "Principal: Darwin Port Authority",
      "Governing law: Northern Territory.",
      "Tenders close at 2:00pm ACST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "nt.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const ics = buildTenderIcs(report, []);
    assert.match(ics, /DTSTART;TZID=Australia\/Darwin:20270318T140000/);
    assert.doesNotMatch(ics, /Australia\/Adelaide/);
  });

  it("does not copy one action onto an unrelated row", async () => {
    const pack = await pdf([
      "Clause 2.1 A signed Form of Tender must be submitted.",
      "Clause 8.1 Liquidated damages are $2,000 per day.",
      "Refer to the Geotech Report, which is not attached.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report);
    const byAction = new Map<string, string[]>();
    for (const row of rows) {
      byAction.set(row.action, [...(byAction.get(row.action) ?? []), row.requirement]);
    }
    for (const requirements of byAction.values()) {
      assert.equal(requirements.length, 1);
    }
    const checklist = actionChecklistRows(report).slice(1);
    assert.ok(checklist.every((row) => row[0] && row[1] && row[3]));
  });
});
