import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("Checkout currency", () => {
  it("creates AUD Checkout Sessions with adaptive pricing disabled", () => {
    const source = readFileSync(new URL("../src/app/api/checkout/route.ts", import.meta.url), "utf8");
    assert.match(source, /currency:\s*"aud"/);
    assert.match(source, /adaptive_pricing:\s*\{\s*enabled:\s*false\s*\}/);
    assert.match(source, /unit_amount:\s*plan === "monthly" \? 9900 : 7900/);
  });
});
