import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { userFromRequest } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/rate-limit";

export const runtime = "nodejs";

const REGIONS = [
  "Perth Metro",
  "Peel",
  "South West",
  "Pilbara",
  "Goldfields-Esperance",
  "Mid West",
  "Great Southern",
  "Kimberley",
  "Wheatbelt",
];

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to load alert preferences." }, { status: 401 });
  const result = await query<{ enabled: boolean; regions_json: string[] | null; trades_json: string[] | null; keywords: string | null }>(
    "SELECT enabled, regions_json, trades_json, keywords FROM alert_preferences WHERE user_id = $1",
    [user.id],
  );
  const row = result?.rows[0];
  return NextResponse.json({
    enabled: row?.enabled ?? false,
    regions: row?.regions_json ?? [],
    trades: row?.trades_json ?? [],
    keywords: row?.keywords ?? "",
  });
}

export async function PUT(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to save alert preferences." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    enabled?: boolean;
    regions?: string[];
    trades?: string[];
    keywords?: string;
  } | null;
  const regions = (body?.regions ?? []).filter((item) => REGIONS.includes(item));
  const trades = (body?.trades ?? []).map((item) => String(item).slice(0, 40)).slice(0, 8);
  const keywords = String(body?.keywords ?? "").slice(0, 240);
  await query(
    `INSERT INTO alert_preferences (user_id, enabled, regions_json, trades_json, keywords, updated_at)
     VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       enabled = EXCLUDED.enabled, regions_json = EXCLUDED.regions_json, trades_json = EXCLUDED.trades_json,
       keywords = EXCLUDED.keywords, updated_at = NOW()`,
    [user.id, Boolean(body?.enabled), JSON.stringify(regions), JSON.stringify(trades), keywords],
  );
  return NextResponse.json({ ok: true, enabled: Boolean(body?.enabled), regions, trades, keywords });
}
