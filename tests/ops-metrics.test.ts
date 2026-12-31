import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { estimateAnthropicCost } from "../src/lib/llm";
import { metricsEnabled, metricsTokenMatches, storeStripeEventsEnabled } from "../src/lib/metrics";
import { parseTrackPayload } from "../src/lib/analytics";
import { STRIPE_METRICS_CACHE_MS, summariseStripeMetrics } from "../src/lib/stripe-metrics";
import { readFile } from "node:fs/promises";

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

  it("summarises live Stripe charges, invoices and subscriptions without storing them", () => {
    const now = 1_800_000_000;
    const summary = summariseStripeMetrics({
      nowSeconds: now,
      charges: [
        { paid: true, status: "succeeded", currency: "aud", amount: 7900, amount_refunded: 0, created: now - 86400 },
        { paid: true, status: "succeeded", currency: "aud", amount: 9900, amount_refunded: 0, created: now - 40 * 86400 },
        { paid: true, status: "succeeded", currency: "usd", amount: 7900, amount_refunded: 0, created: now - 86400 },
      ],
      invoices: [],
      subscriptions: [
        {
          status: "active",
          created: now - 10 * 86400,
          items: { data: [{ price: { currency: "aud", unit_amount: 9900 } }] },
        },
        {
          status: "canceled",
          created: now - 80 * 86400,
          canceled_at: now - 5 * 86400,
          items: { data: [{ price: { currency: "aud", unit_amount: 9900 } }] },
        },
      ],
    });
    assert.equal(summary.last30.revenueCents, 7900);
    assert.equal(summary.last90.revenueCents, 17800);
    assert.equal(summary.activeSubscriptions, 1);
    assert.equal(summary.last30.newSubscriptions, 1);
    assert.equal(summary.last90.newSubscriptions, 2);
    assert.equal(summary.last30.cancelledSubscriptions, 1);
    assert.equal(STRIPE_METRICS_CACHE_MS, 10 * 60 * 1000);
  });

  it("records support contacts as a count and timestamp only", async () => {
    const route = await readFile("src/app/api/support-contact/route.ts", "utf8");
    assert.match(route, /INSERT INTO support_contact_events \(created_at\)/);
    assert.doesNotMatch(route, /INSERT INTO support_contact_events \([^)]*(email|message|note)/i);
  });

  it("estimates analysis cost from token counts and accepts support contact events", () => {
    assert.equal(estimateAnthropicCost(1_000_000, 1_000_000), 18);
    assert.equal(parseTrackPayload({ eventType: "support_contact", path: "/help" })?.eventType, "support_contact");
  });
});
