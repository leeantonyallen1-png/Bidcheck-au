import { NextResponse } from "next/server";
import { billingMode, canAnalyseUpload, readEntitlement, verifyLiveEntitlement } from "@/lib/billing";
import { anthropicModel, llmConfigured } from "@/lib/llm";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const entitlement = await verifyLiveEntitlement(readEntitlement(request.headers.get("cookie")));
  return NextResponse.json({
    analysis: llmConfigured() ? "ai" : "deterministic",
    billing: billingMode(),
    entitled: canAnalyseUpload(entitlement),
    plan: entitlement?.plan ?? null,
    aiModel: anthropicModel(),
  });
}
