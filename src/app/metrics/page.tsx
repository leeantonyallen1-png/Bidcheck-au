import { loadMetrics, metricsEnabled, metricsTokenMatches } from "@/lib/metrics";
import { loadStripeLiveMetrics } from "@/lib/stripe-metrics";

export const dynamic = "force-dynamic";

export default async function MetricsPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  if (!metricsEnabled()) {
    return (
      <main className="wrap legal">
        <h1>Metrics disabled</h1>
        <p>Set ADMIN_METRICS_TOKEN to enable this page.</p>
      </main>
    );
  }
  const params = await searchParams;
  if (!metricsTokenMatches(params.token ?? null)) {
    return (
      <main className="wrap legal">
        <h1>Metrics</h1>
        <p>This page needs the admin metrics token.</p>
      </main>
    );
  }
  const metrics = await loadMetrics();
  const stripe = await loadStripeLiveMetrics();
  return (
    <main className="wrap legal">
      <h1>BidCheck metrics</h1>
      <ul>
        <li>Demo completion rate: {(metrics.demoCompletionRate * 100).toFixed(1)}%</li>
        <li>Challenge to checkout: {metrics.challengeToCheckout}</li>
        <li>Checkout starts: {metrics.checkoutStarts}</li>
        <li>Anonymous paid events: {metrics.paidEvents}</li>
        <li>Anonymous refund events: {metrics.refundedEvents}</li>
        <li>Anonymous subscription cancellations: {metrics.cancelledSubscriptionEvents}</li>
        <li>Paid scans: {metrics.paidScans}</li>
        <li>Checkout signals already recorded: {metrics.paidConversionSignals}</li>
        <li>
          Stripe revenue, last 30 days:{" "}
          {stripe.available ? `A$${(stripe.last30.revenueCents / 100).toFixed(2)}` : stripe.reason}
        </li>
        <li>
          Stripe revenue, last 90 days:{" "}
          {stripe.available ? `A$${(stripe.last90.revenueCents / 100).toFixed(2)}` : stripe.reason}
        </li>
        <li>Active BidCheck subscriptions: {stripe.available ? stripe.activeSubscriptions : stripe.reason}</li>
        <li>New subscriptions, last 30 days: {stripe.available ? stripe.last30.newSubscriptions : stripe.reason}</li>
        <li>New subscriptions, last 90 days: {stripe.available ? stripe.last90.newSubscriptions : stripe.reason}</li>
        <li>
          Cancelled subscriptions, last 30 days: {stripe.available ? stripe.last30.cancelledSubscriptions : stripe.reason}
        </li>
        <li>
          Cancelled subscriptions, last 90 days: {stripe.available ? stripe.last90.cancelledSubscriptions : stripe.reason}
        </li>
        <li>Accounts with saved tenders: {metrics.accountsWithSavedTenders}</li>
        <li>Saved tenders: {metrics.savedTenders}</li>
        <li>Saved tender versions: {metrics.savedVersions}</li>
        <li>Logged AI scans: {metrics.analysisScansLogged}</li>
        <li>Input tokens: {metrics.inputTokens}</li>
        <li>Output tokens: {metrics.outputTokens}</li>
        <li>Estimated analysis cost: US${metrics.estimatedCostUsd.toFixed(4)}</li>
        <li>Support contacts: {metrics.supportContacts}</li>
      </ul>
      <p>Stripe figures are read live from the Stripe API for BidCheck A$79 and A$99 prices and cached in memory for at most 10 minutes. They are not stored.</p>
      <p>Estimated cost uses US$3 per million input tokens and US$15 per million output tokens. It is not a Stripe or Anthropic invoice.</p>
    </main>
  );
}
