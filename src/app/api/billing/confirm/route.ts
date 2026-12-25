import { NextResponse } from "next/server";
import {
  entitlementCookie,
  getStripe,
  paymentConfirmationDetails,
  verifyLiveEntitlement,
  normalizeEmail,
  type Entitlement,
  type PlanId,
} from "@/lib/billing";
import { allowRequest, clientKey } from "@/lib/rate-limit";
import { dbConfigured } from "@/lib/db";
import { createSession, sessionCookie, upsertUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!allowRequest(`confirm:${clientKey(request)}`, 20, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many confirmation attempts." }, { status: 429 });
  }

  const sessionId = new URL(request.url).searchParams.get("session_id")?.trim() ?? "";
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) {
    return NextResponse.json({ error: "Missing checkout session." }, { status: 400 });
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json({ error: "Stripe is not configured." }, { status: 503 });
  }

  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.payment_status !== "paid" && session.status !== "complete") {
    return NextResponse.json({ error: "Payment is not complete yet." }, { status: 402 });
  }

  const plan: PlanId = session.metadata?.plan === "monthly" || session.mode === "subscription" ? "monthly" : "single";
  const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
  const email = session.customer_details?.email || session.customer_email || undefined;
  const draft: Entitlement = {
    plan,
    credits: plan === "single" ? 1 : null,
    exp: Date.now() + (plan === "monthly" ? 32 : 14) * 24 * 60 * 60 * 1000,
    sid: session.id,
    customerId,
    email: email ?? undefined,
  };
  const entitlement = await verifyLiveEntitlement(draft);
  if (!entitlement) {
    return NextResponse.json({ error: "Paid access could not be confirmed." }, { status: 402 });
  }

  const confirmation = await paymentConfirmationDetails(session.id);
  const response = NextResponse.json({
    ok: true,
    plan: entitlement.plan,
    credits: entitlement.credits,
    confirmation,
  });
  response.headers.append("Set-Cookie", entitlementCookie(entitlement));
  const accountEmail = normalizeEmail(entitlement.email ?? "");
  if (accountEmail && dbConfigured()) {
    try {
      const user = await upsertUser(accountEmail, entitlement.customerId ?? null);
      const token = user ? await createSession(user.id) : null;
      if (token) response.headers.append("Set-Cookie", sessionCookie(token));
    } catch (error) {
      console.error("BidCheck account sign-in after checkout failed", error instanceof Error ? error.message : "unknown error");
    }
  }
  return response;
}
