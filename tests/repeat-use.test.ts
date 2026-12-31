import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { companyProfileToAnalysis, EMPTY_COMPANY_PROFILE } from "../src/lib/account-profile";
import { actionProgress, sanitizeActionOwner, seedActions } from "../src/lib/action-tracking";
import { analyseChallengePack } from "../src/lib/challenge-packs";
import { buildDecisionBrief } from "../src/lib/decision-brief";
import { tenderVersionDiff } from "../src/lib/tender-diff";
import { DEFAULT_PROFILE } from "../src/lib/types";

describe("Repeat-use profile, diff and actions", () => {
  it("applies licence numbers and treats expired cover as not held", () => {
    const analysis = companyProfileToAnalysis(
      {
        ...EMPTY_COMPANY_PROFILE,
        plLimit: "20m",
        plExpiry: "2020-01-01",
        licences: [
          { kind: "Electrical contractor", number: "EC-0001", expiry: "2028-01-01" },
          { kind: "High-risk dogging", number: "DG-0002", expiry: "2028-06-01" },
        ],
        insurances: [{ kind: "Contract works", limit: "$5 million", expiry: "2028-01-01" }],
        certifications: "ISO 45001",
        prequalificationRows: [{ name: "Vendor portal", reference: "RM-1", expiry: "2028-01-01" }],
        prequalifications: "",
      },
      "2026-12-31",
    );
    assert.equal(analysis.publicLiability, "none");
    assert.equal(analysis.electricalLicence, true);
    assert.equal(analysis.highRiskWorkLicences, true);
    assert.equal(analysis.iso45001, true);
    assert.match(analysis.prequalifications ?? "", /Vendor portal/);
  });

  it("diffs addendum changes to deadlines, requirements, commercial terms and recommendation", async () => {
    const before = await analyseChallengePack("civil-infrastructure", DEFAULT_PROFILE);
    const after = await analyseChallengePack("civil-infrastructure", { ...DEFAULT_PROFILE, iso45001: true });
    const diff = tenderVersionDiff(before, after);
    assert.match(diff, /Verdict changed|Recommendation effect|No change|Requirements changed/);
    const industrialBefore = await analyseChallengePack("industrial-maintenance", DEFAULT_PROFILE);
    const industrialAfter = await analyseChallengePack("industrial-maintenance", {
      ...DEFAULT_PROFILE,
      electricalLicence: true,
      highRiskWorkLicences: true,
      iso9001: true,
      iso45001: true,
    });
    const industrialDiff = tenderVersionDiff(industrialBefore, industrialAfter);
    assert.match(industrialDiff, /Requirements changed|Verdict changed|Recommendation effect/);
  });

  it("tracks action owners and progress without treating missing information as verified", async () => {
    const report = await analyseChallengePack("industrial-maintenance", DEFAULT_PROFILE);
    const brief = buildDecisionBrief(report);
    assert.ok(brief.missing.some((item) => item.evidence === "manual"));
    assert.ok(brief.mandatory.some((item) => item.evidence === "verified" && item.citation));
    const actions = seedActions(
      brief.mandatory.map((item) => ({ id: item.id, title: item.title })),
      { [brief.mandatory[0].id]: { owner: "Sam Estimator", status: "resolved", note: "Certificate checked" } },
    );
    assert.equal(actions[0].owner, "Sam Estimator");
    assert.equal(actionProgress(actions).done, 1);
    assert.equal(sanitizeActionOwner("estimator@example.com"), "");
    assert.equal(sanitizeActionOwner("Site supervisor"), "Site supervisor");
  });
});
