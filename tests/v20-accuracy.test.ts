import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack, analyseSample, toPreviewReport } from "../src/lib/analyse";
import { analyseChallengePack } from "../src/lib/challenge-packs";
import { buildActionRegister } from "../src/lib/handoff-register";
import { IMPERATIVE_VERBS } from "../src/lib/imperatives";
import { extractPdfPages } from "../src/lib/pdf-extract";
import { dateCardLabel } from "../src/lib/report-facts";
import { sanitiseText } from "../src/lib/text-hygiene";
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

const VERB = new RegExp(`^(?:${IMPERATIVE_VERBS.join("|")})\\s+(?:${IMPERATIVE_VERBS.join("|")})\\b`, "i");

describe("v20 register polish", () => {
  it("does not start any fixture action with two leading verbs", async () => {
    const reports = [
      await analyseSample(DEFAULT_PROFILE),
      await analyseChallengePack("civil-infrastructure", DEFAULT_PROFILE),
      await analyseChallengePack("mining-services", DEFAULT_PROFILE),
      await analyseChallengePack("industrial-maintenance", DEFAULT_PROFILE),
    ];
    for (const report of reports) {
      for (const row of buildActionRegister(report)) {
        assert.doesNotMatch(row.action, VERB, row.action);
      }
    }
    assert.equal(sanitiseText("Complete Keep the register"), "Keep the register");
    assert.equal(sanitiseText("Complete State the price"), "State the price");
    assert.equal(sanitiseText("Prepare Register the portal"), "Register the portal");
  });

  it("shows no timezone on date-only fields and never doubles a zone", async () => {
    const pack = await pdf([
      "Principal: Hobart Civil Pty Ltd",
      "Governing law: Tasmania.",
      "Site: Hobart.",
      "Tender validity: 16 June 2027.",
      "Contract period end: 30 June 2028.",
      "Tenders close at 2:00pm AEST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "tas.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    for (const item of report.dates.filter((date) => date.id !== "closing" && date.id !== "questions" && date.id !== "briefing")) {
      const label = dateCardLabel(item);
      assert.doesNotMatch(label, /\b(AWST|ACST|ACDT|AEST|AEDT)\s+\1\b/);
      if (!item.time && !/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.test(item.value)) {
        assert.equal(item.timezone, null);
        assert.doesNotMatch(label, /\b(AWST|ACST|ACDT)\b/);
      }
    }
    assert.notEqual(report.jurisdiction, "WA");
  });

  it("strips disclaimer titles and truncates the preview title on a word boundary", async () => {
    const pack = await pdf([
      "Request for Tender: Southern Freight Terminal Upgrade",
      "All Organisations, Sites, Licence References, Contacts and Dates are fictitious. Any resemblance to real organisations is not real. For testing only.",
      "Principal: Hobart Civil Pty Ltd",
      "Tenders close at 2:00pm AEST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const preview = toPreviewReport(report);
    assert.match(preview.tenderTitle, /Southern Freight Terminal Upgrade/i);
    assert.doesNotMatch(preview.tenderTitle, /fictitious|for testing|not real|any resemblance|All Organisations/i);
    assert.doesNotMatch(preview.tenderTitle, /Freight Te$/);
    if (preview.tenderTitle.includes("…")) assert.match(preview.tenderTitle, /\S+…$/);
  });

  it("keeps only evidence quotes that appear verbatim in the uploaded documents", async () => {
    const pack = await pdf([
      "Principal: Brisbane Civil Pty Ltd",
      "Governing law: Queensland.",
      "Clause 4.2 Local content. A Queensland local content statement is required with the tender.",
      "The head office is in Western Australia.",
      "Tenders close at 2:00pm AEST on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "qld.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const pages = await extractPdfPages(pack, "qld.pdf");
    const haystack = pages.map((page) => page.text.replace(/\s+/g, " ").toLowerCase()).join("\n");
    for (const row of buildActionRegister(report)) {
      const needle = row.evidenceQuote.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 40);
      assert.ok(haystack.includes(needle), row.evidenceQuote);
    }
  });
});
