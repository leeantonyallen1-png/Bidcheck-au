import { NextResponse } from "next/server";
import { dbConfigured, query } from "@/lib/db";
import { billingMode, canAnalyseUpload, readEntitlement, verifyLiveEntitlement } from "@/lib/billing";
import { loadCompanyProfile, userFromRequest } from "@/lib/auth";
import { companyProfileToAnalysis } from "@/lib/account-profile";

export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!dbConfigured()) {
    return NextResponse.json({ signedIn: false, db: false });
  }
  const user = await userFromRequest(request);
  if (!user) return NextResponse.json({ signedIn: false, db: true });

  const entitlement = await verifyLiveEntitlement(readEntitlement(request.headers.get("cookie")));
  const profile = await loadCompanyProfile(user.id);
  const alerts = await query<{
    enabled: boolean;
    regions_json: string[] | null;
    trades_json: string[] | null;
    keywords: string | null;
  }>("SELECT enabled, regions_json, trades_json, keywords FROM alert_preferences WHERE user_id = $1", [user.id]);

  return NextResponse.json({
    signedIn: true,
    db: true,
    email: user.email,
    plan: entitlement?.plan ?? null,
    entitled: billingMode() === "demo" ? true : canAnalyseUpload(entitlement),
    profile,
    analysisProfile: companyProfileToAnalysis(profile),
    alerts: {
      enabled: alerts?.rows[0]?.enabled ?? false,
      regions: alerts?.rows[0]?.regions_json ?? [],
      trades: alerts?.rows[0]?.trades_json ?? [],
      keywords: alerts?.rows[0]?.keywords ?? "",
    },
  });
}
