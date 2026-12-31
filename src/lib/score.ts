import { resolveCommercialAddendumChain } from "./addendum-chain";
import { applyCurrentActions } from "./current-actions";
import { sanitiseReportText } from "./text-hygiene";
import { repairReportCitations } from "./citation-repair";
import { extractBlankFormFields } from "./form-fields";
import {
  carriedByOtherParty,
  collectInsuranceResponsibility,
  clauseImposesOnTenderer,
  coverageLabel,
  coverageState,
  insuranceTypesOf,
  otherPartyForType,
  otherPartyHolds,
} from "./insurance";
import { classifyReturnable } from "./llm-merge";
import { shortTitle } from "./requirement-extract";
import { deriveTitle } from "./derive-title";
import { parseAuDate, profileLiabilityMillions, type ParsedTender } from "./parser";
import type { Citation } from "./types";
import { BASELINE_OVERRIDE_SUMMARY, daysUntilClose, isBaselineOnlyOverride, summaryCounts } from "./report-facts";
import {
  type AnalysisReport,
  type CompanyProfile,
  type ComplianceItem,
  type ComplianceStatus,
  type FindingClass,
  type MissingDocumentWarning,
  type PageText,
  type PiLevel,
  type Verdict,
} from "./types";

export function buildReport(options: {
  parsed: ParsedTender;
  profile: CompanyProfile;
  fileName: string;
  fileNames?: string[];
  pageCount: number;
  source: "upload" | "sample";
  engine: "deterministic" | "hybrid";
  llmSummary?: string;
  briefing?: AnalysisReport["briefing"];
  missingDocuments?: MissingDocumentWarning | null;
  unreadDocuments?: string[];
  pagesNotAnalysed?: number;
  unreadPages?: string[];
  pages?: PageText[];
}): AnalysisReport {
  const { parsed, profile } = options;
  const pages = options.pages ?? [];
  const splitMissing = splitOnRequestDocuments(options.missingDocuments ?? null, pages);
  const compliance = applyAttendanceState(
    dropOtherPartyInsurance(
      withRegistrationGap(
        withMissingInformation(
          dedupeCompliance(deriveAiInsurance(withObligations(buildCompliance(parsed, profile), parsed.obligations ?? [], profile), parsed, profile, pages)),
          splitMissing.missing,
        ),
      ),
      pages,
    ),
    profile,
  );
  const formFields = extractBlankFormFields(pages).filter(
    (field) => !compliance.some((item) => item.requirement.toLowerCase() === field.requirement.toLowerCase()),
  );
  compliance.push(...formFields);
  parsed.redFlags = resolveCommercialAddendumChain(parsed.redFlags, pages);
  parsed.schedules = parsed.schedules.map((item) => {
    const requiredStatus = classifyReturnable(
      `${item.name}. ${item.description ?? ""}. ${item.citation?.excerpt ?? ""}`,
      item.requiredStatus,
      item.name,
    );
    const matched = (parsed.obligations ?? []).find(
      (obligation) => documentIdentity(obligation.requirement, item.name),
    );
    const source = `${item.name}. ${item.description ?? ""}. ${item.citation?.excerpt ?? ""}`;
    const classified = classifyReturnable(source, item.requiredStatus, item.name);
    const ownConditional = /\b(?:if applicable|where applicable|where subcontracting|if subcontracting|if imported fill|if the tenderer proposes)\b/i.test(item.citation?.excerpt ?? "");
    const status =
      matched?.findingClass === "hard_blocker" && !ownConditional
        ? "required"
        : classified === "optional" || classified === "conditional"
          ? classified
          : requiredStatus;
    const ruledOut = profileRulesOut(profile, `${item.name} ${item.description ?? ""} ${item.citation?.excerpt ?? ""}`);
    const nextStatus = ruledOut ? "conditional" : status;
    return {
      ...item,
      requiredStatus: nextStatus,
      required: nextStatus === "required",
      description: ruledOut ? `N/A — the profile rules this condition out. ${item.description ?? ""}`.trim() : item.description,
    };
  });
  const withAlternatives = compliance.map((item) => applyAlternativePath(item, profile));
  const scored = scoreTender(parsed, profile, withAlternatives, splitMissing.missing);

  const reportWithoutActions: AnalysisReport = {
    id: reportId(options.fileName, parsed.reference),
    source: options.source,
    fileName: options.fileName,
    fileNames: options.fileNames?.length ? options.fileNames : [options.fileName],
    pageCount: options.pageCount,
    analysedAt: new Date().toISOString(),
    engine: options.engine,
    analysisMode: options.engine === "hybrid" ? "ai" : "parser",
    preview: false,
    fictionalSample: options.source === "sample",
    tenderTitle: deriveTitle(parsed.tenderTitle),
    principal: parsed.principal,
    reference: parsed.reference,
    verdict: scored.verdict,
    score: scored.score,
    reasons: scored.reasons,
    blockers: scored.blockers,
    hardBlockers: scored.hardBlockers,
    hardBlockerOverride: scored.hardBlockerOverride,
    dates: parsed.dates,
    compliance: withAlternatives,
    schedules: parsed.schedules,
    redFlags: parsed.redFlags,
    redFlagCount: parsed.redFlags.length,
    ...summaryCounts({
      compliance: withAlternatives,
      hardBlockers: scored.hardBlockers,
      highRedFlagCount: parsed.redFlags.filter((flag) => flag.severity === "high").length,
      redFlags: parsed.redFlags,
      schedules: parsed.schedules,
    }),
    briefing: options.briefing ?? null,
    summary: options.llmSummary?.trim() || defaultSummary(parsed, scored.verdict, scored.score, scored.blockers),
    timezoneNote: parsed.timezoneNote,
    timezoneLabel: parsed.timezoneLabel,
    missingDocuments: splitMissing.missing,
    incompletePack: Boolean(splitMissing.missing),
    onRequestDocuments: splitMissing.onRequest,
    calendarOmittedReturnables: parsed.schedules.filter((item) => item.requiredStatus === "optional").map((item) => item.name),
    profileMeetsEvidenceOutstanding: withAlternatives.filter((item) => item.coverageComparison === "meets" || /Profile says current|Profile meets/i.test(item.detail)).length,
    unreadDocuments: options.unreadDocuments ?? [],
    pagesNotAnalysed: options.pagesNotAnalysed ?? 0,
    unreadPages: options.unreadPages ?? [],
    evaluationCriteria: parsed.evaluationCriteria ?? [],
    assessmentDate: profile.assessmentDate,
    jurisdiction: parsed.jurisdiction,
    siteVisitAttended: Boolean(profile.siteVisitAttended || profile.siteVisitStatus === "yes"),
    contractForm: parsed.contractForm ?? null,
    issuingOrganisation: parsed.issuingOrganisation ?? parsed.principal,
    headContractPrincipal: parsed.headContractPrincipal ?? null,
    secondaryChecks: parsed.secondaryChecks ?? [],
    analysisLabel: options.engine === "hybrid" ? "AI extraction, quotes verified" : "AU/WA procurement parser",
    disclaimer:
      "BidCheck AU is a decision aid for estimators. It does not replace a full commercial and legal review of the RFT, addenda, or Conditions of Contract. Always verify every extracted date, insurance threshold and returnable against the original PDF before lodging.",
  };
  const cleaned = applyCurrentActions(repairReportCitations(reportWithoutActions, pages));
  cleaned.dates = cleaned.dates.map((item) => {
    const hasTime = Boolean(item.time) || /\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b/i.test(item.value);
    return hasTime ? item : { ...item, timezone: null };
  });
  cleaned.compliance = cleaned.compliance.map((item) => verbatimCitation(item.citation, pages) ? item : { ...item, citation: item.citation ? { ...item.citation, excerpt: "" } : null });
  cleaned.schedules = cleaned.schedules.map((item) => verbatimCitation(item.citation, pages) ? item : { ...item, citation: item.citation ? { ...item.citation, excerpt: "" } : null });
  cleaned.redFlags = cleaned.redFlags.map((item) => verbatimCitation(item.citation, pages) ? item : { ...item, citation: item.citation ? { ...item.citation, excerpt: "" } : null });
  return sanitiseReportText(cleaned);
}

