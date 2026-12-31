import { NextResponse } from "next/server";
import { analysePdfPack, analyseSample, sanitizeProfile, toPreviewReport } from "@/lib/analyse";
import { query } from "@/lib/db";
import { takeLastLlmUsage } from "@/lib/llm";
import {
  beginSingleConsume,
  billingMode,
  canAnalyseUpload,
  consumeCredit,
  endSingleConsume,
  entitlementCookie,
  markSingleTenderConsumed,
  readEntitlement,
  verifyLiveEntitlement,
} from "@/lib/billing";
import { PdfExtractError } from "@/lib/pdf-extract";
import { ANALYSIS_UNAVAILABLE_MESSAGE, AnalysisUnavailableError, alertOps } from "@/lib/provider-error";
import { allowGlobal, allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";
import type { CompanyProfile } from "@/lib/types";
import { MAX_PACK_BYTES, MAX_PACK_FILES } from "@/lib/upload-limits";
import { recordAnonymousEvent } from "@/lib/anonymous-events";

export const runtime = "nodejs";
export const maxDuration = 180;

const MAX_BYTES = MAX_PACK_BYTES;
const MAX_FILES = MAX_PACK_FILES;

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }

  if (!allowRequest(`analyse:${clientKey(request)}`, 12, 10 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many analyses from this network. Wait a few minutes and try again." },
      { status: 429 },
    );
  }
  if (!allowGlobal("analyse", 40, 10 * 60 * 1000)) {
    return NextResponse.json(
      { error: "BidCheck AU is handling a lot of tenders right now. Wait a few minutes and try again." },
      { status: 429 },
    );
  }

  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as { sample?: boolean; profile?: Partial<CompanyProfile> };
      if (!body.sample) {
        return NextResponse.json({ error: "Upload a PDF or request the sample RFT." }, { status: 400 });
      }
      const report = await analyseSample(sanitizeProfile(body.profile));
      return NextResponse.json({ report, billing: billingMode() });
    }

    const entitlement = await verifyLiveEntitlement(readEntitlement(request.headers.get("cookie")));
    const unlocked = canAnalyseUpload(entitlement);
    const singleSession = unlocked && billingMode() === "live" && entitlement?.plan === "single" ? entitlement.sid : null;
    if (singleSession && !beginSingleConsume(singleSession)) {
      return NextResponse.json({ error: "This tender credit is already being used." }, { status: 409 });
    }

    try {
      const form = await request.formData();
      const files = collectPdfFiles(form);
      if (!files.length) {
        return NextResponse.json({ error: "Choose an RFT PDF to analyse." }, { status: 400 });
      }
      if (files.length > MAX_FILES) {
        return NextResponse.json({ error: "Upload up to 12 PDFs in one tender pack." }, { status: 400 });
      }
      const combined = files.reduce((sum, file) => sum + file.size, 0);
      if (combined > MAX_BYTES) {
        return NextResponse.json({ error: "The tender pack must be 50 MB or smaller in total." }, { status: 413 });
      }
      const profile = parseProfileField(form.get("profile"));
      const pack = [];
      for (const file of files) {
        pack.push({
          bytes: new Uint8Array(await file.arrayBuffer()),
          fileName: safeFileName(file.name),
        });
      }
      const fullReport = await analysePdfPack({
        files: pack,
        profile,
        source: "upload",
        includeLlm: unlocked,
      });
      if (unlocked) {
        await logAnalysisUsage();
        if (billingMode() === "live" && entitlement) {
          const repeat = Boolean(entitlement.scanned);
          await recordAnonymousEvent({
            eventType: "paid_scan",
            plan: repeat ? `${entitlement.plan}:repeat` : entitlement.plan,
            amountCents: null,
          });
          entitlement.scanned = true;
        }
      }
      const report = unlocked ? fullReport : toPreviewReport(fullReport);

      const response = NextResponse.json({
        report,
        billing: billingMode(),
        preview: report.preview,
      });
      if (unlocked && billingMode() === "live" && entitlement?.plan === "single") {
        await markSingleTenderConsumed(entitlement);
        response.headers.append("Set-Cookie", entitlementCookie(consumeCredit(entitlement)));
      } else if (unlocked && billingMode() === "live" && entitlement?.plan === "monthly") {
        response.headers.append("Set-Cookie", entitlementCookie(entitlement));
      }
      return response;
    } finally {
      if (singleSession) endSingleConsume(singleSession);
    }
  } catch (error) {
    if (error instanceof AnalysisUnavailableError) {
      console.error("ANALYSIS_UNAVAILABLE", error.code);
      await alertOps(error.code, "Paid analysis was not delivered because the AI provider returned a non-retryable error.");
      return NextResponse.json(
        { error: ANALYSIS_UNAVAILABLE_MESSAGE, code: error.code, retry: true },
        { status: 503 },
      );
    }
    if (!(error instanceof PdfExtractError)) {
      console.error("BidCheck analysis failed", error instanceof Error ? error.message : "unknown error");
    }
    const message =
      error instanceof PdfExtractError
        ? error.message
        : "The PDF could not be analysed. Try a text-based RFT under 50 MB.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

function collectPdfFiles(form: FormData): File[] {
  const collected = [...form.getAll("files"), ...form.getAll("file")].filter((value): value is File => value instanceof File);
  const unique: File[] = [];
  for (const file of collected) {
    if (!unique.some((existing) => existing.name === file.name && existing.size === file.size)) unique.push(file);
  }
  return unique;
}

function parseProfileField(value: FormDataEntryValue | null): Partial<CompanyProfile> {
  if (typeof value !== "string" || !value) return {};
  try {
    return sanitizeProfile(JSON.parse(value) as Partial<CompanyProfile>);
  } catch {
    return {};
  }
}

function safeFileName(name: string): string {
  return name.replace(/[^\w.\- ()]/g, "_").slice(0, 120) || "tender.pdf";
}

async function logAnalysisUsage(): Promise<void> {
  const usage = takeLastLlmUsage();
  if (!usage) return;
  try {
    await query(
      `INSERT INTO analysis_usage (model, input_tokens, output_tokens, estimated_cost_usd)
       VALUES ($1, $2, $3, $4)`,
      [usage.model, usage.inputTokens, usage.outputTokens, usage.estimatedCostUsd],
    );
  } catch {
    // Usage logging must not fail a paid analysis.
  }
}
