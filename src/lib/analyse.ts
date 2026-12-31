import { enrichWithLlm, llmConfigured, pagesNotAnalysed, takeLastLlmUsage } from "./llm";
import { mergeStructuredExtraction, missingFromExtraction } from "./llm-merge";
import { extractStructured, structuredCallerConfigured, takeStructuredUsage } from "./structured-extract";
import { AnalysisUnavailableError } from "./provider-error";
import { applyReconciledEvaluation, attachDateParts, dedupeReportDates, rewriteBriefingFromEvaluation } from "./reconcile";
import { detectTenderPortal } from "./tender-portal";
import { detectMissingDocuments, missingDocumentWarning } from "./missing-docs";
import { deriveTitle } from "./derive-title";
import { jurisdictionFromProfile, parseTender, profileLiabilityMillions } from "./parser";
import { extractPdfPages, PdfExtractError, usableTextLength } from "./pdf-extract";
import { ocrUnreadPages, pageHasUsableText } from "./ocr";
import { buildSamplePdf } from "./sample-pdf";
import { SAMPLE_FILE_NAME } from "./sample-rft";
import { finaliseAnalysis } from "./register-final";
import { buildReport } from "./score";
import type { AnalysisReport, CompanyProfile, PageText, PiLevel, TriState } from "./types";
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
  fallbackV21?: boolean;
}): Promise<AnalysisReport> {
  const scanStarted = Date.now();
  const { registerMode } = await import("./register-mode");
  const useOnePass = registerMode() === "onepass" && options.includeLlm === true && !options.fallbackV21;
  const pages: PageText[] = [];
  const unreadDocuments: string[] = [];
  const extractedFiles = await Promise.all(
    options.files.map(async (file) => {
      try {
        const extracted = await extractPdfPages(file.bytes, file.fileName);
        try {
          return { pages: await ocrUnreadPages(file.bytes, extracted), error: null as string | null };
        } catch (error) {
          console.error("OCR unavailable", error instanceof Error ? error.message : "unknown error");
          return {
            pages: extracted.map((page) =>
              pageHasUsableText(page) ? { ...page, readMethod: page.readMethod ?? "text" } : { ...page, readMethod: "unread" as const },
            ),
            error: null as string | null,
          };
        }
      } catch (error) {
        if (options.files.length === 1) throw error;
        return {
          pages: [] as PageText[],
          error: error instanceof PdfExtractError ? `${file.fileName}: ${error.message}` : `${file.fileName}: could not be extracted`,
        };
      }
    }),
  );
  for (const file of extractedFiles) {
    if (file.error) unreadDocuments.push(file.error);
    pages.push(...file.pages);
  }
  if (!pages.length) {
    throw new PdfExtractError("None of the uploaded PDFs had extractable text.");
  }
  const unreadRemain = pages.some((page) => !pageHasUsableText(page));
  if (usableTextLength(pages) < 80 && !unreadRemain) {
    throw new PdfExtractError(
      "This PDF has almost no extractable text. BidCheck AU needs a text-based RFT, or a scan that OCR can read.",
    );
  }
  const parsed = parseTender(pages);
  parsed.dates = attachDateParts(dedupeReportDates(parsed.dates));
  const profilePreview = { ...DEFAULT_PROFILE, ...sanitizeProfile(options.profile) };
  if (!parsed.jurisdiction) parsed.jurisdiction = jurisdictionFromProfile(profilePreview);
  parsed.evaluationCriteria = applyReconciledEvaluation(parsed.evaluationCriteria ?? [], pages);
  if (parsed.jurisdiction === "QLD") {
    parsed.timezoneLabel = `${parsed.timezoneLabel} Queensland`;
    parsed.dates = parsed.dates.map((item) => ({
      ...item,
      timezone: item.timezone ? `${item.timezone} Queensland` : "Queensland",
    }));
  }
  const profile = { ...DEFAULT_PROFILE, ...sanitizeProfile(options.profile) };
  const fileNames = options.files.map((file) => file.fileName);
  const fileName = fileNames.length === 1 ? fileNames[0] : `${fileNames[0]} + ${fileNames.length - 1} more`;
  const missingDocuments =
    options.source === "sample" ? null : detectMissingDocuments(pages, fileNames);
  if (missingDocuments) {
    const warning = missingDocumentWarning(missingDocuments.references);
    parsed.dates = parsed.dates.map((item) =>
      item.verificationWarning && /MISSING ADDENDUM/i.test(item.verificationWarning)
        ? { ...item, verificationWarning: warning }
        : item,
    );
  }
  const omitted = pagesNotAnalysed(pages);
  const unreadPages = pages
    .filter((page) => !pageHasUsableText(page))
    .map((page) => `Page ${page.page} of ${page.fileName ?? "document"}: not read, check manually`);
  let reducedAccuracy = false;
  let sectionFailures: string[] = [];
  let structuredMissing = missingDocuments;
  if (options.includeLlm === true && !useOnePass) {
    try {
      const extraction = await extractStructured(pages);
      if (!extraction) {
        if (!structuredCallerConfigured() && !llmConfigured()) throw new AnalysisUnavailableError("PROVIDER_AUTH");
        throw new Error("structured extraction unavailable");
      }
      const merged = mergeStructuredExtraction(parsed, extraction, pages);
      parsed.dates = attachDateParts(dedupeReportDates(parsed.dates));
      parsed.evaluationCriteria = applyReconciledEvaluation(parsed.evaluationCriteria ?? [], pages);
      if (merged.unverified.length) {
        console.info("Unverified structured items", merged.unverified.length);
      }
      if (!extraction.failedSections.includes("conditions")) {
        structuredMissing = missingFromExtraction(extraction, pages) ?? missingDocuments;
      }
      if (extraction.failedSections.length) {
        reducedAccuracy = false;
        parsed.dates = parsed.dates;
      }
      sectionFailures = extraction.failedSections;
    } catch (error) {
      if (error instanceof AnalysisUnavailableError) throw error;
      reducedAccuracy = true;
      console.error("Structured extraction failed", error instanceof Error ? error.message : "unknown error");
    }
  }
  let llm =
    options.includeLlm === true && !useOnePass && !reducedAccuracy
      ? await enrichWithLlm(pages, {
          dates: parsed.dates,
          assessmentDate: profile.assessmentDate,
          profile,
          missingDocuments: structuredMissing,
          unreadDocuments,
          pagesNotAnalysed: omitted,
          evaluationCriteria: parsed.evaluationCriteria,
        })
      : null;
  if (options.includeLlm === true && !useOnePass && !reducedAccuracy && !llm) {
    llm = await enrichWithLlm(pages, {
      dates: parsed.dates,
      assessmentDate: profile.assessmentDate,
      profile,
      missingDocuments: structuredMissing,
      unreadDocuments,
      pagesNotAnalysed: omitted,
      evaluationCriteria: parsed.evaluationCriteria,
    });
  }
  const report = buildReport({
    parsed,
    profile,
    fileName,
    fileNames,
    pageCount: pages.length,
    source: options.source,
    engine: options.includeLlm === true && !reducedAccuracy ? "hybrid" : llm ? "hybrid" : "deterministic",
    llmSummary: llm?.summary ? correctClosingSummary(llm.summary, parsed.dates) : llm?.summary,
    briefing: llm,
    missingDocuments: structuredMissing,
    unreadDocuments,
    pagesNotAnalysed: omitted,
    unreadPages,
    pages,
  });
  report.tenderPortal = detectTenderPortal(pages.map((page) => page.text).join("\n"));
  if (unreadPages.length) {
    const warning = `${unreadPages.length} page${unreadPages.length === 1 ? "" : "s"} could not be read and must be reviewed manually: ${unreadPages.join("; ")}.`;
    report.reasons = [warning, ...report.reasons];
    report.summary = `${warning} ${report.summary}`;
    report.compliance = [
      ...unreadPages.map((item, index) => ({
        id: `unread-page-${index + 1}`,
        requirement: item,
        title: "Review unread page",
        category: "Missing Information",
        findingClass: "missing_information" as const,
        status: "check" as const,
        detail: `${item}. Requirements on this page were not extracted.`,
        citation: null,
      })),
      ...report.compliance,
    ];
  }
  report.redFlags = alignInsuranceRiskAdvice(report.redFlags, profile, report.compliance);
  if (reducedAccuracy) {
    report.analysisLabel = "Reduced accuracy mode";
    report.summary = `Reduced accuracy mode. ${report.summary}`;
    report.reasons = ["Reduced accuracy mode: the structured model call failed, so the rule-based parser was used.", ...report.reasons];
  } else if (sectionFailures.length) {
    const label = `Reduced accuracy mode for: ${sectionFailures.join(", ")}. Rule-based results were kept for those sections.`;
    report.analysisLabel = label;
    report.summary = `${label} ${report.summary}`;
    report.reasons = [label, ...report.reasons];
  } else if (options.includeLlm === true) {
    report.analysisMode = "ai";
    report.analysisLabel = "AI extraction, quotes verified";
    report.paidAnalysisNote = "The free preview was a preliminary parser signal. This paid analysis checks the uploaded documents; confirm every citation before lodging.";
  }
  report.evaluationCriteria = applyReconciledEvaluation(report.evaluationCriteria ?? [], pages);
  if (report.briefing) report.briefing = rewriteBriefingFromEvaluation(report);
  if (options.includeLlm === true && !report.briefing) {
    report.briefing = fallbackBriefing(report);
    report.paidAnalysisNote = `${report.paidAnalysisNote ?? ""} Briefing fallback was used because the notes call did not return usable text.`.trim();
  }
  const structuredUsage = takeStructuredUsage();
  const notesUsage = takeLastLlmUsage();
  const v21Usage = {
    inputTokens: (structuredUsage?.inputTokens ?? 0) + (notesUsage?.inputTokens ?? 0),
    outputTokens: (structuredUsage?.outputTokens ?? 0) + (notesUsage?.outputTokens ?? 0),
    estimatedCostUsd: Number(((structuredUsage?.estimatedCostUsd ?? 0) + (notesUsage?.estimatedCostUsd ?? 0)).toFixed(6)),
  };
  if (structuredUsage || notesUsage) {
    const { rememberAnalysisUsage } = await import("./llm");
    rememberAnalysisUsage({
      model: structuredUsage?.model ?? notesUsage?.model ?? "claude-sonnet-5-6",
      inputTokens: (structuredUsage?.inputTokens ?? 0) + (notesUsage?.inputTokens ?? 0),
      outputTokens: (structuredUsage?.outputTokens ?? 0) + (notesUsage?.outputTokens ?? 0),
      estimatedCostUsd: Number(((structuredUsage?.estimatedCostUsd ?? 0) + (notesUsage?.estimatedCostUsd ?? 0)).toFixed(6)),
    });
  }
  const finalised = finaliseAnalysis(report, pages);
  if (!useOnePass) {
    const logged = await applyOnePassRegister(finalised, pages, profile, false, scanStarted);
    if (logged.registerUsage) {
      logged.registerUsage = { ...logged.registerUsage, ...v21Usage, modelMs: Date.now() - scanStarted };
      console.info("Register scan", logged.registerUsage);
    }
    return logged;
  }
  const applied = await applyOnePassRegister(finalised, pages, profile, true, scanStarted);
  if (applied.registerMode === "onepass") {
    applied.analysisMode = "ai";
    applied.engine = "hybrid";
    applied.analysisLabel = "One-pass register, quotes verified";
    return applied;
  }
  try {
    return await analysePdfPack({ ...options, fallbackV21: true });
  } catch (error) {
    console.info("One-pass fallback kept the v21 parser register", error instanceof Error ? error.message : "unknown error");
    return applied;
  }
}

