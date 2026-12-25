import { NextResponse } from "next/server";
import { dbConfigured, query } from "@/lib/db";
import { normalizeEmail } from "@/lib/billing";
import { generateLoginCode, hashLoginCode, loginCodeExpiry } from "@/lib/login-code";
import { allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  if (!allowRequest(`auth-code:${clientKey(request)}`, 6, 15 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many sign-in codes requested. Try again shortly." }, { status: 429 });
  }
  if (!dbConfigured()) {
    return NextResponse.json({ error: "Account storage is not connected on this environment." }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { email?: string } | null;
  const email = normalizeEmail(body?.email ?? "");
  if (!email) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });

  if (!process.env.RESEND_API_KEY?.trim()) {
    return NextResponse.json(
      {
        error:
          "Email codes are not configured yet. Paying customers can sign in instantly with the Stripe checkout email and receipt or payment reference.",
      },
      { status: 503 },
    );
  }

  const code = generateLoginCode();
  await query(
    "INSERT INTO login_codes (id, email, code_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, NOW())",
    [crypto.randomUUID(), email, hashLoginCode(code), loginCodeExpiry().toISOString()],
  );

  const sent = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: "BidCheck AU <hello@bidcheck.au>",
      to: [email],
      subject: "Your BidCheck AU sign-in code",
      text: `Your BidCheck AU sign-in code is ${code}. It expires in 15 minutes and can be used once.`,
    }),
  });
  if (!sent.ok) {
    return NextResponse.json({ error: "The sign-in email could not be sent. Use Stripe receipt sign-in instead." }, { status: 502 });
  }
  return NextResponse.json({ ok: true, message: "Check your email for a 6-digit sign-in code. It expires in 15 minutes." });
}
