import type { AnalysisReport, CompanyProfile } from "./types";
import { DEFAULT_PROFILE } from "./types";

const KEY = "bidcheck-profile";
export const REPORT_KEY = "bidcheck-report";
const RECENT_KEY = "bidcheck-recent";
const RECENT_LIMIT = 8;

export type RecentReport = {
  id: string;
  title: string;
  principal: string;
  verdict: AnalysisReport["verdict"];
  score: number;
  analysedAt: string;
  preview: boolean;
  fictionalSample?: boolean;
};

export function loadProfile(): CompanyProfile {
  if (typeof window === "undefined") return DEFAULT_PROFILE;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PROFILE;
    return normalizeProfile(JSON.parse(raw) as Record<string, unknown>);
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: CompanyProfile): void {
  localStorage.setItem(KEY, JSON.stringify(profile));
}

export function normalizeProfile(input: Record<string, unknown> | Partial<CompanyProfile>): CompanyProfile {
  const raw = input as Record<string, unknown>;
  const merged: CompanyProfile = { ...DEFAULT_PROFILE };
  if (typeof raw.tradeType === "string") merged.tradeType = raw.tradeType as CompanyProfile["tradeType"];
  if (typeof raw.waBased === "boolean") merged.waBased = raw.waBased;
  if (typeof raw.regionalWa === "boolean") merged.regionalWa = raw.regionalWa;
  if (
    raw.publicLiability === "none" ||
    raw.publicLiability === "10m" ||
    raw.publicLiability === "20m" ||
    raw.publicLiability === "50m" ||
    raw.publicLiability === "unknown"
  ) {
    merged.publicLiability = raw.publicLiability;
  }
  const pi = raw.professionalIndemnity;
  if (pi === true) merged.professionalIndemnity = "5m";
  else if (pi === false || pi == null) merged.professionalIndemnity = DEFAULT_PROFILE.professionalIndemnity;
  else if (pi === "none" || pi === "2m" || pi === "5m" || pi === "10m" || pi === "unknown") merged.professionalIndemnity = pi;
  for (const key of [
    "workersComp",
    "iso9001",
    "iso45001",
    "electricalLicence",
    "plumbingLicence",
    "builderRegistration",
  ] as const) {
    if (typeof raw[key] === "boolean") merged[key] = raw[key];
  }
  return merged;
}

export function persistReport(report: AnalysisReport): void {
  const payload = JSON.stringify(report);
  sessionStorage.setItem(REPORT_KEY, payload);
  localStorage.setItem(REPORT_KEY, payload);
  localStorage.setItem(reportStorageKey(report.id), payload);
  const recent = loadRecentReports().filter((item) => item.id !== report.id);
  recent.unshift({
    id: report.id,
    title: report.tenderTitle,
    principal: report.principal,
    verdict: report.verdict,
    score: report.score,
    analysedAt: report.analysedAt,
    preview: Boolean(report.preview),
    fictionalSample: Boolean(report.fictionalSample || report.source === "sample"),
  });
  localStorage.setItem(RECENT_KEY, JSON.stringify(recent.slice(0, RECENT_LIMIT)));
}

export function loadCurrentReport(): AnalysisReport | null {
  if (typeof window === "undefined") return null;
  return readReport(sessionStorage.getItem(REPORT_KEY)) ?? readReport(localStorage.getItem(REPORT_KEY));
}

export function loadStoredReport(id: string): AnalysisReport | null {
  if (typeof window === "undefined") return null;
  return readReport(localStorage.getItem(reportStorageKey(id)));
}

export function loadRecentReports(): RecentReport[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentReport[];
    return Array.isArray(parsed) ? parsed.slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

function reportStorageKey(id: string): string {
  return `bidcheck-report:${id}`;
}

function readReport(raw: string | null): AnalysisReport | null {
  if (!raw) return null;
  try {
    return normalizeReport(JSON.parse(raw) as AnalysisReport);
  } catch {
    return null;
  }
}

export function normalizeReport(report: AnalysisReport): AnalysisReport {
  return {
    ...report,
    analysisMode: report.analysisMode ?? (report.engine === "hybrid" ? "ai" : "parser"),
    preview: Boolean(report.preview),
    redFlagCount: report.redFlagCount ?? report.redFlags?.length ?? 0,
    highRedFlagCount:
      report.highRedFlagCount ?? report.redFlags?.filter((flag) => flag.severity === "high").length ?? 0,
    preAwardGapCount: report.preAwardGapCount ?? 0,
    hardBlockerCount: report.hardBlockerCount ?? report.hardBlockers?.length ?? 0,
    openMandatoryCheckCount: report.openMandatoryCheckCount ?? 0,
    returnableScheduleCount: report.returnableScheduleCount ?? report.schedules?.length ?? 0,
    briefing: report.briefing ?? null,
    compliance: (report.compliance ?? []).map((item) => ({
      ...item,
      findingClass: item.findingClass ?? "desirable",
    })),
    schedules: report.schedules ?? [],
    redFlags: (report.redFlags ?? []).map((flag) => ({
      ...flag,
      findingClass: flag.findingClass ?? "commercial",
    })),
    dates: report.dates ?? [],
    reasons: report.reasons ?? [],
    blockers: report.blockers ?? [],
    hardBlockers: report.hardBlockers ?? report.blockers ?? [],
    hardBlockerOverride: Boolean(report.hardBlockerOverride),
    fictionalSample: Boolean(report.fictionalSample ?? report.source === "sample"),
    fileNames: report.fileNames?.length ? report.fileNames : report.fileName ? [report.fileName] : [],
    timezoneLabel: report.timezoneLabel ?? report.timezoneNote ?? "Unstated — verify local tender timezone",
    missingDocuments: report.missingDocuments ?? null,
    incompletePack: Boolean(report.incompletePack ?? report.missingDocuments),
    unreadPages: report.unreadPages ?? [],
    evaluationCriteria: report.evaluationCriteria ?? [],
  };
}