function verbatimCitation(citation: Citation | null | undefined, pages: PageText[]): boolean {
  if (!citation?.excerpt?.trim()) return false;
  const needle = citation.excerpt.replace(/\s+/g, " ").trim().toLowerCase();
  if (needle.length < 8) return false;
  return pages.some((page) => page.text.replace(/\s+/g, " ").toLowerCase().includes(needle.slice(0, Math.min(needle.length, 80))));
}

function reportId(fileName: string, reference: string | null): string {
  const base = `${reference ?? "rft"}-${fileName}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return base.slice(0, 72);
}

function item(
  partial: Omit<ComplianceItem, "findingClass"> & { findingClass: FindingClass },
): ComplianceItem {
  return partial;
}

function buildCompliance(parsed: ParsedTender, profile: CompanyProfile): ComplianceItem[] {
  const req = parsed.requirements;
  const items: ComplianceItem[] = [];
  const aiCanonical = Boolean(parsed.aiCanonical);

  if (req.abn) {
    const entered = (profile.abn ?? "").replace(/\s+/g, "");
    const abnEntered = /^\d{11}$/.test(entered);
    items.push(
      item({
        id: "abn",
        requirement: "ABN / ACN provided",
        category: "Identity",
        findingClass: "pre_award",
        status: "check",
        detail: abnEntered
          ? `The profile contains the identifier ${entered}. It still needs to be entered in and submitted with the relevant tender form.`
          : "The RFT requires a current ABN (and ACN if a company). Enter it on the relevant tender form. BidCheck cannot verify the register from the profile alone.",
        evidenceState: abnEntered ? "self_reported" : "unverified",
        citation: req.abnCitation,
      }),
    );
  }

  if (req.publicLiabilityMillions || req.publicLiabilityCitation) {
    const needed = req.publicLiabilityMillions;
    const held = profileLiabilityMillions(profile);
    let status: ComplianceStatus = "check";
    let detail = needed
      ? `RFT asks for Public Liability of $${needed} million. Attach a current certificate of currency showing at least that limit.`
      : "Public Liability is mentioned but no dollar limit was extracted. Check the insurance clause and attach a certificate of currency.";
    let findingClass: FindingClass = /not required|not mandatory|encouraged|desirable/i.test(req.publicLiabilityCitation?.excerpt ?? "")
      ? "desirable"
      : req.publicLiabilityStage;
    if (profile.profileUnknown || profile.publicLiability === "unknown") {
      status = "check";
      detail = "Your profile does not say whether Public Liability is held. Unknown cover is not treated as met.";
    } else if (needed != null) {
      if (held >= needed) {
        status = "check";
        detail = `Profile says current, certificate still to attach. Profile meets $${needed} million.`;
      } else if (held === 0 && findingClass !== "desirable") {
        status = "missing";
        findingClass = "hard_blocker";
        detail = req.publicLiabilityStage === "pre_award"
          ? `Zero baseline Public Liability cover — while the RFT checks certificates before award, operating without any baseline Public Liability is a commercial/statutory NO-GO for WA council tenders. The RFT requires $${needed} million.`
          : `Zero baseline Public Liability cover is a commercial/statutory NO-GO for WA council tenders. The RFT requires $${needed} million at tender lodgement.`;
      } else if (req.publicLiabilityStage === "pre_award") {
        status = "check";
        detail = `Increase PL to $${needed}M before contract award. Profile currently shows $${held} million, below the extracted minimum. This is a remediable Pre-Award Gap, not a lodgement gate.`;
      } else {
        status = "missing";
        detail = `Your profile shows $${held} million Public Liability, below the extracted $${needed} million minimum required at tender lodgement.`;
      }
    } else if (held === 0) {
      status = "missing";
      findingClass = "hard_blocker";
      detail =
        "Zero baseline Public Liability cover — while the RFT checks certificates before award, operating without any baseline Public Liability is a commercial/statutory NO-GO for WA council tenders.";
    }
    items.push(
      item({
        id: "pl",
        requirement: needed ? `Public Liability $${needed} million` : "Public Liability",
        category: "Insurance",
        findingClass,
        status,
        detail,
        citation: req.publicLiabilityCitation,
        selfReported: status === "check" && /Profile says current/.test(detail),
        evidenceState: /Profile says current/.test(detail) ? "self_reported" : "unverified",
        coverageComparison: /Profile says current|Profile meets/.test(detail) ? "meets" : profile.profileUnknown || profile.publicLiability === "unknown" ? "unknown" : needed != null && held < needed ? "below" : "unknown",
      }),
    );
  }

  if (req.workersComp) {
    const limit = req.workersCompMillions ? ` — not less than $${req.workersCompMillions} million` : "";
    const actNote = parsed.workersCompLegacyAct
      ? " This RFT cites the Workers' Compensation and Injury Management Act 1981 (WA), which was superseded by the Workers' Compensation and Injury Management Act 2023 (WA) on 1 July 2024."
      : parsed.jurisdiction
        ? ` Confirm workers compensation cover meets the legislation that applies in ${parsed.jurisdiction}.`
        : " Confirm cover meets the workers compensation legislation that applies where the Works are performed.";
    items.push(
      item({
        id: "wc",
        requirement: `Workers Compensation${parsed.jurisdiction ? ` (${parsed.jurisdiction})` : ""}${limit}`,
        category: "Insurance",
        findingClass: fieldUnknown(profile, profile.workersCompStatus) || profile.workersComp ? req.workersCompStage : "hard_blocker",
        status: fieldUnknown(profile, profile.workersCompStatus) ? "check" : workersCompCurrent(profile) ? "check" : profile.workersComp ? "check" : "missing",
        detail: fieldUnknown(profile, profile.workersCompStatus)
          ? "Your profile does not say whether Workers Compensation is held. Unknown cover is not treated as met."
          : workersCompCurrent(profile)
          ? `Profile says current, certificate still to attach. Workers Compensation is current on your profile.${
              req.workersCompMillions ? ` Confirm the policy limit meets $${req.workersCompMillions} million.` : ""
            }${actNote}`
          : profile.workersComp
          ? `Workers Compensation is marked as held on your profile (self-reported). Attach a current certificate of currency covering every worker on the Works.${
              req.workersCompMillions ? ` Confirm the policy limit meets $${req.workersCompMillions} million.` : ""
            }${actNote}`
          : profile.profileUnknown
            ? "Your profile does not say whether Workers Compensation is held. Unknown cover is not treated as met."
          : req.workersCompStage === "pre_award"
            ? `Zero baseline Workers' Compensation cover — while the RFT checks certificates before award, operating without any statutory Workers' Compensation is a commercial/statutory NO-GO for WA council tenders.${actNote}`
            : `Zero baseline Workers' Compensation cover is a commercial/statutory NO-GO for WA council tenders.${actNote}`,
        citation: req.workersCompCitation,
        selfReported: workersCompCurrent(profile),
        evidenceState: workersCompCurrent(profile) ? "self_reported" : "unverified",
        coverageComparison: workersCompCurrent(profile) ? "meets" : fieldUnknown(profile, profile.workersCompStatus) || profile.profileUnknown ? "unknown" : "below",
      }),
    );
  }

  const piNotRequired =
    (req.professionalIndemnityMillions == null &&
      /not required|not applicable|no professional indemnity/i.test(`${req.piCitation?.excerpt ?? ""}`)) ||
    /if held|only if held|held by the principal/i.test(`${req.piCitation?.excerpt ?? ""}`);
  if (!piNotRequired && (req.professionalIndemnityMillions || req.piCitation)) {
    const needed = req.professionalIndemnityMillions;
    const held = profilePiMillions(profile.professionalIndemnity);
    let status: ComplianceStatus = "check";
    let detail =
      "Professional Indemnity is mentioned but no dollar limit was extracted. Confirm whether design responsibility applies and attach a certificate of currency if PI is required.";
    if (profile.profileUnknown || profile.professionalIndemnity === "unknown") {
      status = "check";
      detail = "Your profile does not say whether Professional Indemnity is held. Unknown cover is not treated as met.";
    } else if (needed != null) {
      if (held >= needed) {
        status = "check";
        detail = `Profile says current, certificate still to attach. Profile meets $${needed} million PI.`;
      } else if (req.professionalIndemnityStage === "hard_blocker") {
        status = "missing";
        detail =
          held > 0
            ? `Your profile shows $${held} million Professional Indemnity, below the extracted $${needed} million minimum required at submission.`
            : `No Professional Indemnity limit is marked on your profile. The RFT requires $${needed} million at submission.`;
      } else {
        status = "check";
        detail =
          held > 0
            ? `Increase PI to $${needed}M before contract award. Profile currently shows $${held} million, below the extracted minimum.`
            : `Increase PI to $${needed}M before contract award if design responsibility applies. No Professional Indemnity limit is marked on your profile.`;
      }
    }
    items.push(
      item({
        id: "pi",
        requirement: needed ? `Professional Indemnity $${needed} million` : "Professional Indemnity",
        category: "Insurance",
        findingClass: req.professionalIndemnityStage === "hard_blocker" ? "hard_blocker" : "pre_award",
        status,
        detail,
        citation: req.piCitation,
        selfReported: /Profile says current/.test(detail),
        evidenceState: /Profile says current/.test(detail) ? "self_reported" : "unverified",
        coverageComparison: /Profile says current/.test(detail) ? "meets" : profile.profileUnknown || profile.professionalIndemnity === "unknown" ? "unknown" : needed != null && held < needed ? "below" : "unknown",
      }),
    );
  }

  if (req.addendumAcknowledgement) {
    items.push(
      item({
        id: "addendum-ack",
        requirement: "Signed acknowledgement of every issued addendum",
        category: "Lodgement",
        findingClass: "hard_blocker",
        status: "check",
        detail:
          "A signed acknowledgement of every issued addendum is mandatory at submission. Attach the signed Addendum 1 acknowledgement, and any later addendum acknowledgement, with the tender.",
        citation: req.addendumAcknowledgementCitation,
      }),
    );
  }

  const highRisk = parsed.redFlags.find((flag) => flag.id === "highrisk");
  if (highRisk) {
    const covered = Boolean(profile.highRiskWorkLicences);
    items.push(
      item({
        id: "highrisk",
        requirement: "High-risk work licences",
        category: "Licence",
        findingClass: covered ? "pre_award" : "hard_blocker",
        status: covered ? "check" : "missing",
        detail: covered
          ? "High-risk work licences are marked on the profile. Attach current scaffolding, dogging and rigging licences for the nominated crew."
          : "High-risk work licences are mandatory and are not marked on the profile. A missing mandatory licence is a lodgement risk.",
        citation: highRisk.citation,
      }),
    );
  }

  const portal = parsed.redFlags.find((flag) => flag.id === "portal");
  if (portal) {
    const noted = /portal|prequal/i.test(profile.prequalifications ?? "");
    items.push(
      item({
        id: "portal",
        requirement: "Prequalification portal status",
        category: "Prequalification",
        findingClass: "hard_blocker",
        status: "check",
        detail: noted
          ? "The profile notes a portal prequalification. This still requires a manual portal check. BidCheck cannot verify vendor-portal status from the uploaded PDFs."
          : "The tender requires a current vendor-portal prequalification at lodgement. This requires a manual portal check and is not verified from the uploaded documents.",
        citation: portal.citation,
      }),
    );
  }

  if (req.electricalLicence) {
    const covered = profile.electricalLicence || profile.tradeType === "electrical";
    items.push(
      item({
        id: "elec",
        requirement: parsed.jurisdiction && parsed.jurisdiction !== "WA"
          ? `Electrical contractor licence (${parsed.jurisdiction})`
          : parsed.jurisdiction === "WA"
            ? "Electrical contractor licence"
            : "Electrical contractor licence",
        category: "Licence",
        findingClass: covered || req.licenceStage === "pre_award" || /may be supplied|if held|encouraged|not mandatory|not required/i.test(req.electricalCitation?.excerpt ?? "") ? "pre_award" : "hard_blocker",
        status: "check",
        detail: covered
          ? "Electrical licence is marked on your profile. Attach a copy of the current Electrical Contractor licence, or the nominated subcontractor licence, with Schedule D."
          : "The RFT requires electrical licensing. If you are the civil head contractor, nominate a licensed electrical subcontractor and attach that licence. A missing mandatory electrical licence is a lodgement risk.",
        citation: req.electricalCitation,
      }),
    );
  }

  if (req.plumbingLicence) {
    items.push(
      item({
        id: "plumb",
        requirement: "Plumbing licence",
        category: "Licence",
        findingClass: req.licenceStage,
        status: profile.plumbingLicence ? "check" : req.licenceStage === "hard_blocker" ? "missing" : "check",
        detail: profile.plumbingLicence
          ? "Plumbing licence is marked on your profile. Attach a copy of the current plumbing licence."
          : "A plumbing licence is required and is not marked on your profile.",
        citation: req.plumbingCitation,
      }),
    );
  }

  if (req.licencesRequired) {
    items.push(
      item({
        id: "licences",
        requirement: "Licences and business registration",
        category: "Licence",
        findingClass: req.licenceStage,
        status: "check",
        detail:
          "The RFT asks for licences required to complete the contract and business registration. Attach current licence and registration evidence with the compliance response.",
        citation: req.licencesCitation,
      }),
    );
  }

  if (req.builderRegistration) {
    items.push(
      item({
        id: "builder",
        requirement: "Builder registration",
        category: "Licence",
        findingClass: req.licenceStage,
        status: profile.builderRegistration ? "check" : req.licenceStage === "hard_blocker" ? "missing" : "check",
        detail: profile.builderRegistration
          ? "Builder registration is marked on your profile. Attach current builder registration evidence."
          : "Builder registration is mentioned and is not marked on your profile.",
        citation: req.builderCitation,
      }),
    );
  }

  if (req.iso9001) {
    items.push(
      item({
        id: "iso9001",
        requirement: "ISO 9001 quality system",
        category: "Systems",
        findingClass: req.iso9001Required ? "hard_blocker" : "desirable",
        status: fieldUnknown(profile, profile.iso9001Status) ? "check" : profile.iso9001 ? "check" : req.iso9001Required ? "missing" : "check",
        detail: fieldUnknown(profile, profile.iso9001Status)
          ? "Your profile does not say whether ISO 9001 is held. Unknown is not treated as met or as none."
          : profile.iso9001
          ? "ISO 9001 is marked on your profile. Attach the current ISO 9001 certificate."
          : req.iso9001Required
            ? "ISO 9001 appears mandatory and is not marked on your profile. Attach certification or treat this as a conformance gap."
            : "ISO 9001 is desirable. Absence is unlikely to make the tender non-conforming, but it may cost qualitative points.",
        citation: req.iso9001Citation,
      }),
    );
  }

  if (req.iso45001) {
    items.push(
      item({
        id: "iso45001",
        requirement: "ISO 45001 / WHS management system",
        category: "Systems",
        findingClass: req.iso45001Required ? "hard_blocker" : "desirable",
        status: fieldUnknown(profile, profile.iso45001Status) ? "check" : profile.iso45001 ? "check" : req.iso45001Required ? "missing" : "check",
        detail: fieldUnknown(profile, profile.iso45001Status)
          ? "Your profile does not say whether ISO 45001 is held. Unknown is not treated as met or as none."
          : profile.iso45001
          ? "ISO 45001 is marked on your profile. Attach the current ISO 45001 certificate and WHS system summary."
          : req.iso45001Required
            ? "ISO 45001 is mandatory and is not marked on your profile. Attach the current certificate or treat this as a conformance gap."
            : "A WHS system is expected. ISO 45001 is desirable on this RFT unless the clause makes it mandatory. Attach the WHS management system evidence requested in the schedules.",
        citation: req.iso45001Citation,
      }),
    );
  }

  if (req.iso14001) {
    items.push(
      item({
        id: "iso14001",
        requirement: "ISO 14001 environmental system",
        category: "Systems",
        findingClass: req.iso14001Required ? "hard_blocker" : "desirable",
        status: fieldUnknown(profile, profile.iso14001Status) ? "check" : profile.iso14001 ? "check" : req.iso14001Required ? "missing" : "check",
        detail: fieldUnknown(profile, profile.iso14001Status)
          ? "Your profile does not say whether ISO 14001 is held. Unknown is not treated as met or as none."
          : profile.iso14001
            ? "ISO 14001 is marked on your profile. Attach the current certificate."
            : req.iso14001Required
              ? "ISO 14001 appears mandatory and is not marked on your profile."
              : "ISO 14001 is desirable on this RFT unless the clause makes it mandatory.",
        citation: req.iso14001Citation,
      }),
    );
  }

  if (req.motorVehiclePlant) {
    items.push(
      item({
        id: "motor",
        requirement: req.motorVehiclePlantMillions
          ? `Motor vehicle / mobile plant third party $${req.motorVehiclePlantMillions} million`
          : "Motor vehicle / mobile plant insurance",
        category: "Insurance",
        findingClass: "pre_award",
        status: "check",
        detail: fieldUnknown(profile, profile.motorVehiclePlantStatus)
          ? "Your profile does not say whether motor vehicle or mobile plant cover is held. Unknown is not treated as met."
          : profile.motorVehiclePlant && !/^unknown$/i.test(profile.motorVehiclePlant)
            ? `Motor vehicle / plant cover is noted on the profile (${profile.motorVehiclePlant}). Attach a current certificate of currency.`
            : /^unknown$/i.test(profile.motorVehiclePlant ?? "")
              ? "Motor vehicle / plant cover is unknown on the profile. Unknown is not treated as met."
            : "The RFT asks for motor vehicle or mobile plant third-party cover. Confirm the limit and attach a certificate of currency.",
        citation: req.motorVehiclePlantCitation,
      }),
    );
  }

  if (req.contractWorks && !req.contractWorksByHeadContractor && !/held by the principal|if held|not required of the tenderer|not required to arrange/i.test(req.contractWorksCitation?.excerpt ?? "")) {
    items.push(
      item({
        id: "contract-works",
        requirement: "Contract works insurance",
        category: "Insurance",
        findingClass: "pre_award",
        status: "check",
        detail: "Contract works insurance is called up as the tenderer's obligation. Confirm who maintains the policy and attach evidence before award.",
        citation: req.contractWorksCitation,
      }),
    );
  }

  if (req.qualitySystem) {
    items.push(
      item({
        id: "quality",
        requirement: "Quality assurance / quality system",
        category: "Systems",
        findingClass: "desirable",
        status: "check",
        detail: profile.iso9001
          ? "ISO 9001 is marked on your profile. Attach the certificate and confirm it satisfies the RFT quality assurance requirement."
          : "The RFT calls up quality assurance or a quality system. Attach your QA manual, ISO certificate or equivalent evidence before lodgement.",
        citation: req.qualityCitation,
      }),
    );
  }

  if (req.siteInduction) {
    items.push(
      item({
        id: "induction",
        requirement: "Principal / site safety induction",
        category: "WHS",
        findingClass: "pre_award",
        status: "check",
        detail:
          "The RFT requires project, contractor or Principal/Shire induction before work starts. Diary the induction and keep attendance evidence for mobilisation.",
        citation: req.inductionCitation,
      }),
    );
  }

  if (req.whiteCard) {
    items.push(
      item({
        id: "whitecard",
        requirement: "Construction induction (White Card)",
        category: "WHS",
        findingClass: "pre_award",
        status: "check",
        detail: "All site workers need a current White Card. Attach White Card evidence in the WHS schedule.",
        citation: req.whiteCardCitation,
      }),
    );
  }

  if (req.buyLocal) {
    items.push(
      item({
        id: "buylocal",
        requirement: "WA Buy Local declaration",
        category: "WA procurement",
        findingClass: "desirable",
        status: "check",
        detail: profile.waBased
          ? "WA-based — still requires completed Regional Price Preference / Buy Local declaration form. Attach the completed declaration; WA location alone is not evidence."
          : "Buy Local applies. Complete the declaration and do not claim WA content that cannot be evidenced.",
        citation: req.buyLocalCitation,
      }),
    );
  }

  if (req.regionalPreference) {
    items.push(
      item({
        id: "regional",
        requirement: "Regional Price Preference",
        category: "WA procurement",
        findingClass: "desirable",
        status: "check",
        detail: profile.regionalWa
          ? "Regional WA is marked. Still complete the Regional Price Preference / Buy Local declaration and keep evidence of the regional definition before claiming the preference."
          : "A regional preference is mentioned. Metro and interstate tenderers should price without assuming the preference, and still lodge the declaration if the RFT requires it.",
        citation: req.regionalCitation,
      }),
    );
  }

  if (req.waMention && !profile.waBased && parsed.jurisdiction === "WA") {
    const citation = parsed.requirements.buyLocalCitation ?? parsed.requirements.regionalCitation;
    if (citation?.excerpt) {
      items.push(
        item({
          id: "wabased",
          requirement: "WA delivery capability",
          category: "WA procurement",
          findingClass: "desirable",
          status: "check",
          detail: "The documents ask tenderers to address Western Australian delivery capability.",
          citation,
        }),
      );
    }
  }

  if (!aiCanonical) return items;
  return reconcileLegacyRows(items.filter((row) => row.category !== "Insurance" && row.category !== "Licence"), parsed);
}

