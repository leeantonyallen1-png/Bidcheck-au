import { loadMetrics, metricsEnabled, metricsTokenMatches } from "@/lib/metrics";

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
  return (
    <main className="wrap legal">
      <h1>BidCheck metrics</h1>
      <ul>
        <li>Demo completion rate: {(metrics.demoCompletionRate * 100).toFixed(1)}%</li>
        <li>Challenge to checkout: {metrics.challengeToCheckout}</li>
        <li>Checkout starts: {metrics.checkoutStarts}</li>
        <li>
          Revenue from stored Stripe events:{" "}
          {metrics.paidEvents == null ? "disabled until approved" : `A$${(metrics.paidEvents / 100).toFixed(2)}`}
        </li>
        <li>Checkout signals already recorded: {metrics.paidConversionSignals}</li>
        <li>Accounts with saved tenders: {metrics.accountsWithSavedTenders}</li>
        <li>Saved tenders: {metrics.savedTenders}</li>
        <li>Saved tender versions: {metrics.savedVersions}</li>
        <li>
          Cancelled subscriptions:{" "}
          {metrics.cancelledSubscriptions == null ? "disabled until approved" : metrics.cancelledSubscriptions}
        </li>
        <li>Logged AI scans: {metrics.analysisScansLogged}</li>
        <li>Input tokens: {metrics.inputTokens}</li>
        <li>Output tokens: {metrics.outputTokens}</li>
        <li>Estimated analysis cost: US${metrics.estimatedCostUsd.toFixed(4)}</li>
        <li>Support contacts: {metrics.supportContacts}</li>
      </ul>
      <p>Estimated cost uses US$3 per million input tokens and US$15 per million output tokens. It is not a Stripe or Anthropic invoice.</p>
    </main>
  );
}
