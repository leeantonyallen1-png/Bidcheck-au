import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { userFromRequest } from "@/lib/auth";
import { assertSameOrigin } from "@/lib/rate-limit";
import { sanitizeActionOwner } from "@/lib/action-tracking";
import type { AnalysisReport } from "@/lib/types";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to open this tender." }, { status: 401 });
  const { id } = await context.params;
  const result = await query<{
    id: string;
    latest_version: number;
    report_json: AnalysisReport;
    checklist_json: unknown;
    verification_json: unknown;
    diff_summary: string | null;
  }>(
    `SELECT tenders.id, tenders.latest_version, tender_versions.report_json, tender_versions.checklist_json,
            tender_versions.verification_json, tender_versions.diff_summary
     FROM tenders
     JOIN tender_versions ON tender_versions.tender_id = tenders.id AND tender_versions.version_number = tenders.latest_version
     WHERE tenders.id = $1 AND tenders.user_id = $2`,
    [id, user.id],
  );
  const row = result?.rows[0];
  if (!row) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  return NextResponse.json({
    tenderId: row.id,
    version: row.latest_version,
    report: row.report_json,
    checklist: row.checklist_json,
    verification: row.verification_json,
    diff: row.diff_summary,
  });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to update this tender." }, { status: 401 });
  const { id } = await context.params;
  const owned = await query<{ latest_version: number }>(
    "SELECT latest_version FROM tenders WHERE id = $1 AND user_id = $2",
    [id, user.id],
  );
  if (!owned?.rows[0]) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  const body = (await request.json().catch(() => null)) as { checklist?: Record<string, unknown>; verification?: unknown } | null;
  const current = await query<{ checklist_json: Record<string, unknown> | null }>(
    "SELECT checklist_json FROM tender_versions WHERE tender_id = $1 AND version_number = $2",
    [id, owned.rows[0].latest_version],
  );
  const incoming = body?.checklist ? sanitizeChecklistActions(body.checklist) : null;
  const merged = incoming ? { ...(current?.rows[0]?.checklist_json ?? {}), ...incoming } : null;
  await query(
    `UPDATE tender_versions
     SET checklist_json = COALESCE($3::jsonb, checklist_json),
         verification_json = COALESCE($4::jsonb, verification_json)
     WHERE tender_id = $1 AND version_number = $2`,
    [
      id,
      owned.rows[0].latest_version,
      merged ? JSON.stringify(merged) : null,
      body?.verification ? JSON.stringify(body.verification) : null,
    ],
  );
  await query("UPDATE tenders SET updated_at = NOW() WHERE id = $1", [id]);
  return NextResponse.json({ ok: true });
}

function sanitizeChecklistActions(checklist: Record<string, unknown>): Record<string, unknown> {
  const actions = checklist.actions;
  if (!actions || typeof actions !== "object" || Array.isArray(actions)) return checklist;
  const next: Record<string, unknown> = {};
  for (const [id, value] of Object.entries(actions as Record<string, unknown>)) {
    if (!value || typeof value !== "object") continue;
    const row = value as { owner?: unknown; status?: unknown; note?: unknown };
    next[id] = {
      owner: sanitizeActionOwner(row.owner),
      status: row.status,
      note: typeof row.note === "string" ? row.note.slice(0, 400) : "",
    };
  }
  return { ...checklist, actions: next };
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to delete this tender." }, { status: 401 });
  const { id } = await context.params;
  await query("DELETE FROM tenders WHERE id = $1 AND user_id = $2", [id, user.id]);
  return NextResponse.json({ ok: true });
}