function reconcileLegacyRows(items: ComplianceItem[], parsed: ParsedTender): ComplianceItem[] {
  const kept: ComplianceItem[] = [];
  for (const row of items) {
    if (row.category !== "Insurance" && row.category !== "Licence") {
      kept.push(row);
      continue;
    }
    const citationText = `${row.requirement}. ${row.detail}`;
    const carriedByOtherParty = Boolean(legacyTypesOf(row.requirement)[0] && otherPartyHolds(citationText) && legacyTypesOf(citationText).includes(legacyTypesOf(row.requirement)[0]));
    const insuranceType = legacyTypesOf(row.requirement)[0] ?? null;
    const matchingFinding = (parsed.obligations ?? []).find((item) => legacyTypesOf(`${item.requirement} ${item.detail} ${item.citation.excerpt}`).includes(insuranceType ?? ""));
    const findingText = matchingFinding ? `${matchingFinding.requirement} ${matchingFinding.detail} ${matchingFinding.citation.excerpt}` : "";
    const sourceText = `${findingText} ${parsed.obligations?.map((item) => item.citation.excerpt).join(" ") ?? ""}`;
    const carriedByFinding = otherPartyHolds(sourceText) && legacyTypesOf(sourceText).includes(insuranceType ?? "");
    const citationMentionsType = insuranceType ? new RegExp(insuranceType.replace(/_/g, "[\\s'-]*"), "i").test(row.citation?.excerpt ?? "") : false;
    const mentioned = Boolean(matchingFinding) && citationMentionsType;
    if (carriedByOtherParty || carriedByFinding || !mentioned) {
      parsed.secondaryChecks = [
        ...(parsed.secondaryChecks ?? []),
        { id: `secondary-${row.id}`, requirement: row.requirement, detail: row.detail, citation: row.citation },
      ];
      continue;
    }
    kept.push(row);
  }
  return kept;
}

