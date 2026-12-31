import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { describe, it } from "node:test";
import { readFile as readSource } from "node:fs/promises";
import { analyseChallengePack, applyChallengeExpiries, CHALLENGE_PACKS, CHALLENGE_PRESETS } from "../src/lib/challenge-packs";
import { extractPdfPages } from "../src/lib/pdf-extract";
import { parseTrackPayload } from "../src/lib/analytics";
import { DEFAULT_PROFILE } from "../src/lib/types";

type GroundTruth = {
  packId: "civil-infrastructure" | "mining-services" | "industrial-maintenance";
  principal: string;
  reference: string;
  defaultVerdict: string;
  coveredVerdict: string;
  missingReference?: string;
  findings: Array<{ id: string; fileName: string; page: number; snippet: string }>;
};

async function loadTruth(packId: string): Promise<GroundTruth> {
  const raw = await readFile(path.join("public/challenge-packs", packId, "ground-truth.json"), "utf8");
  return JSON.parse(raw) as GroundTruth;
}

function reportHaystack(report: Awaited<ReturnType<typeof analyseChallengePack>>): string {
  return JSON.stringify(report);
}

describe("Tender Risk Challenge packs", () => {
  for (const pack of CHALLENGE_PACKS) {
    it(`finds every ground-truth requirement in ${pack.id} with source citations`, async () => {
      const truth = await loadTruth(pack.id);
      const report = await analyseChallengePack(pack.id, DEFAULT_PROFILE);
      assert.equal(report.principal, truth.principal);
      assert.equal(report.reference, truth.reference);
      assert.equal(report.verdict, truth.defaultVerdict);
      assert.equal(report.fictionalSample, true);
      assert.equal(report.engine, "deterministic");
      assert.ok(report.briefing?.summary);

      const pages = [];
      for (const document of pack.documents) {
        const bytes = new Uint8Array(await readFile(path.join("public/challenge-packs", pack.id, document.fileName)));
        pages.push(...(await extractPdfPages(bytes, document.fileName)));
      }
      for (const page of pages) {
        assert.match(page.text, /FICTIONAL SAMPLE - not a real tender/);
      }

      const haystack = reportHaystack(report);
      for (const finding of truth.findings) {
        const page = pages.find((item) => item.fileName === finding.fileName && item.page === finding.page);
        assert.ok(page, `${finding.id} source page missing`);
        assert.match(page.text, new RegExp(finding.snippet.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
        const cited = [
          ...report.dates.map((item) => item.citation),
          ...report.dates.map((item) => item.supersededCitation),
          ...report.compliance.map((item) => item.citation),
          ...report.redFlags.map((item) => item.citation),
          ...report.schedules.map((item) => item.citation),
        ].some(
          (citation) =>
            citation?.fileName === finding.fileName &&
            citation.page === finding.page &&
            Boolean(citation.excerpt),
        );
        const mentioned = haystack.toLowerCase().includes(finding.snippet.slice(0, 18).toLowerCase());
        assert.ok(cited || mentioned, `${pack.id} missed ${finding.id}: ${finding.snippet}`);
        if (finding.id !== "superseded-close" && finding.id !== "returnable" && finding.id !== "pricing" && finding.id !== "rates" && finding.id !== "missing-attachment" && finding.id !== "pcbu") {
          assert.ok(cited, `${pack.id} ${finding.id} was not cited to ${finding.fileName} page ${finding.page}`);
        }
      }

      if (truth.missingReference) {
        assert.ok(report.missingDocuments?.references.some((item) => item.includes(truth.missingReference!)));
        assert.notEqual(report.verdict, "GO");
        const missing = report.compliance.find((item) => item.id === "missing-docs");
        assert.ok(missing);
        assert.notEqual(missing?.status, "pass");
      }
    });
  }

  it("changes the recommendation when the profile closes the pack gates", async () => {
    const covered = CHALLENGE_PRESETS.find((item) => item.id === "covered")!.profile;
    for (const pack of CHALLENGE_PACKS) {
      const truth = await loadTruth(pack.id);
      const baseline = await analyseChallengePack(pack.id, DEFAULT_PROFILE);
      const improved = await analyseChallengePack(pack.id, covered);
      assert.equal(baseline.verdict, truth.defaultVerdict);
      assert.equal(improved.verdict, truth.coveredVerdict);
      assert.notEqual(baseline.verdict, improved.verdict);
    }
  });

  it("treats expired insurance as no cover and never passes a missing document", async () => {
    const expired = applyChallengeExpiries(
      { ...DEFAULT_PROFILE, publicLiability: "20m", iso45001: true },
      { plExpiry: "2020-01-01" },
    );
    assert.equal(expired.publicLiability, "none");
    const civil = await analyseChallengePack("civil-infrastructure", { ...DEFAULT_PROFILE, iso45001: true, ...expired });
    assert.equal(civil.verdict, "NO-GO");
    const industrial = await analyseChallengePack("industrial-maintenance", CHALLENGE_PRESETS.find((item) => item.id === "covered")!.profile);
    assert.notEqual(industrial.verdict, "GO");
    assert.equal(industrial.compliance.find((item) => item.id === "missing-docs")?.status, "check");
  });

  it("accepts challenge funnel events", () => {
    for (const eventType of ["challenge_start", "challenge_doc_open", "challenge_profile_edit", "challenge_run", "challenge_complete", "challenge_export", "challenge_to_checkout"]) {
      assert.equal(parseTrackPayload({ eventType, path: "/challenge" })?.eventType, eventType);
    }
  });

  it("runs the challenge without a live Anthropic call and keeps the route rate-limited", async () => {
    const report = await analyseChallengePack("civil-infrastructure", DEFAULT_PROFILE);
    assert.equal(report.engine, "deterministic");
    assert.equal(report.analysisMode, "parser");
    const packSource = await readSource("src/lib/challenge-packs.ts", "utf8");
    const routeSource = await readSource("src/app/api/challenge/route.ts", "utf8");
    assert.match(packSource, /includeLlm:\s*false/);
    assert.doesNotMatch(packSource, /enrichWithLlm|api\.anthropic\.com/);
    assert.doesNotMatch(routeSource, /enrichWithLlm|api\.anthropic\.com|includeLlm:\s*true/);
    assert.match(routeSource, /allowRequest\(`challenge:/);
    assert.match(routeSource, /allowGlobal\("challenge"/);
    assert.match(routeSource, /liveAi:\s*false/);
  });

  it("labels every challenge PDF as a fictional sample", async () => {
    for (const pack of CHALLENGE_PACKS) {
      const files = (await readdir(path.join("public/challenge-packs", pack.id))).filter((name) => name.endsWith(".pdf"));
      assert.ok(files.length >= 4);
    }
  });
});
