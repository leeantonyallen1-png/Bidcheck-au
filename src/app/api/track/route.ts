import { NextResponse } from "next/server";
import { isAutomatedCrawler, parseTrackPayload } from "@/lib/analytics";
import { dbConfigured, query } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (isAutomatedCrawler(request.headers.get("user-agent"))) {
    return new NextResponse(null, { status: 204 });
  }

  const payload = parseTrackPayload(await request.json().catch(() => null));
  if (!payload || !dbConfigured()) {
    return new NextResponse(null, { status: 204 });
  }

  try {
    await query(
      `INSERT INTO analytics_events (
        event_type, path, referrer_host, utm_source, utm_medium, utm_campaign, utm_content, utm_term, plan, amount_cents
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        payload.eventType,
        payload.path,
        payload.referrerHost ?? null,
        payload.utmSource ?? null,
        payload.utmMedium ?? null,
        payload.utmCampaign ?? null,
        payload.utmContent ?? null,
        payload.utmTerm ?? null,
        payload.plan ?? null,
        null,
      ],
    );
  } catch {
    return new NextResponse(null, { status: 204 });
  }

  return new NextResponse(null, { status: 204 });
}