async function applyOnePassRegister(
  report: AnalysisReport,
  pages: PageText[],
  profile: CompanyProfile,
  includeLlm: boolean,
  scanStarted: number,
): Promise<AnalysisReport> {
  const { registerMode } = await import("./register-mode");
  const mode = registerMode();
  if (mode !== "onepass" || !includeLlm || report.preview) {
    const { buildActionRegister } = await import("./handoff-register");
    report.registerMode = "v21";
    report.registerUsage = { mode: "v21", inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0, modelMs: Date.now() - scanStarted, rows: buildActionRegister(report).length };
    console.info("Register scan", report.registerUsage);
    return report;
  }
  const { buildOnePassRegister, takeOnePassUsage } = await import("./onepass-register");
  const rows = await buildOnePassRegister(pages, profile, report);
  const usage = takeOnePassUsage();
  if (!rows?.length) {
    console.info("One-pass register fell back to the v21 register");
    report.registerMode = "v21";
    return report;
  }
  report.actionRegister = rows;
  report.registerMode = "onepass";
  report.reasons = [
    `These register items are not met or not confirmed: ${rows.filter((row) => row.status === "required" || row.status === "missing" || row.status === "to confirm").slice(0, 4).map((row) => row.requirement).join("; ") || "none"}.`,
    ...report.reasons.filter((reason) => !/not met or not confirmed/i.test(reason)),
  ].slice(0, 8);
  report.registerUsage = {
    mode: "onepass",
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    estimatedCostUsd: usage?.estimatedCostUsd ?? 0,
    modelMs: usage?.modelMs ?? Date.now() - scanStarted,
    rows: rows.length,
  };
  console.info("Register scan", report.registerUsage);
  const { guardUnknown } = await import("./output-guard");
  return guardUnknown(report, "onepass");
}

