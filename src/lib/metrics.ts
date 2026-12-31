import { query } from "./db";

export function metricsEnabled(): boolean {
  return Boolean(process.env.ADMIN_METRICS_TOKEN?.trim());
}

export function storeStripeEventsEnabled(): boolean {
  const value = process.env.STORE_STRIPE_EVENTS?.trim().toLowerCase();
  return value === "1" || value === "true";
}

export function metricsTokenMatches(candidate: string | null): boolean {
  const expected = process.env.ADMIN_METRICS_TOKEN?.trim();
  if (!expected || !candidate) return false;
  return candidate === expected;
}

export async function loadMetrics() {
  const events = await query<{ event_type: string; count: string }>(
    `SELECT event_type, COUNT(*)::text AS count FROM analytics_events GROUP BY event_type`,
  );
  const counts = Object.fromEntries((events?.rows ?? []).map((row) => [row.event_type, Number(row.count)]));
  const usage = await query<{ scans: string; input_tokens: string; output_tokens: string; cost: string }>(
    `SELECT COUNT(*)::text AS scans, COALESCE(SUM(input_tokens),0)::text AS input_tokens,
            COALESCE(SUM(output_tokens),0)::text AS output_tokens, COALESCE(SUM(estimated_cost_usd),0)::text AS cost
     FROM analysis_usage`,
  );
  const stripeEventsStored = storeStripeEventsEnabled();
  const revenue = stripeEventsStored
    ? await query<{ cents: string }>(
        `SELECT COALESCE(SUM(amount_cents),0)::text AS cents FROM stripe_events
         WHERE event_type IN ('checkout.session.completed', 'invoice.paid')`,
      )
    : null;
  const churn = stripeEventsStored
    ? await query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM stripe_events
         WHERE event_type = 'customer.subscription.deleted'
            OR (event_type = 'customer.subscription.updated' AND subscription_status = 'canceled')`,
      )
    : null;
  const repeat = await query<{ accounts: string; tenders: string; versions: string }>(
    `SELECT COUNT(DISTINCT user_id)::text AS accounts, COUNT(*)::text AS tenders,
            COALESCE(SUM(latest_version),0)::text AS versions
     FROM tenders`,
  );
  const supportRows = await query<{ count: string }>(`SELECT COUNT(*)::text AS count FROM support_contact_events`);
  const starts = counts.challenge_start ?? 0;
  const completes = counts.challenge_complete ?? 0;
  return {
    demoCompletionRate: starts ? completes / starts : 0,
    challengeToCheckout: counts.challenge_to_checkout ?? 0,
    checkoutStarts: counts.checkout_start ?? 0,
    stripeEventsStored,
    storedStripeRevenueCents: stripeEventsStored ? Number(revenue?.rows[0]?.cents ?? 0) : null,
    paidConversionSignals: (counts.checkout_start ?? 0) + (counts.checkout_click ?? 0),
    accountsWithSavedTenders: Number(repeat?.rows[0]?.accounts ?? 0),
    savedTenders: Number(repeat?.rows[0]?.tenders ?? 0),
    savedVersions: Number(repeat?.rows[0]?.versions ?? 0),
    cancelledSubscriptions: stripeEventsStored ? Number(churn?.rows[0]?.count ?? 0) : null,
    analysisScansLogged: Number(usage?.rows[0]?.scans ?? 0),
    inputTokens: Number(usage?.rows[0]?.input_tokens ?? 0),
    outputTokens: Number(usage?.rows[0]?.output_tokens ?? 0),
    estimatedCostUsd: Number(usage?.rows[0]?.cost ?? 0),
    supportContacts: Number(supportRows?.rows[0]?.count ?? 0) + (counts.support_contact ?? 0),
    paidEvents: counts.paid ?? 0,
    refundedEvents: counts.refunded ?? 0,
    cancelledSubscriptionEvents: counts.subscription_cancelled ?? 0,
    paidScans: counts.paid_scan ?? 0,
    eventCounts: counts,
  };
}
