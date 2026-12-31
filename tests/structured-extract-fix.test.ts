import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { closingFacts } from "../src/lib/report-facts";
import { updateLicenceRow } from "../src/lib/licence-rows";
import { profileForFreshAnalysis } from "../src/lib/profile-state";
import { buildStructuredAnthropicRequest, jsonObjectFrom, parseExtraction } from "../src/lib/structured-extract";
import { DEFAULT_PROFILE, type AnalysisReport } from "../src/lib/types";

describe("Structured extraction request and profile fixes", () => {
  it("builds a structured Anthropic request without a temperature field", () => {
    const payload = buildStructuredAnthropicRequest("Return JSON only.");
    const encoded = JSON.stringify(payload);
    assert.equal("temperature" in payload, false);
    assert.equal(encoded.includes("temperature"), false);
    assert.ok(payload.max_tokens >= 16000);
  });

  it("reads JSON after leading prose and markdown fences", () => {
    const raw = 'Here is the review.\n```json\n{"principal":"Northbank Civil Pty Ltd","mandatorySubmission":[],"preAward":[],"postAward":[],"missingDocuments":[],"dates":{},"evaluation":[],"commercialRisks":[],"returnables":[]}\n```';
    assert.equal(parseExtraction(raw)?.principal, "Northbank Civil Pty Ltd");
    assert.match(jsonObjectFrom(raw), /^\{/);
  });

  it("keeps licence name text intact while editing one field", () => {
    const rows = updateLicenceRow([{ name: "", jurisdiction: "" }], 0, { name: "Electrical contractor licence" });
    assert.equal(rows[0]?.name, "Electrical contractor licence");
    assert.equal(rows[0]?.jurisdiction, "");
  });

  it("counts days left from the profile assessment date", () => {
    const report = {
      assessmentDate: "2027-03-10",
      dates: [{ id: "closing", label: "Tender closing", value: "Thursday 18 March 2027", timezone: "AWST", mandatory: true, citation: null }],
      timezoneLabel: "AWST",
    } as unknown as AnalysisReport;
    assert.equal(closingFacts(report).daysLeft, 8);
  });

  it("starts a fresh analysis from the saved account profile or defaults", () => {
    const account = { ...DEFAULT_PROFILE, publicLiability: "20m" as const, abn: "51824753556" };
    const fresh = profileForFreshAnalysis(true, account);
    assert.equal(fresh.source, "account");
    assert.equal(fresh.profile.abn, "51824753556");
    const anonymous = profileForFreshAnalysis(false, null);
    assert.equal(anonymous.source, "default");
    assert.equal(anonymous.profile.abn, undefined);
  });
});
