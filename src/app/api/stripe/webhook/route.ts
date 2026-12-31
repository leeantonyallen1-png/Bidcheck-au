import { NextResponse } from "next/server";
import { getStripe } from "@/lib/billing";
import { query } from "@/lib/db";
import { storeStripeEventsEnabled } from "@/lib/metrics";
import { planFromAmount, recordAnonymousEvent } from "@/lib/anonymous-events";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!stripe || !secret) {
    return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing Stripe signature." }, { status: 400 });
  }

  const payload = await request.text();
  let event;
  try {
    event = stripe.webhooks.constructEvent(payload, signature, secret);
  } catch {
    return NextResponse.json({ error: "Invalid Stripe signature." }, { status: 400 });
  }

  await recordWebhookFunnelEvent(event.type, event.data.object as unknown as Record<string, unknown>);

  if (storeStripeEventsEnabled()) {
    const object = event.data.object as {
      amount_total?: number | null;
      amount_paid?: number | null;
      currency?: string | null;
      customer?: string | { id?: string } | null;
      status?: string | null;
    };
    const customer = typeof object.customer === "string" ? object.customer : object.customer?.id ?? null;
    try {
      await query(
        `INSERT INTO stripe_events (event_id, event_type, amount_cents, currency, customer_id, subscription_status)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (event_id) DO NOTHING`,
        [
          event.id,
          event.type,
          object.amount_total ?? object.amount_paid ?? null,
          object.currency ?? null,
          customer,
          object.status ?? null,
        ],
      );
    } catch {
      // Acknowledging the webhook matters more than metrics storage.
    }
  }

  return NextResponse.json({ received: true });
}

async function recordWebhookFunnelEvent(type: string, object: Record<string, unknown>): Promise<void> {
  const amount =
    typeof object.amount_total === "number"
      ? object.amount_total
      : typeof object.amount_paid === "number"
        ? object.amount_paid
        : typeof object.amount_refunded === "number"
          ? object.amount_refunded
          : typeof object.amount === "number"
            ? object.amount
            : null;
  const metadata = object.metadata && typeof object.metadata === "object" ? (object.metadata as { plan?: string }) : null;
  const plan = metadata?.plan === "monthly" || metadata?.plan === "single" ? metadata.plan : planFromAmount(amount);
  if (type === "checkout.session.completed" || type === "invoice.paid") {
    await recordAnonymousEvent({ eventType: "paid", plan, amountCents: amount });
    return;
  }
  if (type === "charge.refunded" || type === "refund.created") {
    await recordAnonymousEvent({ eventType: "refunded", plan, amountCents: amount });
    return;
  }
  if (type === "customer.subscription.deleted") {
    await recordAnonymousEvent({ eventType: "subscription_cancelled", plan: plan ?? "monthly", amountCents: amount });
  }
}
