import { NextResponse } from "next/server";
import { dbConfigured, query } from "@/lib/db";
import { normalizeEmail } from "@/lib/billing";
import { createSession, sessionCookie, upsertUser } from "@/lib/auth";
import { loginCodeIsUsable, loginCodeMatches } from "@/lib/login-code";
import { allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  if (!allowRequest(`auth-verify:${clientKey(request)}`, 10, 15 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many sign-in attempts. Try again shortly." }, { status: 429 });
  }
  if (!dbConfigured()) {
    return NextResponse.json({ error: "Account storage is not connected on this environment." }, { status: 503 });
  }

  const body = (await request.json().catch(() => null)) as { email?: string; code?: string } | null;
  const email = normalizeEmail(body?.email ?? "");
  const code = body?.code?.trim() ?? "";
  if (!email || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "Enter the email and the 6-digit code." }, { status: 400 });
  }

  const rows = await query<{ id: string; code_hash: string; expires_at: Date; used_at: Date | null }>(
    "SELECT id, code_hash, expires_at, used_at FROM login_codes WHERE email = $1 ORDER BY created_at DESC LIMIT 5",
    [email],
  );
  const match = rows?.rows.find(
    (row) => loginCodeMatches(code, row.code_hash) && loginCodeIsUsable(new Date(row.expires_at), row.used_at),
  );
  if (!match) return NextResponse.json({ error: "That code is invalid or has expired." }, { status: 401 });

  await query("UPDATE login_codes SET used_at = NOW() WHERE id = $1", [match.id]);
  const user = await upsertUser(email);
  if (!user) return NextResponse.json({ error: "Account storage is not connected on this environment." }, { status: 503 });
  const token = await createSession(user.id);
  if (!token) return NextResponse.json({ error: "Could not start a session." }, { status: 500 });

  const response = NextResponse.json({ ok: true, email: user.email });
  response.headers.append("Set-Cookie", sessionCookie(token));
  return response;
}
