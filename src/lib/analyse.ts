import { enrichWithLlm } from "./llm";
import { parseTender } from "./parser";
import { extractPdfPages } from "./pdf-extract";
import { buildSamplePdf } from "./sample-pdf";
import { SAMPLE_FILE_NAME } from "./sample-rft";
import { buildReport } from "./score";
import type { AnalysisReport, CompanyProfile } from "./types";
import { DEFAULT_PROFILE } from "./types";

export async function analysePdfBytes(options: {
  bytes: Uint8Array;
  fileName: string;
  profile?: Partial<CompanyProfile>;
  source: "upload" | "sample";
  includeLlm?: boolean;
}): Promise<AnalysisReport> {
  const pages = await extractPdfPages(options.bytes);
  const parsed = parseTender(pages);
  const profile = { ...DEFAULT_PROFILE, ...sanitizeProfile(options.profile) };
  const llm = options.includeLlm === true ? await enrichWithLlm(pages) : null;
  const report = buildReport({
    parsed,
    profile,
    fileName: options.fileName,
    pageCount: pages.length,
    source: options.source,
    engine: llm ? "hybrid" : "deterministic",
    llmSummary: llm?.summary,
    briefing: llm,
  });
  return report;
}

export function toPreviewReport(report: AnalysisReport): AnalysisReport {
  const closing = report.dates.find((item) => item.id === "closing") ?? null;
  return {
    ...report,
    preview: true,
    analysisMode: "parser",
    engine: "deterministic",
    reasons: report.reasons.slice(0, 2),
    blockers: report.blockers.slice(0, 2),
    dates: closing ? [{ ...closing, citation: null }] : [],
    compliance: [],
    schedules: [],
    redFlags: [],
    briefing: null,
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
  const liability = new Set(["none", "10m", "20m"]);
  const next: Partial<CompanyProfile> = {};
  if (typeof input.tradeType === "string" && trades.has(input.tradeType)) next.tradeType = input.tradeType;
  if (typeof input.publicLiability === "string" && liability.has(input.publicLiability)) {
    next.publicLiability = input.publicLiability;
  }
  for (const key of [
    "waBased",
    "regionalWa",
    "professionalIndemnity",
    "workersComp",
    "iso9001",
    "iso45001",
    "electricalLicence",
    "plumbingLicence",
    "builderRegistration",
  ] as const) {
    if (typeof input[key] === "boolean") next[key] = input[key];
  }
  return next;
}
