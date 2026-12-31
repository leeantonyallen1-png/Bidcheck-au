export type TradeType =
  | "civil"
  | "electrical"
  | "earthmoving"
  | "plumbing"
  | "building"
  | "engineering"
  | "other";

export type InsuranceLevel = "none" | "10m" | "20m" | "50m";

export type PiLevel = "none" | "2m" | "5m" | "10m";

export type CompanyProfile = {
  tradeType: TradeType;
  waBased: boolean;
  regionalWa: boolean;
  publicLiability: InsuranceLevel;
  professionalIndemnity: PiLevel;
  workersComp: boolean;
  iso9001: boolean;
  iso45001: boolean;
  electricalLicence: boolean;
  plumbingLicence: boolean;
  builderRegistration: boolean;
  highRiskWorkLicences?: boolean;
  siteVisitAttended?: boolean;
  siteVisitStatus?: "yes" | "no" | "unknown";
  prequalifications?: string;
  profileUnknown?: boolean;
};

export type ComplianceStatus = "pass" | "check" | "missing";

export type FindingClass = "hard_blocker" | "pre_award" | "desirable" | "commercial";

export type Verdict = "GO" | "CONDITIONAL" | "NO-GO";

export type Citation = {
  page: number | null;
  clause: string | null;
  excerpt: string;
  fileName?: string | null;
};

export type DateItem = {
  id: string;
  label: string;
  value: string;
  timezone: string | null;
  mandatory: boolean;
  citation: Citation | null;
  calendarNote?: string | null;
  supersededValue?: string | null;
  supersededCitation?: Citation | null;
  supersededBy?: string | null;
  verificationWarning?: string | null;
};

export type ComplianceItem = {
  id: string;
  requirement: string;
  category: string;
  findingClass: FindingClass;
  status: ComplianceStatus;
  detail: string;
  citation: Citation | null;
  selfReported?: boolean;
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
  findingClass: FindingClass;
  detail: string;
  citation: Citation | null;
};

export type EstimatorBriefing = {
  summary: string;
  clarificationQuestions: string[];
  takeaways: string[];
};

export type MissingDocumentWarning = {
  title: string;
  detail: string;
  references: string[];
};

export type AnalysisReport = {
  id: string;
  source: "upload" | "sample";
  fileName: string;
  fileNames: string[];
  pageCount: number;
  analysedAt: string;
  engine: "deterministic" | "hybrid";
  analysisMode: "ai" | "parser";
  preview: boolean;
  fictionalSample: boolean;
  tenderTitle: string;
  principal: string;
  reference: string | null;
  verdict: Verdict;
  score: number;
  reasons: string[];
  blockers: string[];
  hardBlockers: string[];
  hardBlockerOverride: boolean;
  dates: DateItem[];
  compliance: ComplianceItem[];
  schedules: ScheduleItem[];
  redFlags: RedFlag[];
  redFlagCount: number;
  highRedFlagCount: number;
  preAwardGapCount: number;
  hardBlockerCount: number;
  openMandatoryCheckCount: number;
  returnableScheduleCount: number;
  summary: string;
  briefing: EstimatorBriefing | null;
  timezoneNote: string;
  timezoneLabel: string;
  missingDocuments: MissingDocumentWarning | null;
  incompletePack: boolean;
  disclaimer: string;
};

export type VerificationRecord = {
  reviewer: string;
  verifiedOn: string;
  notes: string;
};

export type PageText = {
  page: number;
  text: string;
  fileName?: string;
};

export const DEFAULT_PROFILE: CompanyProfile = {
  tradeType: "civil",
  waBased: true,
  regionalWa: false,
  publicLiability: "20m",
  professionalIndemnity: "none",
  workersComp: true,
  iso9001: false,
  iso45001: false,
  electricalLicence: false,
  plumbingLicence: false,
  builderRegistration: false,
};

export const FINDING_CLASS_LABEL: Record<FindingClass, string> = {
  hard_blocker: "Hard Submission Blocker",
  pre_award: "Pre-Award Gap",
  desirable: "Desirable / Qualitative",
  commercial: "Commercial Risk",
};

export const FICTIONAL_SAMPLE_LABEL = "FICTIONAL SAMPLE TENDER — FOR DEMONSTRATION ONLY";
export const INCOMPLETE_PACK_LABEL = "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS";
export const MISSING_ADDENDUM_WARNING = "VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT";
