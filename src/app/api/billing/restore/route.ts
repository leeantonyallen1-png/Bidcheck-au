import { NextResponse } from "next/server";
import {
  billingMode,
  entitlementCookie,
  entitlementForPaymentProof,
  normalizeEmail,
  normalizePaymentConfirmation,
} from "@/lib/billing";
import { allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }

  if (!allowRequest(`restore:${clientKey(request)}`, 6, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many restore attempts. Try again shortly." }, { status: 429 });
  }

  if (billingMode() === "demo") {
    return NextResponse.json({
      demo: true,
      message: "Analyses are already unlocked on this device while checkout is in preview.",
    });
  }

  const body = (await request.json().catch(() => null)) as { email?: string; confirmation?: string } | null;
  const email = normalizeEmail(body?.email ?? "");
  const confirmation = normalizePaymentConfirmation(body?.confirmation ?? "");
  if (!email || !confirmation) {
    return NextResponse.json(
      { error: "Enter the checkout email and the Stripe payment confirmation from the original purchase." },
      { status: 400 },
    );
  }

  try {
    const entitlement = await entitlementForPaymentProof(email, confirmation);
    if (!entitlement) {
      return NextResponse.json(
        { error: "No paid BidCheck AU access matched that email and payment confirmation." },
        { status: 404 },
      );
    }
    const response = NextResponse.json({
      ok: true,
      plan: entitlement.plan,
      credits: entitlement.credits,
    });
    response.headers.append("Set-Cookie", entitlementCookie(entitlement));
    return response;
  } catch (error) {
    console.error("BidCheck restore lookup failed", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Access could not be restored right now." }, { status: 502 });
  }
}