function fallbackBriefing(report: AnalysisReport): NonNullable<AnalysisReport["briefing"]> {
  const closing = report.dates.find((item) => item.id === "closing")?.value ?? "the closing time in the tender";
  const missing = report.missingDocuments?.references.slice(0, 2).join(" and ");
  return {
    summary: [
      `${report.principal} invited tenders for ${report.tenderTitle}.`,
      `The controlling close is ${closing}.`,
      missing ? `Pricing or submission still depends on ${missing}.` : "No missing source document was confirmed from the uploaded pack.",
    ].join(" "),
    clarificationQuestions: [
      "Please confirm the current closing time and any addenda issued after the uploaded pack.",
      "Please confirm which returnables are mandatory and which are optional.",
      "Please confirm the insurance certificates required at lodgement.",
    ],
    takeaways: [
      "Price only after the missing source documents are checked.",
      "Keep certificate lodgement separate from profile answers.",
      "Diary the verified closing time, not a superseded date.",
    ],
  };
}

export function toPreviewReport(report: AnalysisReport): AnalysisReport {
  const addenda = (report.fileNames ?? []).filter((name) => /addendum/i.test(name)).length;
  const topics = [
    report.dates.length ? "dates" : null,
    report.compliance.length ? "compliance topics" : null,
    report.redFlags.length ? "commercial topics" : null,
  ].filter(Boolean);
  return {
    id: report.id,
    source: report.source,
    fileName: report.fileName,
    fileNames: report.fileNames,
    pageCount: report.pageCount,
    analysedAt: report.analysedAt,
    engine: "deterministic",
    analysisMode: "parser",
    analysisLabel: "Preliminary parser preview",
    preview: true,
    fictionalSample: report.fictionalSample,
    tenderTitle: deriveTitle(report.tenderTitle),
    principal: report.principal,
    reference: report.reference,
    verdict: "CONDITIONAL",
    score: 0,
    reasons: [
      "Preliminary preview. The score, verdict and closing date will be available in the full report.",
      `Buyer: ${report.principal}.`,
      `${report.fileNames?.length ?? 1} document${(report.fileNames?.length ?? 1) === 1 ? "" : "s"} and ${report.pageCount} page${report.pageCount === 1 ? "" : "s"} read. ${addenda} addendum file${addenda === 1 ? "" : "s"} detected. Topics found: ${topics.join(", ") || "none yet"}.`,
    ],
    blockers: [],
    hardBlockers: [],
    hardBlockerOverride: false,
    dates: [],
    compliance: [],
    schedules: [],
    redFlags: [],
    redFlagCount: 0,
    highRedFlagCount: 0,
    preAwardGapCount: 0,
    hardBlockerCount: 0,
    openMandatoryCheckCount: 0,
    returnableScheduleCount: 0,
    summary: `${report.principal} — ${deriveTitle(report.tenderTitle)}. Preliminary preview. The score, verdict and closing date will be available in the full report.`,
    briefing: null,
    timezoneNote: report.timezoneNote,
    timezoneLabel: report.timezoneLabel,
    missingDocuments: null,
    incompletePack: false,
    unreadDocuments: report.unreadDocuments,
    pagesNotAnalysed: report.pagesNotAnalysed,
    unreadPages: report.unreadPages,
    evaluationCriteria: [],
    assessmentDate: report.assessmentDate,
    jurisdiction: report.jurisdiction,
    previewNote: "Preliminary preview - full report not yet unlocked. Confirm citations in the full report.",
    disclaimer: report.disclaimer,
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
  const trades = new Set(["civil", "electrical", "earthmoving", "plumbing", "building", "engineering", "labour", "other"]);
  const liability = new Set(["none", "10m", "20m", "50m", "unknown"]);
  const piLevels = new Set(["none", "2m", "5m", "10m", "unknown"]);
  const tri = new Set(["yes", "no", "unknown"]);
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
    "iso14001",
    "electricalLicence",
    "plumbingLicence",
    "builderRegistration",
    "highRiskWorkLicences",
    "siteVisitAttended",
    "profileUnknown",
  ] as const) {
    if (typeof input[key] === "boolean") next[key] = input[key];
  }
  for (const key of [
    "siteVisitStatus",
    "workersCompStatus",
    "iso9001Status",
    "iso45001Status",
    "iso14001Status",
    "electricalLicenceStatus",
    "plumbingLicenceStatus",
    "builderRegistrationStatus",
    "highRiskWorkLicencesStatus",
    "motorVehiclePlantStatus",
    "waBasedStatus",
  ] as const) {
    if (typeof input[key] === "string" && tri.has(input[key] as string)) next[key] = input[key] as TriState;
  }
  if (typeof input.prequalifications === "string") next.prequalifications = input.prequalifications.slice(0, 240);
  if (typeof input.companyName === "string") next.companyName = input.companyName.slice(0, 160);
  if (typeof input.experience === "string") next.experience = input.experience.slice(0, 400);
  if (typeof input.capacity === "string") next.capacity = input.capacity.slice(0, 200);
  if (typeof input.motorVehiclePlant === "string") next.motorVehiclePlant = input.motorVehiclePlant.slice(0, 80);
  if (typeof input.abn === "string") next.abn = input.abn.slice(0, 20);
  if (typeof input.assessmentDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.assessmentDate)) next.assessmentDate = input.assessmentDate;
  if (typeof input.operatingJurisdictions === "string") next.operatingJurisdictions = input.operatingJurisdictions.slice(0, 80);
  if (typeof input.licenceJurisdiction === "string") next.licenceJurisdiction = input.licenceJurisdiction.slice(0, 40);
  if (typeof input.performanceSecurityCapacity === "string") next.performanceSecurityCapacity = input.performanceSecurityCapacity.slice(0, 80);
  if (typeof input.otherCompetencies === "string") next.otherCompetencies = input.otherCompetencies.slice(0, 240);
  if (typeof input.workersCompJurisdiction === "string") next.workersCompJurisdiction = input.workersCompJurisdiction.slice(0, 40);
  if (Array.isArray(input.licences)) {
    next.licences = input.licences
      .filter((item) => item && typeof item.name === "string" && typeof item.jurisdiction === "string")
      .slice(0, 12)
      .map((item) => ({
        name: item.name.slice(0, 80),
        jurisdiction: item.jurisdiction.slice(0, 40),
        expiry: typeof item.expiry === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.expiry) ? item.expiry : undefined,
      }));
  }
  for (const key of ["plExpiry", "piExpiry", "wcExpiry", "electricalLicenceExpiry"] as const) {
    if (typeof input[key] === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input[key] as string)) next[key] = input[key];
  }
  applyUnknownBooleans(next);
  applyExpiries(next);
  return next;
}

