import { dbConfigured, query } from "./db";

export type AnonymousServerEvent = {
  eventType: "paid" | "refunded" | "subscription_cancelled" | "paid_scan" | "checkout_start";
  plan?: string | null;
  amountCents?: number | null;
};

export async function recordAnonymousEvent(event: AnonymousServerEvent): Promise<void> {
  if (!dbConfigured()) return;
  try {
    await query(
      `INSERT INTO analytics_events (event_type, path, plan, amount_cents)
       VALUES ($1, $2, $3, $4)`,
      [event.eventType, "/server", event.plan ?? null, event.amountCents ?? null],
    );
  } catch {
    // Anonymous funnel logging must not fail billing or analysis.
  }
}

export function planFromAmount(amountCents: number | null | undefined): string | null {
  if (amountCents === 7900) return "single";
  if (amountCents === 9900) return "monthly";
  return null;
}
