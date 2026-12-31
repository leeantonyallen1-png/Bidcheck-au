import { NextResponse } from "next/server";
import { getStripe } from "@/lib/billing";
import { query } from "@/lib/db";
import { storeStripeEventsEnabled } from "@/lib/metrics";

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
