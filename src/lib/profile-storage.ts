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
};

export function loadProfile(): CompanyProfile {
  if (typeof window === "undefined") return DEFAULT_PROFILE;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PROFILE;
    return { ...DEFAULT_PROFILE, ...(JSON.parse(raw) as CompanyProfile) };
  } catch {
    return DEFAULT_PROFILE;
  }
}

export function saveProfile(profile: CompanyProfile): void {
  localStorage.setItem(KEY, JSON.stringify(profile));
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
    briefing: report.briefing ?? null,
    compliance: report.compliance ?? [],
    schedules: report.schedules ?? [],
    redFlags: report.redFlags ?? [],
    dates: report.dates ?? [],
    reasons: report.reasons ?? [],
    blockers: report.blockers ?? [],
  };
}