function deriveAiInsurance(items: ComplianceItem[], parsed: ParsedTender, profile: CompanyProfile, pages: PageText[]): ComplianceItem[] {
  if (!parsed.aiCanonical) return items;
  const next = [...items];
  for (const obligation of parsed.obligations ?? []) {
    const types = insuranceTypesOf(obligation.requirement);
    if (!types.length) continue;
    for (const type of types) {
      if (!clauseImposesOnTenderer(obligation.requirement, obligation.citation.excerpt, type)) continue;
      const carried = carriedByOtherParty(type, pages, `${obligation.requirement} ${obligation.citation.excerpt}`);
      if (carried) continue;
      if (next.some((item) => insuranceTypesOf(item.requirement).includes(type))) continue;
      const comparison = coverageState(type, profile, `${obligation.requirement} ${obligation.detail}`);
      next.push({
        id: `ai-${type.replace(/\s+/g, "-")}`,
        requirement: type.replace(/\b\w/g, (char) => char.toUpperCase()),
        category: "Insurance",
        findingClass: obligation.findingClass,
        status: "check",
        detail:
          comparison === "meets"
            ? `Profile says current, certificate still to attach. Coverage comparison: meets.`
            : `Confirm coverage against the tender requirement. Coverage comparison: ${coverageLabel(comparison)}.`,
        citation: obligation.citation,
        selfReported: comparison === "meets",
        evidenceState: comparison === "meets" ? "self_reported" : "unverified",
        coverageComparison: comparison,
      });
    }
  }
  return next.filter((item) => {
    if (item.category !== "Insurance") return true;
    const type = insuranceTypesOf(item.requirement)[0];
    return !(type && carriedByOtherParty(type, pages, `${item.requirement}. ${item.detail}`));
  });
}

