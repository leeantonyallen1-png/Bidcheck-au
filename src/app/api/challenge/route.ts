import { NextResponse } from "next/server";
import { analyseChallengePack, applyChallengeExpiries, isChallengePackId } from "@/lib/challenge-packs";
import { sanitizeProfile } from "@/lib/analyse";
import { allowGlobal, allowRequest, assertSameOrigin, clientKey } from "@/lib/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch {
    return NextResponse.json({ error: "Cross-site request blocked." }, { status: 403 });
  }
  if (!allowRequest(`challenge:${clientKey(request)}`, 30, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many challenge runs. Wait a few minutes and try again." }, { status: 429 });
  }
  if (!allowGlobal("challenge", 120, 10 * 60 * 1000)) {
    return NextResponse.json({ error: "The challenge is busy. Wait a few minutes and try again." }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { packId?: string; profile?: unknown } | null;
  if (!body?.packId || !isChallengePackId(body.packId)) {
    return NextResponse.json({ error: "Choose a challenge pack." }, { status: 400 });
  }
  const profile = applyChallengeExpiries(sanitizeProfile(body.profile as never), body.profile);
  const report = await analyseChallengePack(body.packId, profile);
  return NextResponse.json({ report, fictional: true, liveAi: false });
}
