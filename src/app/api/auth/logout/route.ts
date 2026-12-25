import { NextResponse } from "next/server";
import { clearSessionCookie, revokeSession } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  await revokeSession(request).catch(() => undefined);
  const response = NextResponse.json({ ok: true });
  response.headers.append("Set-Cookie", clearSessionCookie());
  return response;
}
