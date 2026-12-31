import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { extractText, getDocumentProxy } from "unpdf";
import { analysePdfPack, analyseSample } from "../src/lib/analyse";
import { complianceCsv } from "../src/lib/csv";
import { buildExecutivePdf } from "../src/lib/executive-pdf";
import { buildTenderIcs } from "../src/lib/ics";
import { bidDecisionBrief, bidMeetingSummary, formatCitation } from "../src/lib/report-facts";
import type { AnalysisReport } from "../src/lib/types";

const FIXTURE_DIR = path.join(process.cwd(), "tests/fixtures/q-qa-pack");
const PACK_FILES = [
  "RFT-v1-Fictional.pdf",
  "Schedule-B-Fictional.pdf",
  "Draft-Contract-Fictional.pdf",
  "Addendum-1-Fictional.pdf",
];

const QA_PROFILE = {
  tradeType: "civil" as const,
  waBased: true,
  publicLiability: "10m" as const,
  professionalIndemnity: "2m" as const,
  workersComp: true,
};

async function loadPack() {
  const files = [];
  for (const fileName of PACK_FILES) {
    files.push({
      fileName,
      bytes: new Uint8Array(await readFile(path.join(FIXTURE_DIR, fileName))),
    });
  }
  return analysePdfPack({ files, source: "upload", profile: QA_PROFILE });
}

function citationBlob(report: AnalysisReport): string {
  return [
    ...report.dates.map((item) => formatCitation(item.citation, true)),
    ...report.compliance.map((item) => formatCitation(item.citation, true)),
    ...report.schedules.map((item) => formatCitation(item.citation, true)),
  ].join("\n");
}

function assertWordBoundary(excerpt: string, source: string) {
  const cleaned = excerpt.replace(/\s+/g, " ").trim();
  if (!cleaned) return;
  assert.equal(source.includes(cleaned) || cleaned.endsWith(".") || /\w$/.test(cleaned), true);
  const last = cleaned.split(" ").at(-1) ?? "";
  assert.equal(/^[A-Za-z]+$/.test(last) && last.length > 2 && !source.includes(last), false, `mid-word excerpt: ${cleaned}`);
}

