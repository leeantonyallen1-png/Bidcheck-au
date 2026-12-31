import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isAutomatedCrawler, parseTrackPayload } from "../src/lib/analytics";

describe("Cookieless analytics validation", () => {
  it("accepts allowlisted events and clamps attribution fields", () => {
    const parsed = parseTrackPayload({
      eventType: "checkout_click",
      path: "/sample",
      plan: "single",
      utmSource: "linkedin",
      referrerHost: "www.linkedin.com",
    });
    assert.ok(parsed);
    assert.equal(parsed?.eventType, "checkout_click");
    assert.equal(parsed?.path, "/sample");
    assert.equal(parsed?.plan, "single");
  });

  it("rejects unknown events, unsafe paths, and crawler user agents", () => {
    assert.equal(parseTrackPayload({ eventType: "pricing_view", path: "/" })?.eventType, "pricing_view");
    assert.equal(parseTrackPayload({ eventType: "checkout_start", path: "/", plan: "monthly" }), null);
    assert.equal(parseTrackPayload({ eventType: "paid", path: "/server", plan: "single" }), null);
    assert.equal(parseTrackPayload({ eventType: "email_open", path: "/" }), null);
    assert.equal(parseTrackPayload({ eventType: "pageview", path: "https://evil.example" }), null);
    assert.equal(parseTrackPayload({ eventType: "pageview", path: `/${"a".repeat(220)}` }), null);
    assert.equal(isAutomatedCrawler("Mozilla/5.0 (compatible; Googlebot/2.1)"), true);
    assert.equal(isAutomatedCrawler("Mozilla/5.0"), false);
  });
});