function dropOtherPartyInsurance(items: ComplianceItem[], pages: PageText[]): ComplianceItem[] {
  const notes: ComplianceItem[] = [];
  const kept: ComplianceItem[] = [];
  for (const item of items) {
    if (item.category !== "Insurance") {
      kept.push(item);
      continue;
    }
    const type = insuranceTypesOf(item.requirement)[0] ?? insuranceTypesOf(item.detail)[0];
    const carried = type ? carriedByOtherParty(type, pages, `${item.requirement}. ${item.detail}`) : null;
    if (!carried) {
      kept.push(item);
      continue;
    }
    notes.push({
      id: `carried-${item.id}`,
      requirement: item.requirement,
      category: "Insurance responsibility",
      findingClass: "desirable",
      status: "check",
      detail: `${carried.party} maintains this insurance. It is not a tenderer submission requirement.`,
      citation: item.citation,
      carriedBy: carried.party,
    });
  }
  for (const carried of collectInsuranceResponsibility(pages)) {
    if (notes.some((item) => insuranceTypesOf(item.requirement).includes(carried.type))) continue;
    if (kept.some((item) => item.category === "Insurance" && insuranceTypesOf(item.requirement).includes(carried.type))) continue;
    notes.push({
      id: `carried-${carried.type.replace(/\s+/g, "-")}`,
      requirement: carried.type.replace(/\b\w/g, (char) => char.toUpperCase()),
      category: "Insurance responsibility",
      findingClass: "desirable",
      status: "check",
      detail: `${carried.party} maintains this insurance. It is not a tenderer submission requirement.`,
      citation: null,
      carriedBy: carried.party,
    });
  }
  return [...kept, ...notes];
}

