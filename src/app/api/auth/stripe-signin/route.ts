import { NextResponse } from "next/server";
import { dbConfigured } from "@/lib/db";
import {
  billingMode,
  entitlementCookie,
  entitlementForPaymentProof,
  normalizeEmail,
  normalizePaymentConfirmation,
} from "@/lib/billing";
import { createSession, sessionCookie, upsertUser } from "@/lib/auth";
import { allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  if (!allowRequest(`auth-stripe:${clientKey(request)}`, 8, 15 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many sign-in attempts. Try again shortly." }, { status: 429 });
  }
  if (!dbConfigured()) {
    return NextResponse.json({ error: "Account storage is not connected on this environment." }, { status: 503 });
  }
  if (billingMode() === "demo") {
    return NextResponse.json({ error: "Stripe sign-in is available once checkout is connected." }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { email?: string; confirmation?: string } | null;
  const email = normalizeEmail(body?.email ?? "");
  const confirmation = normalizePaymentConfirmation(body?.confirmation ?? "");
  if (!email || !confirmation) {
    return NextResponse.json({ error: "Enter the checkout email and the Stripe receipt or payment reference." }, { status: 400 });
  }

  const entitlement = await entitlementForPaymentProof(email, confirmation);
  if (!entitlement) {
    return NextResponse.json({ error: "No paid BidCheck AU access matched that email and payment reference." }, { status: 404 });
  }
  const user = await upsertUser(email, entitlement.customerId ?? null);
  if (!user) return NextResponse.json({ error: "Account storage is not connected on this environment." }, { status: 503 });
  const token = await createSession(user.id);
  if (!token) return NextResponse.json({ error: "Could not start a session." }, { status: 500 });

  const response = NextResponse.json({ ok: true, email: user.email, plan: entitlement.plan });
  response.headers.append("Set-Cookie", sessionCookie(token));
  response.headers.append("Set-Cookie", entitlementCookie(entitlement));
  return response;
}
