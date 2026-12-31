import { getStripe } from "./billing";

export const BIDCHECK_SINGLE_CENTS = 7900;
export const BIDCHECK_MONTHLY_CENTS = 9900;
export const STRIPE_METRICS_CACHE_MS = 10 * 60 * 1000;

export type StripeWindowMetrics = {
  revenueCents: number;
  newSubscriptions: number;
  cancelledSubscriptions: number;
};

export type StripeLiveMetrics = {
  available: boolean;
  reason?: string;
  cachedAt: string | null;
  activeSubscriptions: number;
  last30: StripeWindowMetrics;
  last90: StripeWindowMetrics;
};

type ChargeLike = {
  paid?: boolean | null;
  status?: string | null;
  currency?: string | null;
  amount?: number | null;
  amount_refunded?: number | null;
  created?: number | null;
};

type InvoiceLike = {
  status?: string | null;
  currency?: string | null;
  amount_paid?: number | null;
  created?: number | null;
};

type SubscriptionLike = {
  status?: string | null;
  currency?: string | null;
  created?: number | null;
  canceled_at?: number | null;
  ended_at?: number | null;
  items?: { data?: Array<{ price?: { currency?: string | null; unit_amount?: number | null } | null }> };
};

let cache: { expiresAt: number; value: StripeLiveMetrics } | null = null;

export function clearStripeMetricsCache(): void {
  cache = null;
}

export function isBidCheckCharge(charge: ChargeLike): boolean {
  const amount = charge.amount ?? 0;
  return (
    charge.currency?.toLowerCase() === "aud" &&
    (amount === BIDCHECK_SINGLE_CENTS || amount === BIDCHECK_MONTHLY_CENTS) &&
    charge.paid === true &&
    charge.status === "succeeded"
  );
}

export function isBidCheckInvoice(invoice: InvoiceLike): boolean {
  const amount = invoice.amount_paid ?? 0;
  return (
    invoice.currency?.toLowerCase() === "aud" &&
    invoice.status === "paid" &&
    (amount === BIDCHECK_SINGLE_CENTS || amount === BIDCHECK_MONTHLY_CENTS)
  );
}

export function isBidCheckSubscription(subscription: SubscriptionLike): boolean {
  const price = subscription.items?.data?.[0]?.price;
  const currency = (price?.currency ?? subscription.currency ?? "").toLowerCase();
  return currency === "aud" && price?.unit_amount === BIDCHECK_MONTHLY_CENTS;
}

export function summariseStripeMetrics(input: {
  nowSeconds: number;
  charges: ChargeLike[];
  invoices: InvoiceLike[];
  subscriptions: SubscriptionLike[];
}): Omit<StripeLiveMetrics, "available" | "reason" | "cachedAt"> {
  return {
    activeSubscriptions: input.subscriptions.filter(
      (subscription) => isBidCheckSubscription(subscription) && subscription.status === "active",
    ).length,
    last30: windowMetrics(input, input.nowSeconds - 30 * 86400),
    last90: windowMetrics(input, input.nowSeconds - 90 * 86400),
  };
}

export async function loadStripeLiveMetrics(now = Date.now()): Promise<StripeLiveMetrics> {
  if (cache && cache.expiresAt > now) return cache.value;
  const stripe = getStripe();
  if (!stripe) {
    return emptyStripeMetrics("Stripe is not configured.");
  }
  try {
    const since = Math.floor(now / 1000) - 90 * 86400;
    const [charges, invoices, subscriptions] = await Promise.all([
      listAll(stripe.charges, { created: { gte: since } }),
      listAll(stripe.invoices, { created: { gte: since } }),
      listAll(stripe.subscriptions, { status: "all" }),
    ]);
    const summary = summariseStripeMetrics({
      nowSeconds: Math.floor(now / 1000),
      charges,
      invoices,
      subscriptions,
    });
    const value: StripeLiveMetrics = {
      available: true,
      cachedAt: new Date(now).toISOString(),
      ...summary,
    };
    cache = { expiresAt: now + STRIPE_METRICS_CACHE_MS, value };
    return value;
  } catch {
    return emptyStripeMetrics("Stripe metrics could not be loaded.");
  }
}

function windowMetrics(
  input: { charges: ChargeLike[]; invoices: InvoiceLike[]; subscriptions: SubscriptionLike[] },
  since: number,
): StripeWindowMetrics {
  const chargeRevenue = input.charges
    .filter((charge) => isBidCheckCharge(charge) && (charge.created ?? 0) >= since)
    .reduce((sum, charge) => sum + Math.max(0, (charge.amount ?? 0) - (charge.amount_refunded ?? 0)), 0);
  const invoiceRevenue = input.invoices
    .filter((invoice) => isBidCheckInvoice(invoice) && (invoice.created ?? 0) >= since)
    .reduce((sum, invoice) => sum + (invoice.amount_paid ?? 0), 0);
  return {
    revenueCents: chargeRevenue > 0 ? chargeRevenue : invoiceRevenue,
    newSubscriptions: input.subscriptions.filter(
      (subscription) => isBidCheckSubscription(subscription) && (subscription.created ?? 0) >= since,
    ).length,
    cancelledSubscriptions: input.subscriptions.filter((subscription) => {
      if (!isBidCheckSubscription(subscription)) return false;
      const cancelledAt = subscription.canceled_at ?? subscription.ended_at ?? 0;
      return subscription.status === "canceled" && cancelledAt >= since;
    }).length,
  };
}

async function listAll<T>(
  resource: { list: (params: Record<string, unknown>) => Promise<{ data: T[]; has_more: boolean }> },
  params: Record<string, unknown>,
): Promise<T[]> {
  const rows: T[] = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const result = await resource.list({
      ...params,
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    rows.push(...result.data);
    if (!result.has_more || result.data.length === 0) break;
    const last = result.data[result.data.length - 1] as { id?: string };
    if (!last.id) break;
    startingAfter = last.id;
  }
  return rows;
}

function emptyStripeMetrics(reason: string): StripeLiveMetrics {
  const empty = { revenueCents: 0, newSubscriptions: 0, cancelledSubscriptions: 0 };
  return {
    available: false,
    reason,
    cachedAt: null,
    activeSubscriptions: 0,
    last30: empty,
    last90: empty,
  };
}