function dedupeCompliance(items: ComplianceItem[]): ComplianceItem[] {
  const kept: ComplianceItem[] = [];
  for (const item of items) {
    if (kept.some((existing) => existing.requirement.toLowerCase() === item.requirement.toLowerCase())) continue;
    kept.push(item);
  }
  return kept;
}

function withRegistrationGap(items: ComplianceItem[]): ComplianceItem[] {
  const registration = items.find((item) => item.kind === "registration_required" && item.status !== "pass");
  if (!registration) return items;
  if (items.some((item) => item.id === "unconfirmed-registration")) return items;
  return [
    {
      id: "unconfirmed-registration",
      requirement: "Registration status unconfirmed",
      category: "Unconfirmed information",
      findingClass: "unconfirmed_information",
      status: "check",
      detail: `${registration.requirement} cannot be confirmed from the uploaded documents.`,
      citation: registration.citation,
      kind: "registration_required",
    },
    ...items,
  ];
}

function assessmentDate(profile: CompanyProfile): Date {
  if (profile.assessmentDate && /^\d{4}-\d{2}-\d{2}$/.test(profile.assessmentDate)) {
    const [year, month, day] = profile.assessmentDate.split("-").map(Number);
    return new Date(year, month - 1, day);
  }
  return new Date();
}

function withObligations(items: ComplianceItem[], obligations: ParsedTender["obligations"], profile?: CompanyProfile): ComplianceItem[] {
  const next = [...items];
  for (const obligation of obligations ?? []) {
    const match = next.find((item) => item.requirement.toLowerCase() === obligation.requirement.toLowerCase()
      || tokenOverlap(item.requirement, obligation.requirement) >= 0.72);
    if (match) {
      match.findingClass = obligation.kind === "registration_required" && obligation.findingClass === "hard_blocker" ? "pre_award" : obligation.findingClass;
      match.citation = obligation.citation ?? match.citation;
      match.kind = obligation.kind ?? match.kind;
      continue;
    }
    const insuranceType = insuranceTypesOf(obligation.requirement)[0];
    if (insuranceType && otherPartyForType(`${obligation.requirement}. ${obligation.detail}`, insuranceType)) {
      continue;
    }
    const evaluated = profile ? evaluateObligation(obligation, profile) : { status: "check" as const, detail: obligation.detail, selfReported: false };
    const findingClass = obligation.kind === "registration_required" && obligation.findingClass === "hard_blocker" ? "pre_award" : obligation.findingClass;
    next.push({
      id: `ob-${obligation.id}`,
      requirement: obligation.requirement,
      title: shortTitle(obligation.requirement),
      category: findingClass === "pre_award" ? "Pre-award" : findingClass === "post_award" ? "Post-award" : "Submission",
      findingClass,
      status: evaluated.status,
      detail: evaluated.detail,
      citation: obligation.citation,
      selfReported: evaluated.selfReported,
      profileCheck: obligation.profileCheck ?? "document",
      evidenceState: evaluated.selfReported ? "self_reported" : "unverified",
      kind: obligation.kind,
    });
  }
  return next;
}

export function withMissingInformation(items: ComplianceItem[], missing: MissingDocumentWarning | null): ComplianceItem[] {
  if (!missing) return items;
  const rows = (missing.items?.length
    ? missing.items
    : missing.references.map((text) => ({ text, citation: missing.citation ?? null, name: text, explanation: `${text} was referenced but not supplied.` }))
  ).map((entry, index) => ({
    id: index === 0 ? "missing-docs" : `missing-docs-${index + 1}`,
    requirement: entry.name ?? entry.text,
    category: "Missing Information",
    findingClass: "missing_information" as const,
    status: "check" as const,
    detail: entry.explanation ?? `${entry.name ?? entry.text} was referenced but not supplied.`,
    citation: entry.citation,
  }));
  return [...rows, ...items];
}

