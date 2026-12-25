import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { clearSessionCookie, userFromRequest } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function DELETE(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to delete this account." }, { status: 401 });
  await query("DELETE FROM users WHERE id = $1", [user.id]);
  const response = NextResponse.json({ ok: true });
  response.headers.append("Set-Cookie", clearSessionCookie());
  return response;
}
