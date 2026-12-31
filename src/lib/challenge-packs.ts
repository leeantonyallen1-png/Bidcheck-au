import { readFile } from "node:fs/promises";
import path from "node:path";
import { analysePdfPack, sanitizeProfile } from "./analyse";
import {
  CHALLENGE_PACKS,
  type ChallengePackId,
} from "./challenge-catalog";
import type { AnalysisReport, CompanyProfile, EstimatorBriefing } from "./types";

export {
  CHALLENGE_PACKS,
  CHALLENGE_PRESETS,
  isChallengePackId,
  type ChallengeDocument,
  type ChallengePack,
  type ChallengePackId,
} from "./challenge-catalog";

export async function loadChallengeBriefing(packId: ChallengePackId): Promise<EstimatorBriefing> {
  const file = path.join(process.cwd(), "public", "challenge-packs", packId, "briefing.json");
  return JSON.parse(await readFile(file, "utf8")) as EstimatorBriefing;
}

export function applyChallengeExpiries(
  profile: Partial<CompanyProfile>,
  raw: unknown,
): Partial<CompanyProfile> {
  if (!raw || typeof raw !== "object") return profile;
  const input = raw as Record<string, unknown>;
  const today = new Date().toISOString().slice(0, 10);
  const expired = (value: unknown) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && value < today;
  const next = { ...profile };
  if (expired(input.plExpiry)) next.publicLiability = "none";
  if (expired(input.piExpiry)) next.professionalIndemnity = "none";
  if (expired(input.wcExpiry)) next.workersComp = false;
  if (expired(input.electricalLicenceExpiry)) next.electricalLicence = false;
  return next;
}

export async function analyseChallengePack(
  packId: ChallengePackId,
  profileInput?: Partial<CompanyProfile>,
): Promise<AnalysisReport> {
  const pack = CHALLENGE_PACKS.find((item) => item.id === packId);
  if (!pack) throw new Error("Unknown challenge pack.");
  const files = [];
  for (const document of pack.documents) {
    const bytes = new Uint8Array(await readFile(path.join(process.cwd(), "public", "challenge-packs", packId, document.fileName)));
    files.push({ bytes, fileName: document.fileName });
  }
  const briefing = await loadChallengeBriefing(packId);
  const report = await analysePdfPack({
    files,
    profile: sanitizeProfile(profileInput),
    source: "upload",
    includeLlm: false,
  });
  return {
    ...report,
    fictionalSample: true,
    engine: "deterministic",
    analysisMode: "parser",
    briefing,
    summary: briefing.summary,
  };
}
