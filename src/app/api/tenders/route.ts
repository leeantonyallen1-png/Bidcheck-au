import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { userFromRequest } from "@/lib/auth";
import { tenderVersionDiff, type DiffReport } from "@/lib/tender-diff";
import { assertSameOrigin } from "@/lib/rate-limit";
import type { AnalysisReport } from "@/lib/types";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to view My Tenders." }, { status: 401 });
  const result = await query<{
    id: string;
    rft_number: string | null;
    title: string;
    issuer: string | null;
    latest_version: number;
    updated_at: Date;
    report_json: AnalysisReport;
    checklist_json: { states?: Record<string, { done?: boolean }> } | null;
  }>(
    `SELECT tenders.id, tenders.rft_number, tenders.title, tenders.issuer, tenders.latest_version, tenders.updated_at,
            tender_versions.report_json, tender_versions.checklist_json
     FROM tenders
     JOIN tender_versions ON tender_versions.tender_id = tenders.id AND tender_versions.version_number = tenders.latest_version
     WHERE tenders.user_id = $1
     ORDER BY tenders.updated_at DESC`,
    [user.id],
  );
  const tenders = (result?.rows ?? []).map((row) => {
    const report = row.report_json;
    const closing = report.dates?.find((item) => item.id === "closing")?.value ?? null;
    const states = row.checklist_json?.states ?? {};
    const openReturnables = (report.schedules ?? []).filter((item) => !states[item.id]?.done).length;
    return {
      id: row.id,
      rftNumber: row.rft_number,
      title: row.title,
      issuer: row.issuer,
      latestVersion: row.latest_version,
      updatedAt: row.updated_at,
      verdict: report.hardBlockerOverride ? "NO-GO" : report.verdict,
      score: report.score,
      preview: Boolean(report.preview),
      closing: report.preview ? null : closing,
      openReturnables,
    };
  });
  return NextResponse.json({ tenders });
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ error: "Sign in to save this tender." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    tenderId?: string;
    report?: AnalysisReport;
    checklist?: unknown;
    verification?: unknown;
    sourceFiles?: string[];
  } | null;
  const report = body?.report;
  if (!report?.tenderTitle) return NextResponse.json({ error: "No report was provided." }, { status: 400 });
  if (report.fictionalSample || report.source === "sample") {
    return NextResponse.json({ error: "The fictional sample stays on this device and is not saved to My Tenders." }, { status: 400 });
  }

  const sourceFiles = (body?.sourceFiles ?? report.fileNames ?? []).map((name) => String(name).slice(0, 180));
  if (body?.tenderId) {
    return addVersion(user.id, body.tenderId, report, body.checklist, body.verification, sourceFiles);
  }

  const tenderId = crypto.randomUUID();
  await query(
    `INSERT INTO tenders (id, user_id, rft_number, title, issuer, latest_version, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 1, NOW(), NOW())`,
    [tenderId, user.id, report.reference, report.tenderTitle, report.principal],
  );
  await query(
    `INSERT INTO tender_versions (id, tender_id, version_number, source_files_json, report_json, checklist_json, verification_json, diff_summary, created_at)
     VALUES ($1, $2, 1, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7, NOW())`,
    [
      crypto.randomUUID(),
      tenderId,
      JSON.stringify(sourceFiles),
      JSON.stringify(stripRawFiles(report)),
      JSON.stringify(body?.checklist ?? {}),
      JSON.stringify(body?.verification ?? {}),
      "Initial saved brief.",
    ],
  );
  return NextResponse.json({ ok: true, tenderId, version: 1 });
}

async function addVersion(
  userId: string,
  tenderId: string,
  report: AnalysisReport,
  checklist: unknown,
  verification: unknown,
  sourceFiles: string[],
) {
  const owned = await query<{ latest_version: number }>(
    "SELECT latest_version FROM tenders WHERE id = $1 AND user_id = $2",
    [tenderId, userId],
  );
  if (!owned?.rows[0]) return NextResponse.json({ error: "Tender not found." }, { status: 404 });
  const previous = await query<{ report_json: DiffReport }>(
    "SELECT report_json FROM tender_versions WHERE tender_id = $1 AND version_number = $2",
    [tenderId, owned.rows[0].latest_version],
  );
  const version = owned.rows[0].latest_version + 1;
  const diff = previous?.rows[0] ? tenderVersionDiff(previous.rows[0].report_json, report) : "Re-assessed tender brief.";
  await query(
    `INSERT INTO tender_versions (id, tender_id, version_number, source_files_json, report_json, checklist_json, verification_json, diff_summary, created_at)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8, NOW())`,
    [
      crypto.randomUUID(),
      tenderId,
      version,
      JSON.stringify(sourceFiles),
      JSON.stringify(stripRawFiles(report)),
      JSON.stringify(checklist ?? {}),
      JSON.stringify(verification ?? {}),
      diff,
    ],
  );
  await query(
    "UPDATE tenders SET latest_version = $2, title = $3, issuer = $4, rft_number = $5, updated_at = NOW() WHERE id = $1",
    [tenderId, version, report.tenderTitle, report.principal, report.reference],
  );
  return NextResponse.json({ ok: true, tenderId, version, diff });
}

function stripRawFiles(report: AnalysisReport): AnalysisReport {
  return { ...report, preview: false };
}
