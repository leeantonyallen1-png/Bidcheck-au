import { enrichWithLlm } from "./llm";
import { detectMissingDocuments } from "./missing-docs";
import { parseTender } from "./parser";
import { extractPdfPages } from "./pdf-extract";
import { buildSamplePdf } from "./sample-pdf";
import { SAMPLE_FILE_NAME } from "./sample-rft";
import { summaryCounts } from "./report-facts";
import { buildReport } from "./score";
import type { AnalysisReport, CompanyProfile, PageText, PiLevel } from "./types";
import { DEFAULT_PROFILE } from "./types";

export async function analysePdfBytes(options: {
  bytes: Uint8Array;
  fileName: string;
  profile?: Partial<CompanyProfile>;
  source: "upload" | "sample";
  includeLlm?: boolean;
}): Promise<AnalysisReport> {
  return analysePdfPack({
    files: [{ bytes: options.bytes, fileName: options.fileName }],
    profile: options.profile,
    source: options.source,
    includeLlm: options.includeLlm,
  });
}

export async function analysePdfPack(options: {
  files: Array<{ bytes: Uint8Array; fileName: string }>;
  profile?: Partial<CompanyProfile>;
  source: "upload" | "sample";
  includeLlm?: boolean;
}): Promise<AnalysisReport> {
  const pages: PageText[] = [];
  for (const file of options.files) {
    const extracted = await extractPdfPages(file.bytes, file.fileName);
    pages.push(...extracted);
  }
  const parsed = parseTender(pages);
  const profile = { ...DEFAULT_PROFILE, ...sanitizeProfile(options.profile) };
  const llm = options.includeLlm === true ? await enrichWithLlm(pages) : null;
  const fileNames = options.files.map((file) => file.fileName);
  const fileName = fileNames.length === 1 ? fileNames[0] : `${fileNames[0]} + ${fileNames.length - 1} more`;
  const missingDocuments =
    options.source === "sample" ? null : detectMissingDocuments(pages, fileNames);
  return buildReport({
    parsed,
    profile,
    fileName,
    fileNames,
    pageCount: pages.length,
    source: options.source,
    engine: llm ? "hybrid" : "deterministic",
    llmSummary: llm?.summary,
    briefing: llm,
    missingDocuments,
  });
}

export function toPreviewReport(report: AnalysisReport): AnalysisReport {
  const closing = report.dates.find((item) => item.id === "closing") ?? null;
  const counts = summaryCounts(report);
  return {
    ...report,
    preview: true,
    analysisMode: "parser",
    engine: "deterministic",
    reasons: report.reasons.slice(0, 2),
    blockers: report.blockers.slice(0, 2),
    hardBlockers: report.hardBlockers.slice(0, 3),
    dates: closing ? [{ ...closing, citation: null }] : [],
    compliance: [],
    schedules: [],
    redFlags: [],
    briefing: null,
    missingDocuments: report.missingDocuments,
    incompletePack: Boolean(report.incompletePack || report.missingDocuments),
    ...counts,
    summary: `${report.principal} — ${report.tenderTitle}. ${report.verdict} at ${report.score}/100.`,
  };
}

export async function analyseSample(profile?: Partial<CompanyProfile>): Promise<AnalysisReport> {
  const bytes = await buildSamplePdf();
  return analysePdfBytes({
    bytes,
    fileName: SAMPLE_FILE_NAME,
    profile,
    source: "sample",
    includeLlm: false,
  });
}

export function sanitizeProfile(input?: Partial<CompanyProfile> | null): Partial<CompanyProfile> {
  if (!input || typeof input !== "object") return {};
  const trades = new Set(["civil", "electrical", "earthmoving", "plumbing", "building", "engineering", "other"]);
  const liability = new Set(["none", "10m", "20m", "50m"]);
  const piLevels = new Set(["none", "2m", "5m", "10m"]);
  const next: Partial<CompanyProfile> = {};
  if (typeof input.tradeType === "string" && trades.has(input.tradeType)) next.tradeType = input.tradeType;
  if (typeof input.publicLiability === "string" && liability.has(input.publicLiability)) {
    next.publicLiability = input.publicLiability;
  }
  const pi = (input as { professionalIndemnity?: unknown }).professionalIndemnity;
  if (typeof pi === "string" && piLevels.has(pi)) next.professionalIndemnity = pi as PiLevel;
  if (pi === true) next.professionalIndemnity = "5m";
  if (pi === false) next.professionalIndemnity = "none";
  for (const key of [
    "waBased",
    "regionalWa",
    "workersComp",
    "iso9001",
    "iso45001",
    "electricalLicence",
    "plumbingLicence",
    "builderRegistration",
    "highRiskWorkLicences",
    "siteVisitAttended",
    "profileUnknown",
  ] as const) {
    if (typeof input[key] === "boolean") next[key] = input[key];
  }
  if (typeof input.prequalifications === "string") next.prequalifications = input.prequalifications.slice(0, 240);
  return next;
}