describe("Q QA multi-file pack", () => {
  it("resolves addenda, submission gates, missing documents and exports", async () => {
    const report = await loadPack();
    const csv = complianceCsv(report);
    const summary = bidMeetingSummary(report);
    const ics = buildTenderIcs(report, []);
    const pdfBytes = await buildExecutivePdf(report);
    const pdf = await getDocumentProxy(pdfBytes);
    const pdfText = String((await extractText(pdf, { mergePages: true })).text);

    assert.equal(report.reference, "RFT QA-2027-01");
    assert.equal(report.principal, "Fictional Shire");

    const closing = report.dates.find((item) => item.id === "closing");
    assert.ok(closing);
    assert.match(closing.value, /Monday 22 February 2027/);
    assert.match(closing.value, /2:00\s*PM AWST/i);
    assert.equal(closing.citation?.fileName, "Addendum-1-Fictional.pdf");
    assert.equal(closing.citation?.page, 1);
    assert.match(closing.supersededValue ?? "", /Friday 19 February 2027/);
    assert.equal(closing.supersededBy, "Addendum 1");
    assert.equal(closing.verificationWarning, "VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT");

    const briefing = report.dates.find((item) => item.id === "briefing");
    assert.ok(briefing);
    assert.match(briefing.value, /Thursday 18 February 2027/);
    assert.equal(briefing.citation?.fileName, "Addendum-1-Fictional.pdf");
    assert.equal(briefing.citation?.page, 1);

    assert.equal(report.verdict, "NO-GO");
    assert.equal(report.hardBlockerOverride, true);
    assert.ok(report.score <= 39);

    const pi = report.compliance.find((item) => item.id === "pi");
    const pl = report.compliance.find((item) => item.id === "pl");
    assert.equal(pi?.findingClass, "hard_blocker");
    assert.equal(pi?.status, "missing");
    assert.equal(pl?.findingClass, "pre_award");
    assert.notEqual(pl?.status, "missing");

    assert.equal(report.incompletePack, true);
    assert.equal(report.missingDocuments?.title, "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS");
    assert.ok(report.missingDocuments?.references.some((item) => /Addendum 2/i.test(item)));
    assert.match(summary, /INCOMPLETE PACK — VERIFY MISSING DOCUMENTS/);
    assert.match(summary, /Addendum 2/);
    assert.match(summary, /Hard submission blockers/);
    assert.match(csv, /INCOMPLETE PACK — VERIFY MISSING DOCUMENTS/);
    assert.match(csv, /Addendum 2/);
    assert.match(csv, /Hard submission blockers/);
    assert.match(pdfText, /INCOMPLETE PACK/);
    assert.match(pdfText, /Addendum 2/);

    const acknowledgement = report.compliance.find((item) => item.id === "addendum-ack");
    assert.ok(acknowledgement);
    assert.ok(report.schedules.some((item) => /acknowledgement of every issued addendum/i.test(item.name)));

    const citations = citationBlob(report);
    assert.match(citations, /Addendum-1-Fictional\.pdf · Page 1/);
    assert.match(citations, /Schedule-B-Fictional\.pdf · Page 1/);
    assert.equal(/(^|\n)Page 1(\n|$)/.test(citations), false);
    assert.match(summary, /Addendum-1-Fictional\.pdf · Page 1/);
    assert.match(csv, /Addendum-1-Fictional\.pdf/);
    assert.match(pdfText, /Addendum-1-Fictional\.pdf/);
    assert.match(ics.replace(/\r\n[ \t]/g, ""), /Addendum-1-Fictional\.pdf/);

    const unfoldedIcs = ics.replace(/\r\n[ \t]/g, "");
    assert.match(unfoldedIcs, /20270222/);
    assert.equal(unfoldedIcs.includes("20270219"), false);
    assert.match(unfoldedIcs, /VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT/);
    assert.match(unfoldedIcs, /Addendum-1-Fictional\.pdf/);
    const nextActions = bidDecisionBrief(report).nextActions.join("\n");
    assert.match(nextActions, /Professional Indemnity to \$5 million before tender submission/);
    assert.match(nextActions, /Public Liability to \$20 million before contract award/);
    const piAction = bidDecisionBrief(report).nextActions.find((item) => /Professional Indemnity/.test(item) && /before tender submission/.test(item)) ?? "";
    const plAction = bidDecisionBrief(report).nextActions.find((item) => /Public Liability/.test(item) && /before contract award/.test(item)) ?? "";
    assert.match(piAction, /before tender submission/);
    assert.equal(/before contract award/.test(piAction), false);
    assert.match(plAction, /before contract award/);
    assert.equal(/before tender submission/.test(plAction), false);
    assert.equal(report.compliance.find((item) => item.id === "pi")?.findingClass, "hard_blocker");
    assert.equal(report.compliance.find((item) => item.id === "pl")?.findingClass, "pre_award");
    assert.equal(nextActions.includes("PL to $20 million / PI to $5 million before contract award"), false);

    assert.match(unfoldedIcs, /SUMMARY:\[PROVISIONAL — MISSING ADDENDUM\] /);
    assert.match(csv, /19 February 2027/);
    assert.match(csv, /Changed by Addendum 1/);
    assert.match(pdfText.replace(/\s+/g, " "), /19 February 2027/);
    assert.match(pdfText, /Changed by Addendum 1/);

    const source = [
      "Tender closing Monday 22 February 2027 at 2:00 PM AWST.",
      "Mandatory tender briefing Thursday 18 February 2027, 10:00 AM AWST.",
      "Professional indemnity minimum AUD $5 million at submission.",
      "Successful respondent must hold public liability insurance of AUD $20 million.",
    ].join("\n");
    for (const item of [...report.dates, ...report.compliance]) {
      if (item.citation?.excerpt) assertWordBoundary(item.citation.excerpt, source + item.citation.excerpt);
    }
    assert.equal(/insurance require(?!ments)/i.test(pdfText), false);
    assert.match(pdfText, /Monday 22 February 2027/);
  });

  it("keeps the fictional sample on the default profile and the under-insured pre-award path", async () => {
    const sample = await analyseSample();
    assert.equal(sample.principal, "City of Wattlebank");
    assert.equal(sample.verdict, "CONDITIONAL");
    assert.equal(sample.score, 48);
    assert.match(sample.dates.find((item) => item.id === "briefing")?.value ?? "", /Thursday 18 February 2027/);

    const under = await analyseSample({
      publicLiability: "10m",
      professionalIndemnity: "2m",
      workersComp: true,
    });
    assert.equal(under.verdict, "CONDITIONAL");
    assert.equal(under.hardBlockerOverride, false);
    assert.equal(under.compliance.find((item) => item.id === "pl")?.findingClass, "pre_award");
    assert.equal(under.compliance.find((item) => item.id === "pi")?.findingClass, "pre_award");

    const uninsured = await analyseSample({
      publicLiability: "none",
      professionalIndemnity: "none",
      workersComp: false,
    });
    assert.equal(uninsured.verdict, "NO-GO");
    assert.equal(uninsured.score, 20);
    assert.equal(uninsured.hardBlockerOverride, true);
    const pl = uninsured.compliance.find((item) => item.id === "pl");
    const wc = uninsured.compliance.find((item) => item.id === "wc");
    assert.match(pl?.detail ?? "", /commercial\/statutory NO-GO/);
    assert.match(pl?.detail ?? "", /before award/);
    assert.equal(/required at tender lodgement|at submission/i.test(pl?.detail ?? ""), false);
    assert.match(wc?.detail ?? "", /commercial\/statutory NO-GO/);
    assert.match(wc?.detail ?? "", /before award/);
    const nextActions = bidDecisionBrief(uninsured).nextActions.join("\n");
    const decision = `${bidDecisionBrief(uninsured).canBidMessage}\n${nextActions}`;
    assert.match(decision, /commercial\/statutory/i);
    assert.match(decision, /before award/);
    assert.equal(/submission blocker/i.test(decision), false);
    assert.equal(/before tender submission/i.test(decision), false);
    const uninsuredSummary = bidMeetingSummary(uninsured);
    assert.equal(/before tender submission/i.test(uninsuredSummary), false);
    assert.match(uninsured.reasons.join("\n"), /Commercial\/statutory NO-GO override is active/);
    assert.equal(/fatal lodgement gate/i.test(uninsured.reasons.join("\n")), false);
    assert.match(uninsuredSummary, /Commercial\/statutory NO-GO override is active/);
    assert.match(bidDecisionBrief(uninsured).canBidMessage, /Commercial\/statutory NO-GO override is active/);
  });
});
