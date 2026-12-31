export type TradeType =
  | "civil"
  | "electrical"
  | "earthmoving"
  | "plumbing"
  | "building"
  | "engineering"
  | "labour"
  | "other";

export type InsuranceLevel = "none" | "10m" | "20m" | "50m" | "unknown";

export type PiLevel = "none" | "2m" | "5m" | "10m" | "unknown";

export type TriState = "yes" | "no" | "unknown";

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
  siteVisitStatus?: TriState;
  prequalifications?: string;
  profileUnknown?: boolean;
  companyName?: string;
  experience?: string;
  capacity?: string;
  iso14001?: boolean;
  motorVehiclePlant?: string;
  plExpiry?: string;
  piExpiry?: string;
  wcExpiry?: string;
  electricalLicenceExpiry?: string;
  workersCompStatus?: TriState;
  iso9001Status?: TriState;
  iso45001Status?: TriState;
  iso14001Status?: TriState;
  electricalLicenceStatus?: TriState;
  plumbingLicenceStatus?: TriState;
  builderRegistrationStatus?: TriState;
  highRiskWorkLicencesStatus?: TriState;
  motorVehiclePlantStatus?: TriState;
  waBasedStatus?: TriState;
  abn?: string;
  assessmentDate?: string;
  operatingJurisdictions?: string;
  licenceJurisdiction?: string;
  performanceSecurityCapacity?: string;
  otherCompetencies?: string;
  workersCompJurisdiction?: string;
  licences?: Array<{ name: string; jurisdiction: string; expiry?: string }>;
};

export type ComplianceStatus = "pass" | "check" | "missing";

export type FindingClass = "hard_blocker" | "pre_award" | "post_award" | "desirable" | "commercial" | "missing_information" | "unconfirmed_information";

export type Verdict = "GO" | "CONDITIONAL" | "NO-GO";

export type Citation = {
  page: number | null;
  clause: string | null;
  excerpt: string;
  fileName?: string | null;
};

export type ProfileCheck =
  | "public_liability"
  | "workers_compensation"
  | "professional_indemnity"
  | "electrical_licence"
  | "plumbing_licence"
  | "builder_registration"
  | "document";

export type DateItem = {
  id: string;
  label: string;
  value: string;
  timezone: string | null;
  date?: string | null;
  time?: string | null;
  mandatory: boolean;
  citation: Citation | null;
  calendarNote?: string | null;
  supersededValue?: string | null;
  supersededValues?: string[] | null;
  supersededCitation?: Citation | null;
  supersededBy?: string | null;
  verificationWarning?: string | null;
};

export type ComplianceItem = {
  id: string;
  requirement: string;
  title?: string;
  condition?: string | null;
  alternativePath?: string | null;
  category: string;
  findingClass: FindingClass;
  status: ComplianceStatus;
  detail: string;
  citation: Citation | null;
  selfReported?: boolean;
  profileCheck?: ProfileCheck;
  evidenceState?: "unverified" | "self_reported" | "verified" | "user_completed";
  coverageComparison?: "meets" | "below" | "insufficient" | "unknown";
  kind?: "registration_required" | "site_attendance" | "attendance_evidence" | "document";
  attendanceReported?: boolean;
  currentAction?: string | null;
  carriedBy?: string | null;
};

export type ScheduleItem = {
  id: string;
  name: string;
  required: boolean;
  citation: Citation | null;
  description?: string;
  requiredStatus?: "required" | "conditional" | "optional";
  stage?: "submission" | "pre_award" | "post_award" | "commercial";
  lineItems?: string[];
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
  citation?: Citation | null;
  items?: Array<{ text: string; citation: Citation | null; name?: string; explanation?: string }>;
};

export type EvaluationCriterion = {
  id: string;
  criterion: string;
  weighting: string;
  citation: Citation;
  supersededBy?: string | null;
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
  unreadDocuments?: string[];
  pagesNotAnalysed?: number;
  unreadPages?: string[];
  evaluationCriteria?: EvaluationCriterion[];
  actionRegister?: import("./handoff-register").ActionRegisterRow[];
  registerMode?: "onepass" | "v21";
  registerUsage?: { mode: "onepass" | "v21"; inputTokens: number; outputTokens: number; estimatedCostUsd: number; modelMs: number; rows: number };
  assessmentDate?: string;
  jurisdiction?: string | null;
  tenderPortal?: string | null;
  contractForm?: string | null;
  issuingOrganisation?: string | null;
  headContractPrincipal?: string | null;
  secondaryChecks?: Array<{ id: string; requirement: string; detail: string; citation: Citation | null }>;
  analysisLabel?: string;
  previewNote?: string | null;
  paidAnalysisNote?: string | null;
  siteVisitAttended?: boolean;
  onRequestDocuments?: string[];
  calendarOmittedReturnables?: string[];
  profileMeetsEvidenceOutstanding?: number;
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
  ocrConfidence?: "high" | "medium" | "low" | null;
  readMethod?: "text" | "ocr" | "unread";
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

export const UNKNOWN_PROFILE: CompanyProfile = {
  tradeType: "other",
  waBased: true,
  regionalWa: false,
  publicLiability: "unknown",
  professionalIndemnity: "unknown",
  workersComp: false,
  iso9001: false,
  iso45001: false,
  electricalLicence: false,
  plumbingLicence: false,
  builderRegistration: false,
  profileUnknown: true,
  siteVisitStatus: "unknown",
  workersCompStatus: "unknown",
  iso9001Status: "unknown",
  iso45001Status: "unknown",
  iso14001Status: "unknown",
  electricalLicenceStatus: "unknown",
  plumbingLicenceStatus: "unknown",
  builderRegistrationStatus: "unknown",
  highRiskWorkLicencesStatus: "unknown",
  motorVehiclePlantStatus: "unknown",
  waBasedStatus: "unknown",
};

export const FINDING_CLASS_LABEL: Record<FindingClass, string> = {
  hard_blocker: "Hard Submission Blocker",
  pre_award: "Pre-Award Gap",
  desirable: "Desirable / Qualitative",
  commercial: "Commercial Risk",
  missing_information: "Missing Information",
  unconfirmed_information: "Unconfirmed information",
  post_award: "Post-award / pre-commencement",
};

export const FICTIONAL_SAMPLE_LABEL = "FICTIONAL SAMPLE TENDER — FOR DEMONSTRATION ONLY";
export const INCOMPLETE_PACK_LABEL = "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS";
export const MISSING_ADDENDUM_WARNING = "VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT";
export const MISSING_ATTACHMENT_WARNING = "VERIFY MISSING ATTACHMENTS, DRAWINGS OR SCHEDULES BEFORE PRICING OR LODGEMENT";