function scoreTender(
  parsed: ParsedTender,
  profile: CompanyProfile,
  compliance: ComplianceItem[],
  missingDocuments: MissingDocumentWarning | null,
): {
  score: number;
  verdict: Verdict;
  reasons: string[];
  blockers: string[];
  hardBlockers: string[];
  hardBlockerOverride: boolean;
} {
  let score = 82;
  const reasons: string[] = [];
  const blockers: string[] = [];
  const hardBlockers: string[] = [];

  const closing = parsed.dates.find((item) => item.id === "closing");
  const closingDate = closing ? parseAuDate(closing.value) : null;
  if (closing?.verificationWarning) {
    reasons.push(closing.verificationWarning);
  }
  if (closingDate) {
    const days = daysUntilClose(closingDate, assessmentDate(profile));
    if (days < 0) {
      score -= 45;
      const message = "The extracted closing date appears to have already passed.";
      blockers.push(message);
      hardBlockers.push(message);
    } else if (days <= 7) {
      score -= 12;
      reasons.push(`Only ${days} day${days === 1 ? "" : "s"} remain until the extracted close — treat this as a rush bid.`);
    } else if (days <= 14) {
      score -= 6;
      reasons.push(`${days} days remain until close. Confirm estimator and subcontractor availability.`);
    } else {
      reasons.push(`${days} days remain until the extracted closing date.`);
    }
  } else if (!closing?.verificationWarning) {
    score -= 4;
    reasons.push("Closing date was not cleanly extracted. Check the cover and lodgement clause before committing bid time.");
  }

  const briefing = parsed.dates.find((item) => item.id === "briefing" && (item.mandatory || profile.siteVisitAttended || profile.siteVisitStatus === "yes"));
  if (briefing) {
    const briefingDate = parseAuDate(briefing.value);
    if (briefingDate && briefingDate.getTime() < assessmentDate(profile).getTime() - 86_400_000) {
      if (profile.siteVisitStatus === "yes" || profile.siteVisitAttended) {
        reasons.push("The mandatory site visit date has passed. The profile records attendance — keep the sign-in evidence and verify it against the principal's register.");
      } else {
        score -= 28;
        const message = "The mandatory briefing or site visit date appears to have passed. A non-attendee is often non-conforming.";
        blockers.push(message);
        hardBlockers.push(message);
      }
    } else {
      reasons.push("A mandatory briefing or site visit is required. Diary the attendance and keep the sign-in evidence.");
    }
  }

  for (const row of compliance) {
    if (row.status === "missing") {
      score -= row.category === "Insurance" || row.category === "Licence" ? 16 : 8;
      const message = `${row.requirement}: ${row.detail}`;
      blockers.push(message);
      if (row.findingClass === "hard_blocker") hardBlockers.push(message);
    } else if (row.status === "check") {
      if (!row.id.startsWith("ob-")) score -= 2;
    } else {
      score += 1;
    }
  }

  const seenRisks = new Set<string>();
  let commercialDeduction = 0;
  for (const flag of parsed.redFlags) {
    const key = flag.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seenRisks.has(key)) continue;
    seenRisks.add(key);
    if (flag.severity === "high") commercialDeduction += 5;
    if (flag.severity === "medium") commercialDeduction += 2;
  }
  score -= Math.min(12, commercialDeduction);

  if (parsed.schedules.length >= 8) {
    reasons.push(`${parsed.schedules.length} returnable schedules were identified. Allow production time, not just pricing time.`);
  } else if (parsed.schedules.length > 0) {
    reasons.push(`${parsed.schedules.length} returnable schedules were identified.`);
  }

  if (profile.tradeType === "electrical" && parsed.requirements.electricalLicence) {
    reasons.push("Your trade profile matches the electrical licensing called up in the RFT.");
    score += 3;
  }
  if (profile.tradeType === "civil" || profile.tradeType === "earthmoving") {
    reasons.push("Civil / earthmoving profile is a reasonable fit if the scope is pavement, drainage or bulk earthworks.");
  }

  const highFlags = parsed.redFlags.filter((flag) => flag.severity === "high");
  if (highFlags.length) {
    reasons.push(`Commercial red flags to price: ${summariseRisks(highFlags)}.`);
  }

  for (const date of parsed.dates) {
    if (date.calendarNote && /is a /.test(date.calendarNote) && date.citation) {
      const stated = date.citation.excerpt.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i)?.[1];
      const actual = date.calendarNote.match(/is a (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)/)?.[1];
      if (stated && actual && stated.toLowerCase() !== actual.toLowerCase()) {
        reasons.push(`${date.label}: ${date.calendarNote}. The RFT weekday was corrected from ${stated}.`);
      }
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  const highRisks = parsed.redFlags.filter((flag) => flag.severity === "high");
  const commercialNoGo = highRisks.length >= 3 && highRisks.every((flag) => /unlimited|uncapped|terminate for convenience|no limitation of liability/i.test(`${flag.title} ${flag.detail}`));
  const hardBlockerOverride = hardBlockers.length > 0;
  let verdict: Verdict = "GO";
  if (hardBlockerOverride || commercialNoGo) {
    verdict = "NO-GO";
    score = Math.min(score, 39);
  } else if (
    missingDocuments ||
    blockers.length >= 1 ||
    highRisks.length > 0 ||
    compliance.some((row) => row.status === "check" || row.status === "missing")
  ) {
    verdict = "CONDITIONAL";
  }

  const unresolvedMandatory = compliance
    .filter((row) => row.findingClass === "hard_blocker" && row.status !== "pass")
    .filter((row) => row.coverageComparison !== "meets" && !/profile says current|profile meets|marked on your profile/i.test(row.detail))
    .filter((row) => !(row.kind === "site_attendance" && (profile.siteVisitAttended || profile.siteVisitStatus === "yes")))
    .filter((row) => !hardBlockers.some((blocker) => blocker.includes(row.requirement)))
    .slice(0, 3);
  if (unresolvedMandatory.length) {
    reasons.unshift(
      `These mandatory requirements are not met or not confirmed: ${unresolvedMandatory.map((row) => `${requirementReasonName(row.requirement)} (${row.status === "missing" ? "not met" : "not confirmed"})`).join("; ")}.`,
    );
  }
  const preparation = compliance.filter((row) => row.id === "abn" && row.status !== "pass");
  if (preparation.length) {
    reasons.unshift("Preparation task: the ABN or ACN still needs to be entered on the tender form. This is not an unmet submission by itself.");
  }

  if (missingDocuments) {
    reasons.unshift(
      `${missingDocuments.references.length} referenced document${missingDocuments.references.length === 1 ? "" : "s"} ${missingDocuments.references.length === 1 ? "is" : "are"} missing from the uploaded pack. See Missing Information.`,
    );
  }

  if (hardBlockerOverride) {
    reasons.unshift(
      isBaselineOnlyOverride({ compliance, hardBlockerOverride })
        ? BASELINE_OVERRIDE_SUMMARY
        : `A mandatory submission requirement cannot be met. ${hardBlockers[0] ?? ""}`.trim(),
    );
  } else if (commercialNoGo) {
    reasons.unshift(`Named high-severity commercial risks need a commercial review decision: ${summariseRisks(highRisks)}.`);
  } else if (verdict === "GO") {
    reasons.unshift("No hard eligibility blocker was found against the company profile you entered.");
  } else if (highRisks.length && !missingDocuments) {
    reasons.unshift(`Commercial review is required for ${summariseRisks(highRisks)}.`);
  } else if (!missingDocuments) {
    reasons.unshift("The opportunity is bid-able if the open compliance checks and commercial flags are closed before lodgement.");
  }

  return {
    score,
    verdict,
    reasons: dedupeReasons(reasons).slice(0, 8),
    blockers: unique(blockers).slice(0, 8),
    hardBlockers: unique(hardBlockers),
    hardBlockerOverride,
  };
}

function defaultSummary(parsed: ParsedTender, verdict: Verdict, score: number, blockers: string[]): string {
  const close = shortClose(parsed.dates.find((item) => item.id === "closing")?.value ?? "closing date not extracted");
  const blockerText = blockers.length ? ` Blockers: ${blockers[0]}` : "";
  return `${parsed.principal} — ${parsed.tenderTitle}. Verdict ${verdict} at ${score}/100. ${close}.${blockerText}`;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function dedupeReasons(values: string[]): string[] {
  const kept: string[] = [];
  for (const value of unique(values)) {
    const contained = kept.some((existing) => existing.includes(value) || (value.length > 48 && value.includes(existing)));
    if (contained) continue;
    kept.push(value);
  }
  return kept;
}

function shortClose(value: string): string {
  const time = value.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i)?.[1]?.replace(/\s+/g, "");
  const zone = value.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase() ?? null;
  const named = value.match(
    /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)?\s*\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i,
  )?.[0]
    ?.replace(/\s+/g, " ")
    .trim();
  if (named) return ["Closes", time, zone, named].filter(Boolean).join(" ");
  return value.replace(/\s+/g, " ").trim();
}

