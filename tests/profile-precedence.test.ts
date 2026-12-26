import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyseSample } from "../src/lib/analyse";
import { resolveActiveProfile } from "../src/lib/profile-state";
import { DEFAULT_PROFILE, type CompanyProfile } from "../src/lib/types";

const ACCOUNT: CompanyProfile = {
  ...DEFAULT_PROFILE,
  publicLiability: "20m",
  professionalIndemnity: "none",
  workersComp: true,
};

const UNINSURED: CompanyProfile = {
  ...DEFAULT_PROFILE,
  publicLiability: "none",
  professionalIndemnity: "none",
  workersComp: false,
};

describe("Profile precedence", () => {
  it("uses a local device profile for an anonymous uninsured edit", async () => {
    const resolved = resolveActiveProfile({
      signedIn: false,
      sessionOverride: false,
      localEdited: true,
      localProfile: UNINSURED,
      accountProfile: null,
    });
    assert.equal(resolved.source, "local");
    assert.equal(resolved.profile.publicLiability, "none");
    assert.equal(resolved.profile.workersComp, false);
    const report = await analyseSample(resolved.profile);
    assert.equal(report.verdict, "NO-GO");
    assert.equal(report.score, 14);
    assert.match(report.reasons.join("\n"), /commercial\/statutory/i);
  });

  it("uses the saved account profile when signed in with no session override", async () => {
    const resolved = resolveActiveProfile({
      signedIn: true,
      sessionOverride: false,
      localEdited: true,
      localProfile: UNINSURED,
      accountProfile: ACCOUNT,
    });
    assert.equal(resolved.source, "account");
    assert.equal(resolved.profile.publicLiability, "20m");
    assert.equal(resolved.profile.workersComp, true);
    const report = await analyseSample(resolved.profile);
    assert.equal(report.verdict, "CONDITIONAL");
    assert.equal(report.score, 45);
  });

  it("keeps a signed-in session override ahead of account hydration", async () => {
    const resolved = resolveActiveProfile({
      signedIn: true,
      sessionOverride: true,
      localEdited: true,
      localProfile: UNINSURED,
      accountProfile: ACCOUNT,
    });
    assert.equal(resolved.source, "session");
    assert.equal(resolved.profile.publicLiability, "none");
    assert.equal(resolved.profile.professionalIndemnity, "none");
    assert.equal(resolved.profile.workersComp, false);
    const report = await analyseSample(resolved.profile);
    assert.equal(report.verdict, "NO-GO");
    assert.equal(report.score, 14);
  });

  it("restores the account profile after the session override is cleared", async () => {
    const resolved = resolveActiveProfile({
      signedIn: true,
      sessionOverride: false,
      localEdited: true,
      localProfile: UNINSURED,
      accountProfile: ACCOUNT,
    });
    assert.equal(resolved.source, "account");
    const report = await analyseSample(resolved.profile);
    assert.equal(report.score, 45);
    assert.equal(report.verdict, "CONDITIONAL");
  });
});