function applyUnknownBooleans(profile: Partial<CompanyProfile>): void {
  if (profile.workersCompStatus === "yes") profile.workersComp = true;
  if (profile.workersCompStatus === "no") profile.workersComp = false;
  if (profile.iso9001Status === "yes") profile.iso9001 = true;
  if (profile.iso9001Status === "no") profile.iso9001 = false;
  if (profile.iso45001Status === "yes") profile.iso45001 = true;
  if (profile.iso45001Status === "no") profile.iso45001 = false;
  if (profile.iso14001Status === "yes") profile.iso14001 = true;
  if (profile.iso14001Status === "no") profile.iso14001 = false;
  if (profile.electricalLicenceStatus === "yes") profile.electricalLicence = true;
  if (profile.electricalLicenceStatus === "no") profile.electricalLicence = false;
  if (profile.siteVisitStatus === "yes") profile.siteVisitAttended = true;
  if (profile.siteVisitStatus === "no" || profile.siteVisitStatus === "unknown") profile.siteVisitAttended = false;
  if (
    profile.publicLiability === "unknown" ||
    profile.professionalIndemnity === "unknown" ||
    profile.workersCompStatus === "unknown" ||
    profile.iso9001Status === "unknown"
  ) {
    profile.profileUnknown = profile.profileUnknown ?? false;
  }
}

