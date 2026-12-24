export type TradeType =
  | "civil"
  | "electrical"
  | "earthmoving"
  | "plumbing"
  | "building"
  | "engineering"
  | "other";

export type InsuranceLevel = "none" | "10m" | "20m";

export type CompanyProfile = {
  tradeType: TradeType;
  waBased: boolean;
  regionalWa: boolean;
  publicLiability: InsuranceLevel;
  professionalIndemnity: boolean;
  workersComp: boolean;
  iso9001: boolean;
  iso45001: boolean;
  electricalLicence: boolean;
  plumbingLicence: boolean;
  builderRegistration: boolean;
};

export type ComplianceStatus = "pass" | "check" | "missing";

export type Verdict = "GO" | "CONDITIONAL" | "NO-GO";

export type Citation = {
  page: number | null;
  clause: string | null;
  excerpt: string;
};

export type DateItem = {
  id: string;
  label: string;
  value: string;
  timezone: string | null;
  mandatory: boolean;
  citation: Citation | null;
};

export type ComplianceItem = {
  id: string;
  requirement: string;
  category: string;
  status: ComplianceStatus;
  detail: string;
  citation: Citation | null;
};

export type ScheduleItem = {
  id: string;
  name: string;
  required: boolean;
  citation: Citation | null;
};

export type RedFlag = {
  id: string;
  title: string;
  severity: "high" | "medium" | "low";
  detail: string;
  citation: Citation | null;
};

export type EstimatorBriefing = {
  summary: string;
  clarificationQuestions: string[];
  takeaways: string[];
};

export type AnalysisReport = {
  id: string;
  source: "upload" | "sample";
  fileName: string;
  pageCount: number;
  analysedAt: string;
  engine: "deterministic" | "hybrid";
  analysisMode: "ai" | "parser";
  preview: boolean;
  tenderTitle: string;
  principal: string;
  reference: string | null;
  verdict: Verdict;
  score: number;
  reasons: string[];
  blockers: string[];
  dates: DateItem[];
  compliance: ComplianceItem[];
  schedules: ScheduleItem[];
  redFlags: RedFlag[];
  redFlagCount: number;
  highRedFlagCount: number;
  summary: string;
  briefing: EstimatorBriefing | null;
  timezoneNote: string;
  disclaimer: string;
};

export type PageText = {
  page: number;
  text: string;
};

export const DEFAULT_PROFILE: CompanyProfile = {
  tradeType: "civil",
  waBased: true,
  regionalWa: false,
  publicLiability: "20m",
  professionalIndemnity: false,
  workersComp: true,
  iso9001: false,
  iso45001: false,
  electricalLicence: false,
  plumbingLicence: false,
  builderRegistration: false,
};
