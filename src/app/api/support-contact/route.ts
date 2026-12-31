import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  if (!allowRequest(`support:${clientKey(request)}`, 8, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many support requests. Try again shortly." }, { status: 429 });
  }

  // Persist a timestamp only. The request body is discarded.
  await request.body?.cancel().catch(() => undefined);
  try {
    await query(`INSERT INTO support_contact_events (created_at) VALUES (NOW())`);
  } catch {
    return NextResponse.json({ ok: true, stored: false });
  }
  return NextResponse.json({ ok: true, stored: true });
}
