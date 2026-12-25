import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { expiryLabel, expiryStatus } from "../src/lib/expiry";
import { hashLoginCode, loginCodeIsUsable, loginCodeMatches } from "../src/lib/login-code";
import { tenderVersionDiff } from "../src/lib/tender-diff";

describe("Priority 3 helpers", () => {
  it("flags expired and soon-to-expire insurance dates", () => {
    const now = new Date(2026, 11, 25);
    assert.equal(expiryStatus("2026-12-01", now), "expired");
    assert.equal(expiryLabel(expiryStatus("2026-12-01", now)), "EXPIRED");
    assert.equal(expiryStatus("2027-01-10", now), "expiring");
    assert.equal(expiryLabel(expiryStatus("2027-01-10", now)), "EXPIRING SOON");
    assert.equal(expiryStatus("2027-03-01", now), "ok");
    assert.equal(expiryStatus("", now), "unknown");
  });

  it("summarises tender version changes", () => {
    const diff = tenderVersionDiff(
      {
        verdict: "CONDITIONAL",
        score: 62,
        hardBlockers: [],
        missingDocuments: { references: ["Addendum 2"] },
        dates: [{ id: "closing", value: "Friday 19 February 2027" }],
      },
      {
        verdict: "NO-GO",
        score: 39,
        hardBlockerOverride: true,
        hardBlockers: ["Professional Indemnity $5 million"],
        missingDocuments: { references: [] },
        dates: [{ id: "closing", value: "Monday 22 February 2027" }],
      },
    );
    assert.match(diff, /Verdict changed/);
    assert.match(diff, /Score changed from 62\/100 to 39\/100/);
    assert.match(diff, /Closing date changed/);
    assert.match(diff, /Hard blockers changed/);
    assert.match(diff, /Missing documents changed/);
  });

  it("hashes and verifies single-use login codes", () => {
    const hash = hashLoginCode("042917");
    assert.equal(hash.length, 64);
    assert.equal(loginCodeMatches("042917", hash), true);
    assert.equal(loginCodeMatches("000000", hash), false);
    assert.equal(loginCodeIsUsable(new Date(Date.now() + 60_000), null), true);
    assert.equal(loginCodeIsUsable(new Date(Date.now() - 60_000), null), false);
    assert.equal(loginCodeIsUsable(new Date(Date.now() + 60_000), new Date()), false);
  });
});
