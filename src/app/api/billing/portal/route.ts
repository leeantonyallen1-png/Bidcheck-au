import { NextResponse } from "next/server";
import {
  appOrigin,
  billingMode,
  entitlementForPaymentProof,
  getStripe,
  normalizeEmail,
  normalizePaymentConfirmation,
  readEntitlement,
  verifyLiveEntitlement,
} from "@/lib/billing";
import { allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }

  if (!allowRequest(`portal:${clientKey(request)}`, 8, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many billing portal attempts. Try again shortly." }, { status: 429 });
  }

  if (billingMode() === "demo") {
    return NextResponse.json({
      demo: true,
      message: "Subscription management opens here once Stripe checkout is connected.",
    });
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json({ error: "Billing is unavailable." }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { email?: string; confirmation?: string } | null;
  let entitlement = await verifyLiveEntitlement(readEntitlement(request.headers.get("cookie")));
  if (!entitlement?.customerId) {
    const email = normalizeEmail(body?.email ?? "");
    const confirmation = normalizePaymentConfirmation(body?.confirmation ?? "");
    if (!email || !confirmation) {
      return NextResponse.json(
        {
          error:
            "Open Manage Subscription from a verified paid session, or enter the checkout email and Stripe payment confirmation.",
        },
        { status: 400 },
      );
    }
    entitlement = await entitlementForPaymentProof(email, confirmation);
  }

  if (!entitlement?.customerId) {
    return NextResponse.json(
      { error: "No paid BidCheck AU access matched that email and payment confirmation." },
      { status: 404 },
    );
  }

  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: entitlement.customerId,
      return_url: `${appOrigin(request)}/#pricing`,
    });
    if (!session.url) {
      return NextResponse.json({ error: "Stripe did not return a billing portal URL." }, { status: 502 });
    }
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("BidCheck billing portal failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "The billing portal could not be opened." }, { status: 502 });
  }
}
