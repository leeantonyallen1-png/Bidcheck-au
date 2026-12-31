import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { parseTrackPayload } from "../src/lib/analytics";
import { isChallengePackId } from "../src/lib/challenge-catalog";
import { planFromAmount } from "../src/lib/anonymous-events";

describe("Anonymous funnel instrumentation", () => {
  it("accepts challenge packs from deep links and keeps server payment events off the public tracker", () => {
    assert.equal(isChallengePackId("civil-infrastructure"), true);
    assert.equal(isChallengePackId("mining-services"), true);
    assert.equal(isChallengePackId("industrial-maintenance"), true);
    assert.equal(isChallengePackId("not-a-pack"), false);
    assert.equal(parseTrackPayload({ eventType: "challenge_start", path: "/challenge" })?.eventType, "challenge_start");
    assert.equal(parseTrackPayload({ eventType: "challenge_to_checkout", path: "/report" })?.eventType, "challenge_to_checkout");
    assert.equal(parseTrackPayload({ eventType: "checkout_start", path: "/" }), null);
    assert.equal(parseTrackPayload({ eventType: "paid", path: "/server" }), null);
    assert.equal(planFromAmount(7900), "single");
    assert.equal(planFromAmount(9900), "monthly");
  });

  it("records checkout_start only after a Stripe session is created and keeps Stripe as the revenue source", async () => {
    const checkout = await readFile("src/app/api/checkout/route.ts", "utf8");
    const metrics = await readFile("src/app/metrics/page.tsx", "utf8");
    const webhook = await readFile("src/app/api/stripe/webhook/route.ts", "utf8");
    const challenge = await readFile("src/components/challenge-app.tsx", "utf8");
    assert.match(checkout, /recordAnonymousEvent/);
    assert.match(checkout, /checkout_start/);
    assert.doesNotMatch(checkout, /utm_/);
    assert.match(webhook, /eventType: "paid"/);
    assert.match(webhook, /subscription_cancelled/);
    assert.doesNotMatch(webhook, /customer_email|customer_details/);
    assert.match(metrics, /Stripe revenue/);
    assert.match(metrics, /Anonymous paid events/);
    assert.match(challenge, /markChallengeStarted/);
    assert.match(challenge, /initialPack/);
  });
});
