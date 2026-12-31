import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { companyProfileIsEmpty, companyProfileToAnalysis, EMPTY_COMPANY_PROFILE } from "../src/lib/account-profile";
import { CHALLENGE_DEFAULTS } from "../src/lib/challenge-catalog";
import { analyseChallengePack } from "../src/lib/challenge-packs";
import { DEFAULT_PROFILE } from "../src/lib/types";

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

describe("QA follow-up regressions", () => {
  it("recognises an uploaded Addendum No. 1 and applies its revised dates", async () => {
    const base = await pdf([
      "Harbour Civil Pty Ltd fictional pack",
      "Request for Tender",
      "RFT HC-2027-04: Drain renewal",
      "Principal: Harbour Civil",
      "Tenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "The deadline for questions is 5:00pm AWST on Thursday 11 March 2027.",
      "See Addendum No. 1 and ADDENDUM NO. 1 for any revision.",
    ]);
    const addendum = await pdf([
      "ADDENDUM NO. 1",
      "Issue date: Monday 8 March 2027.",
      "Tenders close at 2:00pm AWST on Thursday 25 March 2027.",
      "The deadline for questions is 5:00pm AWST on Thursday 18 March 2027.",
      "A traffic management plan is mandatory at tender submission.",
    ]);
    const report = await analysePdfPack({
      files: [
        { bytes: base, fileName: "RFT-base.pdf" },
        { bytes: addendum, fileName: "Addendum_01.pdf" },
      ],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const closing = report.dates.find((item) => item.id === "closing");
    const questions = report.dates.find((item) => item.id === "questions");
    assert.match(closing?.value ?? "", /25 March 2027/);
    assert.match(closing?.supersededValue ?? "", /18 March 2027/);
    assert.equal(closing?.supersededBy, "Addendum 1");
    assert.match(questions?.value ?? "", /18 March 2027/);
    assert.equal(report.missingDocuments?.references.some((item) => /addendum/i.test(item)) ?? false, false);
  });

  it("flags conflicting base closing dates instead of silently choosing one", async () => {
    const pack = await pdf([
      "Cover\nTenders close at 2:00pm AWST on Thursday 18 March 2027.",
      "Clause 2.1 Closing\nTenders close at 2:00pm AWST on Friday 19 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "conflict.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    const closing = report.dates.find((item) => item.id === "closing");
    assert.match(closing?.verificationWarning ?? "", /Conflicting dates/);
  });

  it("binds each insurance limit to its own cover in tables and run-on sentences", async () => {
    const table = await pdf([
      "Insurance schedule",
      "Public Liability insurance of not less than $20 million is required before award.",
      "Professional Indemnity insurance of not less than $5 million is required before award.",
      "Workers Compensation insurance of not less than $50 million is required before award.",
    ]);
    const runOn = await pdf([
      "The contractor must hold Public Liability $10 million, Professional Indemnity $2 million and Workers Compensation $50 million before award.",
    ]);
    for (const bytes of [table, runOn]) {
      const report = await analysePdfPack({
        files: [{ bytes, fileName: "insurance.pdf" }],
        profile: DEFAULT_PROFILE,
        source: "upload",
        includeLlm: false,
      });
      const wc = report.compliance.find((item) => item.id === "wc");
      assert.match(wc?.requirement ?? "", /\$50 million/);
      assert.doesNotMatch(wc?.requirement ?? "", /\$5 million|\$2 million/);
    }
  });

  it("does not flag professional indemnity when the document says it is not required", async () => {
    const pack = await pdf([
      "Professional Indemnity insurance is not required for this construct-only package.",
      "Public Liability insurance of not less than $20 million is required before award.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pi-not-required.pdf" }],
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: false,
    });
    assert.equal(report.compliance.some((item) => item.id === "pi"), false);
  });

  it("treats an empty saved profile as unknown and keeps sector challenge defaults on NO-GO", async () => {
    assert.equal(companyProfileIsEmpty(EMPTY_COMPANY_PROFILE), true);
    assert.equal(companyProfileToAnalysis(EMPTY_COMPANY_PROFILE).profileUnknown, true);
    const unknown = await analyseChallengePack("civil-infrastructure", companyProfileToAnalysis(EMPTY_COMPANY_PROFILE));
    const pl = unknown.compliance.find((item) => item.id === "pl");
    assert.notEqual(pl?.status, "pass");
    assert.match(pl?.detail ?? "", /Unknown cover is not treated as met/);

    const mining = await analyseChallengePack("mining-services", CHALLENGE_DEFAULTS["mining-services"]);
    const industrial = await analyseChallengePack("industrial-maintenance", CHALLENGE_DEFAULTS["industrial-maintenance"]);
    assert.equal(CHALLENGE_DEFAULTS["mining-services"].tradeType, "other");
    assert.equal(CHALLENGE_DEFAULTS["industrial-maintenance"].tradeType, "electrical");
    assert.equal(mining.verdict, "NO-GO");
    assert.equal(industrial.verdict, "NO-GO");
    assert.match(mining.reasons[0] ?? "", /NO-GO: a mandatory submission requirement cannot be met/);
  });
});
