import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { estimateAnthropicCost } from "../src/lib/llm";
import { metricsEnabled, metricsTokenMatches, storeStripeEventsEnabled } from "../src/lib/metrics";
import { parseTrackPayload } from "../src/lib/analytics";

describe("Self-service ops and metrics", () => {
  it("keeps the metrics page disabled until ADMIN_METRICS_TOKEN is set", () => {
    const previous = process.env.ADMIN_METRICS_TOKEN;
    delete process.env.ADMIN_METRICS_TOKEN;
    assert.equal(metricsEnabled(), false);
    assert.equal(metricsTokenMatches("anything"), false);
    process.env.ADMIN_METRICS_TOKEN = "test-metrics-token";
    assert.equal(metricsEnabled(), true);
    assert.equal(metricsTokenMatches("test-metrics-token"), true);
    assert.equal(metricsTokenMatches("wrong"), false);
    if (previous === undefined) delete process.env.ADMIN_METRICS_TOKEN;
    else process.env.ADMIN_METRICS_TOKEN = previous;
  });

  it("keeps Stripe event storage off unless STORE_STRIPE_EVENTS is explicitly enabled", () => {
    const previous = process.env.STORE_STRIPE_EVENTS;
    delete process.env.STORE_STRIPE_EVENTS;
    assert.equal(storeStripeEventsEnabled(), false);
    process.env.STORE_STRIPE_EVENTS = "true";
    assert.equal(storeStripeEventsEnabled(), true);
    process.env.STORE_STRIPE_EVENTS = "false";
    assert.equal(storeStripeEventsEnabled(), false);
    if (previous === undefined) delete process.env.STORE_STRIPE_EVENTS;
    else process.env.STORE_STRIPE_EVENTS = previous;
  });

  it("estimates analysis cost from token counts and accepts support contact events", () => {
    assert.equal(estimateAnthropicCost(1_000_000, 1_000_000), 18);
    assert.equal(parseTrackPayload({ eventType: "support_contact", path: "/help" })?.eventType, "support_contact");
  });
});
