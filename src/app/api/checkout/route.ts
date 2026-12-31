import { NextResponse } from "next/server";
import { appOrigin, billingMode, getStripe, type PlanId } from "@/lib/billing";
import { allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";
import { recordAnonymousEvent } from "@/lib/anonymous-events";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }

  if (!allowRequest(`checkout:${clientKey(request)}`, 8, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many checkout attempts. Try again shortly." }, { status: 429 });
  }

  const body = (await request.json().catch(() => null)) as { plan?: PlanId } | null;
  const plan = body?.plan === "monthly" ? "monthly" : body?.plan === "single" ? "single" : null;
  if (!plan) {
    return NextResponse.json({ error: "Choose the A$79 tender or A$99 monthly plan." }, { status: 400 });
  }

  if (billingMode() === "demo") {
    return NextResponse.json({
      demo: true,
      message: "Checkout is not connected yet. You can still run full analyses on this preview.",
    });
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json({ error: "Billing is unavailable." }, { status: 503 });
  }

  const origin = appOrigin(request);
  const session = await stripe.checkout.sessions.create({
    mode: plan === "monthly" ? "subscription" : "payment",
    success_url: `${origin}/billing/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/billing/cancel`,
    billing_address_collection: "auto",
    adaptive_pricing: { enabled: false },
    allow_promotion_codes: true,
    customer_creation: plan === "single" ? "always" : undefined,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "aud",
          unit_amount: plan === "monthly" ? 9900 : 7900,
          product_data: {
            name: plan === "monthly" ? "BidCheck AU unlimited tenders" : "BidCheck AU single tender",
            description:
              plan === "monthly"
                ? "Unlimited RFT analyses for one month. AUD · No GST charged"
                : "One uploaded RFT analysis. AUD · No GST charged",
          },
          ...(plan === "monthly" ? { recurring: { interval: "month" } } : {}),
        },
      },
    ],
    metadata: { plan },
  });

  if (!session.url) {
    return NextResponse.json({ error: "Stripe did not return a checkout URL." }, { status: 502 });
  }
  await recordAnonymousEvent({
    eventType: "checkout_start",
    plan,
    amountCents: plan === "monthly" ? 9900 : 7900,
  });
  return NextResponse.json({ url: session.url });
}