function correctClosingSummary(summary: string, dates: Array<{ id: string; value: string }>): string {
  const closing = dates.find((item) => item.id === "closing")?.value ?? "";
  if (!/\d{1,2}\s+\w+\s+20\d{2}|20\d{2}-\d{2}-\d{2}/.test(closing)) return summary;
  const time = closing.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i)?.[0];
  if (time && !summary.toLowerCase().includes(time.toLowerCase().replace(/\s+/g, " ")) && /clos/i.test(summary)) {
    return `${summary.trim()} The controlling closing is ${closing}.`.trim();
  }
  if (!/revised closing|closing date.{0,48}not (?:stated|specified|extracted|clear)/i.test(summary)) return summary;
  return `${summary.replace(/[^.?!]*(?:revised closing|closing date)[^.?!]*not (?:stated|specified|extracted|clear)[^.?!]*[.?!]/gi, "").trim()} The controlling closing is ${closing}.`.trim();
}

function alignInsuranceRiskAdvice(
  flags: AnalysisReport["redFlags"],
  profile: CompanyProfile,
  compliance: AnalysisReport["compliance"],
): AnalysisReport["redFlags"] {
  return flags.map((flag) => {
    const text = `${flag.title} ${flag.detail}`;
    if (!/public liability|professional indemnity|workers compensation|certificate of currency|insurance premium/i.test(flag.title)) return flag;
    if (!/public liability|insurance|premium|cover/i.test(text)) return flag;
    if (/exclusion|indemnity scope|limitation of liability/i.test(text) && !/increase|premium/i.test(text)) return flag;
    const meets = compliance.some((item) => item.coverageComparison === "meets" || /Profile says current|Profile meets/i.test(item.detail));
    const held = profileLiabilityMillions(profile);
    const neededFromCompliance = compliance
      .map((item) => Number(`${item.requirement} ${item.detail}`.match(/\$?\s*(\d+(?:\.\d+)?)\s*(?:million|m)\b/i)?.[1] ?? ""))
      .find((value) => Number.isFinite(value) && value > 0);
    const needed = Number(text.match(/\$?\s*(\d+(?:\.\d+)?)\s*(?:million|m)\b/i)?.[1] ?? neededFromCompliance ?? "");
    const sufficient = meets || (Number.isFinite(needed) && needed > 0 && held >= needed) || (held > 0 && (!Number.isFinite(needed) || needed <= 0) && meets);
    if (!sufficient && !(held > 0 && meets)) return flag;
    if (!sufficient) return flag;
    if (!/increase|premium|higher cover|raise cover/i.test(text)) return flag;
    return {
      ...flag,
      detail: "Attach the current certificate of currency. The profile already meets the recorded cover threshold.",
    };
  });
}

function applyExpiries(profile: Partial<CompanyProfile>): void {
  const today = new Date().toISOString().slice(0, 10);
  const expired = (value?: string) => Boolean(value && value < today);
  if (expired(profile.plExpiry) && profile.publicLiability !== "unknown") profile.publicLiability = "none";
  if (expired(profile.piExpiry) && profile.professionalIndemnity !== "unknown") profile.professionalIndemnity = "none";
  if (expired(profile.wcExpiry) && profile.workersCompStatus !== "unknown") {
    profile.workersComp = false;
    profile.workersCompStatus = "no";
  }
  if (expired(profile.electricalLicenceExpiry) && profile.electricalLicenceStatus !== "unknown") {
    profile.electricalLicence = false;
    profile.electricalLicenceStatus = "no";
  }
}
