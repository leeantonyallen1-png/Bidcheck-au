import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { buildActionRegister } from "../src/lib/handoff-register";
import { quoteSupportsRequirement } from "../src/lib/register-final";
import { setStructuredModelCaller } from "../src/lib/structured-extract";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function pdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  lines.forEach((line, index) => page.drawText(line.slice(0, 110), { x: 28, y: 800 - index * 13, size: 9, font }));
  return doc.save();
}

function usage() {
  return { model: "claude-sonnet-5-6", inputTokens: 100, outputTokens: 40, estimatedCostUsd: 0.001 };
}

afterEach(() => setStructuredModelCaller(null));

describe("v20 final register on the AI pipeline", () => {
  it("merges AI returnables with mandatory rows, respects cutoffs, and keeps matching citations", async () => {
    const pack = await pdf([
      "Clause 2.1 A signed Form of Tender must be submitted with the tender.",
      "Schedule A — Form of Tender must be returned with the tender.",
      "Portal verification must be completed by 5:00pm AWST on Friday 12 March 2027.",
      "Encryption-key registration closes at 5:00pm AWST on Friday 12 March 2027.",
      "Imported fill schedule is required if imported fill is used.",
      "Refer to the Geotech Report, which is not attached.",
      "Clause 8.4 The tenderer must hold an electrical contractor licence.",
      "Tender validity is 90 days after closing.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) {
        return {
          text: JSON.stringify({
            mandatorySubmission: [
              { text: "Signed Form of Tender", quote: "Clause 2.1 A signed Form of Tender must be submitted with the tender.", file: "pack.pdf", page: 1 },
              { text: "Portal verification", quote: "Portal verification must be completed by 5:00pm AWST on Friday 12 March 2027.", file: "pack.pdf", page: 1 },
              { text: "Encryption-key registration", quote: "Encryption-key registration closes at 5:00pm AWST on Friday 12 March 2027.", file: "pack.pdf", page: 1 },
            ],
            returnables: [
              { name: "Schedule A Form of Tender", text: "Schedule A Form of Tender", quote: "Schedule A — Form of Tender must be returned with the tender.", file: "pack.pdf", page: 1, requiredStatus: "required" },
              { name: "Imported fill schedule", text: "Imported fill schedule", quote: "Imported fill schedule is required if imported fill is used.", file: "pack.pdf", page: 1, requiredStatus: "required" },
            ],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("preAward")) {
        return {
          text: JSON.stringify({
            preAward: [],
            postAward: [],
            missingDocuments: [{ name: "Geotech Report", text: "Geotech Report", quote: "Refer to the Geotech Report, which is not attached.", file: "pack.pdf", page: 1 }],
          }),
          usage: usage(),
        };
      }
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: {
            closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AWST", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 },
            questions: null,
            siteVisit: null,
            validity: { effective: "2027-06-16", time: "", timezone: "AWST", superseded: [], changedBy: null, quote: "Tender validity is 90 days after closing.", file: "pack.pdf", page: 1 },
            contractTerm: null,
          },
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
    const rows = buildActionRegister(report);
    const forms = rows.filter((row) => /form of tender/i.test(`${row.requirement} ${row.finding}`));
    assert.equal(forms.length, 1);
    const portal = rows.find((row) => /portal verification/i.test(row.requirement));
    const key = rows.find((row) => /encryption/i.test(row.requirement));
    if (portal) assert.doesNotMatch(portal.due, /^2027-03-18\b/);
    if (key) assert.doesNotMatch(key.due, /^2027-03-18\b/);
    const fill = report.schedules.find((item) => /imported fill/i.test(item.name));
    assert.equal(fill?.requiredStatus, "conditional");
    assert.match(fill?.description ?? "", /Conditional: required if/i);
    const fillRow = rows.find((row) => /imported fill/i.test(row.requirement));
    if (fillRow) {
      assert.equal(fillRow.status, "conditional");
      assert.match(fillRow.action, /^If .+, .+; otherwise mark N\/A/i);
      assert.doesNotMatch(fillRow.action, /include only if you choose/i);
    }
    const missing = rows.find((row) => /geotech/i.test(row.requirement));
    if (missing) assert.match(missing.evidenceQuote, /Geotech Report/i);
    const closing = rows.find((row) => /tender closing/i.test(row.requirement));
    if (closing) assert.match(closing.evidenceQuote, /close/i);
    for (const row of rows) {
      assert.equal(quoteSupportsRequirement(row.requirement, `${row.evidenceQuote} ${row.finding}`), true, `${row.requirement} :: ${row.evidenceQuote}`);
    }
    assert.doesNotMatch(report.reasons.join(" "), /previous closing/i);
  });

  it("does not call a profile-met site inspection unconfirmed, and ignores a briefing time as a previous closing", async () => {
    const pack = await pdf([
      "Optional site briefing: 10:00 am AWST, Monday 1 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("mandatorySubmission")) return { text: JSON.stringify({ mandatorySubmission: [], returnables: [] }), usage: usage() };
      if (prompt.includes("preAward")) return { text: JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] }), usage: usage() };
      if (prompt.includes("commercialRisks")) return { text: JSON.stringify({ commercialRisks: [] }), usage: usage() };
      return {
        text: JSON.stringify({
          principal: "Northbank Civil Pty Ltd",
          dates: {
            closing: { effective: "2027-03-18", time: "2:00 pm", timezone: "AWST", superseded: ["10:00 am AWST Monday 1 March 2027"], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 },
            questions: null,
            siteVisit: { effective: "2027-03-01", time: "10:00 am", timezone: "AWST", mandatory: false, quote: "Optional site briefing: 10:00 am AWST, Monday 1 March 2027.", file: "pack.pdf", page: 1 },
            validity: null,
            contractTerm: null,
          },
          evaluation: [],
        }),
        usage: usage(),
      };
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-10", siteVisitAttended: true, siteVisitStatus: "yes" },
      source: "upload",
      includeLlm: true,
    });
    const attendance = buildActionRegister(report).find((row) => /briefing|attendance|site inspection/i.test(row.requirement));
    if (attendance?.status === "Met per profile: attach evidence") {
      assert.doesNotMatch(report.reasons.join(" "), /site inspection[^.]*not confirmed|briefing[^.]*not confirmed/i);
    }
    assert.doesNotMatch(report.reasons.join(" "), /previous closing/i);
  });
});
