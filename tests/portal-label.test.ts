import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { bidDecisionBrief } from "../src/lib/report-facts";
import { detectTenderPortal, portalLabel } from "../src/lib/tender-portal";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function pdf(line: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText(line.slice(0, 95), { x: 36, y: 780, size: 10, font });
  page.drawText("Questions close at 5:00pm AWST on Friday 12 March 2027.", { x: 36, y: 760, size: 10, font });
  page.drawText("Tenders close at 2:00pm AWST on Thursday 18 March 2027.", { x: 36, y: 740, size: 10, font });
  page.drawText("Synthetic regression fixture for BidCheck parser checks.", { x: 36, y: 40, size: 9, font });
  return doc.save();
}

describe("Tender portal labels", () => {
  it("uses the portal named in the pack and otherwise says the buyer's tender portal", async () => {
    assert.equal(detectTenderPortal("Lodge via VendorPanel."), "VendorPanel");
    assert.equal(portalLabel(null), "the buyer's tender portal");
    const named = await analysePdfPack({
      files: [{ bytes: await pdf("Questions must be lodged through VendorPanel."), fileName: "portal.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(named.tenderPortal, "VendorPanel");
    assert.match(bidDecisionBrief(named).nextActions.join("\n"), /VendorPanel/);
    assert.doesNotMatch(bidDecisionBrief(named).nextActions.join("\n"), /Tenderlink/);

    const unnamed = await analysePdfPack({
      files: [{ bytes: await pdf("Questions must be lodged with the principal."), fileName: "plain.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(unnamed.tenderPortal, null);
    assert.match(bidDecisionBrief(unnamed).nextActions.join("\n"), /buyer's tender portal/);
    assert.doesNotMatch(bidDecisionBrief(unnamed).nextActions.join("\n"), /Tenderlink/);
  });
});