export function profilePiMillions(level: PiLevel): number {
  if (level === "10m") return 10;
  if (level === "5m") return 5;
  if (level === "2m") return 2;
  return 0;
}

function fieldUnknown(profile: CompanyProfile, status: CompanyProfile["workersCompStatus"], fallbackUnknown = false): boolean {
  if (profile.profileUnknown) return true;
  if (status === "unknown") return true;
  return fallbackUnknown;
}

function workersCompCurrent(profile: CompanyProfile): boolean {
  if (!profile.workersComp && profile.workersCompStatus !== "yes") return false;
  if (!profile.wcExpiry) return true;
  const expiry = parseAuDate(profile.wcExpiry) ?? (/^\d{4}-\d{2}-\d{2}$/.test(profile.wcExpiry) ? new Date(`${profile.wcExpiry}T00:00:00`) : null);
  if (!expiry) return true;
  return expiry.getTime() >= assessmentDate(profile).getTime();
}

function evaluateObligation(
  obligation: { requirement: string; detail: string; profileCheck?: ComplianceItem["profileCheck"] },
  profile: CompanyProfile,
): { status: ComplianceItem["status"]; detail: string; selfReported: boolean } {
  const text = `${obligation.requirement} ${obligation.detail}`;
  if (obligation.profileCheck === "workers_compensation" && workersCompCurrent(profile)) {
    return { status: "check", detail: "Profile says current, certificate still to attach.", selfReported: true };
  }
  const threshold = Number(text.match(/\$?\s*(\d+(?:\.\d+)?)\s*(?:million|m)\b/i)?.[1] ?? "");
  if (obligation.profileCheck === "public_liability" && Number.isFinite(threshold) && profileLiabilityMillions(profile) >= threshold) {
    return { status: "check", detail: `Profile says current, certificate still to attach. Profile meets the $${threshold} million tender threshold.`, selfReported: true };
  }
  if (obligation.profileCheck === "electrical_licence" && profile.electricalLicence) {
    return { status: "check", detail: "Profile says current, certificate still to attach.", selfReported: true };
  }
  return { status: "check", detail: obligation.detail, selfReported: false };
}

function summariseRisks(flags: Array<{ title: string }>): string {
  const top = flags.slice(0, 3).map((flag) => flag.title);
  const rest = flags.length - top.length;
  return rest > 0 ? `${top.join(", ")} and ${rest} more` : top.join(", ");
}

function splitOnRequestDocuments(
  missing: MissingDocumentWarning | null,
  pages: PageText[],
): { missing: MissingDocumentWarning | null; onRequest: string[] } {
  if (!missing) return { missing: null, onRequest: [] };
  const haystack = pages.map((page) => page.text).join("\n");
  const onRequest: string[] = [];
  const required: string[] = [];
  for (const reference of missing.references) {
    const sentence = haystack.split(/(?<=[.\n])/).find((part) => part.toLowerCase().includes(reference.toLowerCase().slice(0, 18))) ?? "";
    if (/available on request/i.test(sentence) && !/must be submitted|with the tender|lodged with/i.test(sentence)) onRequest.push(reference);
    else required.push(reference);
  }
  if (!required.length) return { missing: null, onRequest };
  return {
    missing: {
      ...missing,
      references: required,
      items: missing.items?.filter((item) => required.some((name) => (item.name ?? item.text).toLowerCase() === name.toLowerCase())),
    },
    onRequest,
  };
}

function applyAttendanceState(items: ComplianceItem[], profile: CompanyProfile): ComplianceItem[] {
  const attended = profile.siteVisitStatus === "yes" || profile.siteVisitAttended === true;
  const attendance = items.filter((item) => item.kind === "site_attendance" || /site visit|site briefing|attendance register|sign(?:ing)? the register/i.test(item.requirement));
  const evidence = items.filter((item) => item.kind === "attendance_evidence");
  const others = items.filter((item) => !attendance.includes(item) && !evidence.includes(item));
  const merged = attendance.length
    ? [{
        ...attendance[0],
        kind: "site_attendance" as const,
        attendanceReported: attended,
        detail: attended
          ? "Profile says attended; retain attendance evidence. Reported complete pending confirmation."
          : attendance[0].detail,
      }]
    : [];
  return [...others, ...merged, ...evidence.map((item) => ({ ...item, kind: "attendance_evidence" as const }))];
}

function documentIdentity(left: string, right: string): boolean {
  return tokenOverlap(left, right) >= 0.6 || left.toLowerCase().includes(right.toLowerCase()) || right.toLowerCase().includes(left.toLowerCase());
}

function applyAlternativePath(item: ComplianceItem, profile: CompanyProfile): ComplianceItem {
  const text = `${item.requirement} ${item.detail}`;
  if (!/\bor equivalent\b|\balternatively\b|\bor a current\b/i.test(text)) return item;
  const satisfied =
    (/iso\s?9001/i.test(text) && profile.iso9001) ||
    (/public liability/i.test(text) && profile.publicLiability !== "none" && profile.publicLiability !== "unknown");
  if (!satisfied) return { ...item, alternativePath: text };
  return {
    ...item,
    alternativePath: "Profile satisfies another compliance path.",
    detail: `${item.detail} Alternative path not needed: the profile satisfies another accepted path.`,
  };
}

function profileRulesOut(profile: CompanyProfile, text: string): boolean {
  const profileText = `${profile.capacity ?? ""} ${profile.otherCompetencies ?? ""} ${profile.experience ?? ""}`;
  if (/subcontract/i.test(text) && /self[- ]perform|no subcontractors|does not subcontract/i.test(profileText)) return true;
  if (/imported fill/i.test(text) && /no imported fill|does not use imported fill/i.test(profileText)) return true;
  return false;
}

function requirementReasonName(value: string): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  const sentence = cleaned.split(/(?<=[.!?])\s+/)[0] ?? cleaned;
  return sentence;
}

function legacyTypesOf(value: string): string[] {
  const types: string[] = [...insuranceTypesOf(value)];
  if (/electrical/i.test(value)) types.push("electrical");
  if (/plumb/i.test(value)) types.push("plumbing");
  if (/builder/i.test(value)) types.push("builder");
  return types;
}

function tokenOverlap(a: string, b: string): number {
  const left = a.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((token) => token.length > 2);
  const right = b.toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((token) => token.length > 2);
  if (!left.length || !right.length) return 0;
  const set = new Set(left);
  return right.filter((token) => set.has(token)).length / Math.max(left.length, right.length);
}
