import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { repairTruncatedJson, setStructuredModelCaller } from "../src/lib/structured-extract";
import { DEFAULT_PROFILE } from "../src/lib/types";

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

afterEach(() => setStructuredModelCaller(null));

describe("Parallel structured extraction", () => {
  it("repairs truncated JSON and keeps the complete items", () => {
    const truncated = '{"mandatorySubmission":[{"text":"Form of tender","quote":"A signed form of tender must be lodged.","file":"base.pdf","page":1},{"text":"Incomplete';
    const repaired = JSON.parse(repairTruncatedJson(truncated)) as { mandatorySubmission: Array<{ text: string }> };
    assert.equal(repaired.mandatorySubmission.length, 1);
    assert.equal(repaired.mandatorySubmission[0]?.text, "Form of tender");
  });

  it("merges parallel section results and falls back only for a failed section", async () => {
    const pack = await pdf([
      "Northbank Civil Pty Ltd",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "A signed form of tender must be lodged with the tender.",
      "Liquidated damages are $500 per day.",
    ]);
    setStructuredModelCaller(async (prompt) => {
      if (prompt.includes("commercialRisks")) throw new Error("commercial section failed");
      const text = prompt.includes("mandatorySubmission")
        ? JSON.stringify({
            mandatorySubmission: [{ text: "Signed form of tender", quote: "A signed form of tender must be lodged with the tender.", file: "pack.pdf", page: 1 }],
            returnables: [{ text: "Form of tender", quote: "A signed form of tender must be lodged with the tender.", file: "pack.pdf", page: 1 }],
          })
        : prompt.includes("preAward")
          ? JSON.stringify({ preAward: [], postAward: [], missingDocuments: [] })
          : JSON.stringify({
              principal: "Northbank Civil Pty Ltd",
              dates: {
                closing: { effective: "2:00pm AWST Thursday 18 March 2027", superseded: [], changedBy: null, quote: "Tenders close at 2:00pm AWST on Thursday 18 March 2027.", file: "pack.pdf", page: 1 },
                questions: null,
                siteVisit: null,
                validity: null,
                contractTerm: null,
              },
              evaluation: [],
            });
      return { text, usage: { model: "claude-sonnet-5-6", inputTokens: 100, outputTokens: 40, estimatedCostUsd: 0.001 } };
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: true,
    });
    assert.equal(report.principal, "Northbank Civil Pty Ltd");
    assert.match(report.dates.find((item) => item.id === "closing")?.value ?? "", /18 March 2027/);
    assert.match(report.summary, /Reduced accuracy mode for: commercial/);
    assert.doesNotMatch(report.summary, /^Reduced accuracy mode\./);
    assert.ok(report.redFlags.some((flag) => /liquidated/i.test(`${flag.title} ${flag.detail}`)));
  });
});
