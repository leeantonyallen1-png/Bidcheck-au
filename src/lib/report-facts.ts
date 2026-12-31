import { portalLabel } from "./tender-portal";
import type { AnalysisReport } from "./types";

const MONTHS: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

export type ClosingFacts = {
  label: string;
  value: string;
  timezone: string;
  daysLeft: number | null;
  closed: boolean;
};

export function closingFacts(report: AnalysisReport): ClosingFacts {
  const closing = report.dates.find((item) => item.id === "closing");
  const raw = closing?.value ?? "Closing date not extracted";
  const value = closing ? dateCardLabel(closing) : shortDateLabel(raw);
  const parsed = parseLooseDate(raw);
  const assessment = report.assessmentDate && /^\d{4}-\d{2}-\d{2}$/.test(report.assessmentDate)
    ? new Date(`${report.assessmentDate}T00:00:00`)
    : new Date();
  const daysLeft = parsed ? daysUntilClose(parsed, assessment) : null;
  return {
    label: closing?.label ?? "Tender closing",
    value,
    timezone: closing?.timezone ?? report.timezoneLabel ?? "Unstated — verify local tender timezone",
    daysLeft,
    closed: !report.preview && daysLeft !== null && daysLeft < 0,
  };
}

export function daysUntilClose(closingDate: Date, now = new Date()): number {
  const start = startOfDay(now);
  const end = startOfDay(closingDate);
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

export function summaryCounts(report: {
  compliance: AnalysisReport["compliance"];
  hardBlockers: string[];
  highRedFlagCount?: number;
  redFlags: AnalysisReport["redFlags"];
  schedules: AnalysisReport["schedules"];
}): {
  preAwardGapCount: number;
  hardBlockerCount: number;
  openMandatoryCheckCount: number;
  highRedFlagCount: number;
  returnableScheduleCount: number;
} {
  return {
    preAwardGapCount: report.compliance.filter(
      (item) => item.findingClass === "pre_award" && item.status !== "pass",
    ).length,
    hardBlockerCount: report.hardBlockers.length,
    openMandatoryCheckCount: report.compliance.filter(
      (item) =>
        item.status === "check" &&
        item.findingClass !== "desirable" &&
        item.findingClass !== "missing_information" &&
        item.findingClass !== "unconfirmed_information" &&
        !(item.kind === "site_attendance" && item.attendanceReported),
    ).length,
    highRedFlagCount: report.highRedFlagCount ?? report.redFlags.filter((flag) => flag.severity === "high").length,
    returnableScheduleCount: report.schedules.filter((item) => item.requiredStatus !== "optional" && item.requiredStatus !== "conditional").length,
  };
}

export function dateCardLabel(item: AnalysisReport["dates"][number]): string {
  const base = shortDateLabel(item.value);
  const time = item.time && !new RegExp(item.time.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"), "i").test(base)
    ? item.time
    : !/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b/i.test(base) && item.citation?.excerpt
      ? item.citation.excerpt.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b/i)?.[0] ?? null
      : null;
  const hasTime = Boolean(item.time) || /\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b/i.test(`${item.value} ${base}`);
  const zoneToken = hasTime ? item.timezone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase() ?? null : null;
  const zone = zoneToken && !new RegExp(`\\b${zoneToken}\\b`, "i").test(base) ? zoneToken : null;
  return [base, time, zone].filter(Boolean).join(" · ");
}

export function shortDateLabel(value: string): string {
  const time = value.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i)?.[1]?.replace(/\s+/g, "")
    ?? value.match(/\b([01]?\d|2[0-3]):[0-5]\d\b/)?.[0]
    ?? null;
  const zone = value.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase() ?? null;
  const named = value.match(
    /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)?\s*\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i,
  )?.[0]?.replace(/\s+/g, " ").trim();
  if (named) return [time, zone, named].filter(Boolean).join(" · ");
  const iso = value.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
  if (iso) return [time, zone, iso].filter(Boolean).join(" · ");
  const slash = value.match(/\b\d{1,2}[\/.]\d{1,2}[\/.]20\d{2}\b/)?.[0];
  if (slash) return [time, zone, slash].filter(Boolean).join(" · ");
  return value.replace(/\s+/g, " ").trim();
}

export function formatCitation(
  citation: AnalysisReport["compliance"][number]["citation"],
  multiFile = false,
): string {
  if (!citation) return "No page citation extracted";
  const page = citation.page
    ? multiFile && citation.fileName
      ? `${citation.fileName} · Page ${citation.page}`
      : `Page ${citation.page}`
    : citation.fileName
      ? citation.fileName
      : "Page unknown";
  return citation.clause ? `${page} · ${citation.clause}` : page;
}

function actionRank(item: AnalysisReport["compliance"][number]): number {
  if (item.findingClass === "hard_blocker") return 0;
  if (/pric|schedule of rates|bill of quantities/i.test(item.requirement)) return 1;
  if (item.findingClass === "missing_information") return 2;
  if (item.status === "missing") return 3;
  if (item.findingClass === "pre_award") return 4;
  return 5;
}

export function plainDecisionReason(reason: string): string {
  return reason.replace(/^(?:NO-GO|CONDITIONAL|GO)\s*:\s*/i, "").trim();
}

export function supersededDateWording(item: AnalysisReport["dates"][number]): string {
  const current = dateCardLabel(item);
  const previousList = (item.supersededValues?.length ? item.supersededValues : item.supersededValue ? [item.supersededValue] : [])
    .map((value) => {
      const label = shortDateLabel(value);
      const time = item.time && !/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i.test(label) ? item.time : null;
      const zone = item.timezone && !label.toUpperCase().includes(item.timezone.replace(/\s*\(.*\)$/, "").toUpperCase()) ? item.timezone : null;
      return [label, time, zone].filter(Boolean).join(" · ");
    })
    .filter(Boolean);
  const changed = item.supersededBy ? ` Changed by ${item.supersededBy}.` : "";
  if (!previousList.length) return `Current ${item.label.toLowerCase()}: ${current}.`;
  return `Current ${item.label.toLowerCase()}: ${current}. Previous ${item.label.toLowerCase()}, no longer applies: ${previousList.join("; ")}.${changed}`;
}

export function briefingStatus(report: AnalysisReport): string {
  const briefing = report.dates.find((item) => item.id === "briefing");
  if (!briefing) return report.preview ? "Unlock full dates" : "Not extracted";
  if (/does not intend|no tender briefing|not conducting/i.test(briefing.value)) return "No briefing";
  if (briefing.mandatory) return "Mandatory";
  return "Listed";
}

export function contractForm(report: AnalysisReport): string {
  if (report.contractForm?.trim()) return report.contractForm.trim();
  const flag = report.redFlags.find((item) => /AS\s?2124|AS\s?4000/i.test(item.title));
  if (flag) {
    if (/2124/.test(flag.title)) return "AS 2124";
    if (/4000/.test(flag.title)) return "AS 4000";
  }
  const haystack = `${report.summary} ${report.redFlags.map((item) => item.detail).join(" ")}`;
  if (/AS\s?2124/i.test(haystack)) return "AS 2124";
  if (/AS\s?4000/i.test(haystack)) return "AS 4000";
  return report.preview ? "Unlock full brief" : "Not extracted";
}

export function shownCompliance(report: AnalysisReport): AnalysisReport["compliance"] {
  return report.compliance.filter((item) => item.findingClass !== "missing_information" && item.findingClass !== "unconfirmed_information");
}

export function unconfirmedItems(report: AnalysisReport): AnalysisReport["compliance"] {
  return report.compliance.filter((item) => item.findingClass === "unconfirmed_information");
}

export function missingDocumentList(report: AnalysisReport): string[] {
  const named = report.compliance
    .filter((item) => item.findingClass === "missing_information" && item.id !== "unconfirmed-registration" && !/portal|unconfirmed/i.test(item.requirement))
    .map((item) => item.requirement);
  if (named.length) return named;
  return (report.missingDocuments?.references ?? []).filter((item) => !/portal|addenda not uploaded/i.test(item));
}

export function canonicalCompliance(report: AnalysisReport): AnalysisReport["compliance"] {
  const kept: AnalysisReport["compliance"] = [];
  for (const item of report.compliance) {
    if (kept.some((existing) => existing.requirement.toLowerCase() === item.requirement.toLowerCase() && existing.findingClass === item.findingClass)) continue;
    kept.push(item);
  }
  return kept;
}

export function complianceTally(report: AnalysisReport): { pass: number; check: number; missing: number; missingDocuments: number; optional: number; selfReported: number; profileMeetsEvidenceOutstanding: number } {
  const items = canonicalCompliance(report);
  const tally = items
    .filter((item) => item.findingClass !== "missing_information" && item.findingClass !== "desirable" && item.findingClass !== "unconfirmed_information")
    .reduce(
      (counts, item) => {
        if (item.status === "pass" && (item.selfReported || item.evidenceState === "self_reported" || /certificate still to attach/i.test(item.detail))) {
          counts.check += 1;
        } else {
          counts[item.status] += 1;
        }
        if (item.selfReported) counts.selfReported += 1;
        return counts;
      },
      { pass: 0, check: 0, missing: 0, missingDocuments: 0, optional: 0, selfReported: 0, profileMeetsEvidenceOutstanding: 0 },
    );
  tally.optional = items.filter((item) => item.findingClass === "desirable" && !item.carriedBy).length;
  tally.missingDocuments = missingDocumentList(report).length;
  tally.profileMeetsEvidenceOutstanding = report.profileMeetsEvidenceOutstanding
    ?? items.filter((item) => item.coverageComparison === "meets" || /Profile says current|Profile meets requirement/i.test(item.detail)).length;
  return tally;
}

export function highRedFlagCount(report: AnalysisReport): number {
  return report.highRedFlagCount ?? report.redFlags.filter((item) => item.severity === "high").length;
}

export function needsCapabilityStatement(report: AnalysisReport): boolean {
  const scheduleGap = report.schedules.some((item) =>
    /capabilit|experience|referee|similar project|company profile|relevant experience/i.test(item.name),
  );
  const evidenceGap = report.compliance.some(
    (item) =>
      (item.status === "check" || item.status === "missing") &&
      /capabilit|experience|referee|company profile|relevant experience/i.test(`${item.requirement} ${item.detail}`),
  );
  return scheduleGap || evidenceGap;
}

export type BidDecisionBrief = {
  canBidOk: boolean;
  canBidClear: boolean;
  canBidMessage: string;
  hardBlockers: string[];
  openMandatoryChecks: number;
  shouldBid: string[];
  nextActions: string[];
};

export function bidDecisionBrief(report: AnalysisReport): BidDecisionBrief {
  const counts = summaryCounts(report);
  const hardBlockers = report.hardBlockers ?? [];
  const highFlags = report.preview ? (report.highRedFlagCount ?? counts.highRedFlagCount) : highRedFlagCount(report);
  const openChecks = shownCompliance(report)
    .filter((item) => (item.status === "check" || item.status === "missing") && item.findingClass !== "desirable")
    .sort((left, right) => actionRank(left) - actionRank(right));
  const openMandatoryChecks = report.preview
    ? (report.openMandatoryCheckCount ?? counts.openMandatoryCheckCount)
    : counts.openMandatoryCheckCount;
  const preAwardGapCount = report.preview ? (report.preAwardGapCount ?? counts.preAwardGapCount) : counts.preAwardGapCount;
  const hardBlockerCount = report.preview ? (report.hardBlockerCount ?? counts.hardBlockerCount) : counts.hardBlockerCount;
  const briefing = report.dates.find((item) => item.id === "briefing");
  const questions = report.dates.find((item) => item.id === "questions");
  const nextActions: string[] = [];
  const baselineGaps = report.compliance.filter((item) => isBaselineCoverGap(item));

  if (report.preview) {
    nextActions.push(report.previewNote ?? "Preliminary preview - full report not yet unlocked.");
  } else {

  if (report.missingDocuments) {
    nextActions.push("Check for missing pack documents, including any addenda, volumes or separate schedules.");
  }
  if (baselineGaps.length) {
    nextActions.push(
      "Obtain baseline Public Liability ($20 million) and WA statutory Workers' Compensation cover before proceeding — commercial/statutory NO-GO (RFT checks certificates before award, not at lodgement).",
    );
  } else if (hardBlockers.length) {
    nextActions.push(`Resolve the hard submission blocker first: ${hardBlockers[0]}`);
  }
  for (const item of report.compliance) {
    if (item.status === "pass" || isBaselineCoverGap(item) || item.carriedBy) continue;
    if (item.findingClass === "hard_blocker" && (item.id === "pl" || item.id === "pi" || item.id === "wc" || item.category === "Insurance")) {
      nextActions.push(submissionInsuranceAction(item));
    }
  }
  for (const item of report.compliance) {
    if (item.status === "pass" || item.status === "missing" || item.carriedBy) continue;
    if (item.findingClass === "pre_award" && (item.id === "pl" || item.id === "pi" || item.category === "Insurance")) {
      nextActions.push(preAwardInsuranceAction(item));
    }
  }
  const assessment = report.assessmentDate && /^\d{4}-\d{2}-\d{2}$/.test(report.assessmentDate)
    ? new Date(`${report.assessmentDate}T00:00:00`)
    : new Date();
  if (briefing?.mandatory) {
    const briefingDate = parseLooseDate(briefing.value);
    if (briefingDate && briefingDate.getTime() < assessment.getTime()) {
      const attended = Boolean(report.siteVisitAttended);
      nextActions.push(
        attended
          ? "The mandatory site briefing was attended. Retain the sign-in evidence."
          : "The mandatory site briefing date has passed and attendance is not recorded. Treat the tender as non-conforming unless the principal confirms otherwise.",
      );
    } else {
      nextActions.push(
        `Diary the mandatory site briefing: ${shortDateLabel(briefing.value)}${briefing.timezone ? ` · ${briefing.timezone}` : ""}.`,
      );
    }
  }
  if (questions) {
    const questionDate = parseLooseDate(questions.value);
    if (questionDate && questionDate.getTime() < assessment.getTime()) {
      nextActions.push("The clarification deadline has passed.");
    } else {
      nextActions.push(
        `Submit clarification questions through ${portalLabel(report.tenderPortal)} before the Q&A cutoff: ${shortDateLabel(questions.value)}${
          questions.timezone ? ` · ${questions.timezone}` : ""
        }.`,
      );
    }
  }
  if (openChecks.length) {
    nextActions.push(`Close ${openChecks.length} open CHECK/MISSING compliance item${openChecks.length === 1 ? "" : "s"}, starting with ${openChecks[0].requirement}.`);
  }
  if (report.schedules.length) {
    nextActions.push(`Assign owners and due dates for the ${report.schedules.length} returnable schedules.`);
  }
  if (!nextActions.length) {
    nextActions.push("Verify the closing time, lodgement instructions and returnables against the original RFT.");
  }
  }

  const canBidOk = hardBlockerCount === 0;
  const canBidClear = canBidOk && openMandatoryChecks === 0;
  return {
    canBidOk,
    canBidClear,
    canBidMessage: report.preview
      ? "Preliminary preview. Confirm citations in the full report."
      : report.incompletePack || report.missingDocuments
      ? "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS"
        : !canBidOk
          ? baselineGaps.length && baselineGaps.length === report.compliance.filter((item) => item.findingClass === "hard_blocker" && item.status === "missing").length
            ? BASELINE_OVERRIDE_SUMMARY
            : "Hard-gate override is active. Resolve every Hard Submission Blocker before treating this as a bid."
          : canBidClear
            ? "No submission blockers found"
            : `No confirmed submission blockers — ${openMandatoryChecks} mandatory check${openMandatoryChecks === 1 ? "" : "s"} still need verification before lodgement`,
    hardBlockers,
    openMandatoryChecks,
    shouldBid: report.preview
      ? [
          "Preliminary signal only",
          "Confirm citations in the full report",
          `${report.pageCount} pages read`,
        ]
      : [
          `${report.hardBlockerOverride ? "NO-GO (Hard Blocker Override)" : report.verdict} at ${report.score}/100`,
          `${highFlags} high commercial red flag${highFlags === 1 ? "" : "s"}`,
          `${preAwardGapCount} pre-award gap${preAwardGapCount === 1 ? "" : "s"} to close before award`,
          `Contract form: ${contractForm(report)}`,
        ],
    nextActions: nextActions.slice(0, 4),
  };
}

export const BASELINE_OVERRIDE_SUMMARY =
  "Commercial/statutory NO-GO override is active. Establish baseline Public Liability and WA statutory Workers' Compensation cover before proceeding — this RFT checks certificates before award, not at lodgement.";

export function isBaselineOnlyOverride(report: Pick<AnalysisReport, "compliance" | "hardBlockerOverride">): boolean {
  if (!report.hardBlockerOverride) return false;
  const missingHard = report.compliance.filter((item) => item.findingClass === "hard_blocker" && item.status === "missing");
  return missingHard.length > 0 && missingHard.every((item) => isBaselineCoverGap(item));
}

export function baselineSummaryHeading(report: AnalysisReport): string {
  const missingHard = report.compliance.filter((item) => item.findingClass === "hard_blocker" && item.status === "missing");
  if (missingHard.length && missingHard.every((item) => isBaselineCoverGap(item))) {
    return "Commercial / statutory NO-GO:";
  }
  return "Hard submission blockers:";
}

export function isBaselineCoverGap(item: AnalysisReport["compliance"][number]): boolean {
  return (
    (item.id === "pl" || item.id === "wc") &&
    item.status === "missing" &&
    /commercial\/statutory NO-GO/i.test(item.detail) &&
    /before award/i.test(item.detail)
  );
}

function submissionInsuranceAction(item: AnalysisReport["compliance"][number]): string {
  return insuranceAction(item, "before tender submission");
}

function preAwardInsuranceAction(item: AnalysisReport["compliance"][number]): string {
  return insuranceAction(item, "before contract award");
}

function insuranceAction(item: AnalysisReport["compliance"][number], when: string): string {
  const name = item.requirement.replace(/\s*\$[\d.]+\s*million/i, "").trim();
  if (item.coverageComparison === "meets" || /Profile says current/i.test(item.detail)) {
    return `Attach the current ${name} certificate. Profile says current, certificate still to attach.`;
  }
  if (item.coverageComparison === "unknown" || /unknown/i.test(item.detail) || item.coverageComparison !== "below" && item.coverageComparison !== "insufficient") {
    return `Confirm ${name} coverage ${when}.`;
  }
  const limit = item.requirement.match(/\$[\d.]+\s*million/i)?.[0];
  return `Increase ${name}${limit ? ` to ${limit}` : " to the tender threshold"} ${when}.`;
}

export function supersededExportLabel(item: AnalysisReport["dates"][number]): string | null {
  if (!item.supersededValue) return null;
  return supersededDateWording(item);
}

export function bidMeetingSummary(report: AnalysisReport): string {
  const close = closingFacts(report);
  const tally = complianceTally(report);
  const multiFile = (report.fileNames?.length ?? 0) > 1;
  const closing = report.dates.find((item) => item.id === "closing");
  const lines = [
    report.fictionalSample || report.source === "sample"
      ? "[SAMPLE] BidCheck AU — Bid meeting summary"
      : "BidCheck AU — Bid meeting summary",
    report.incompletePack || report.missingDocuments ? "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS" : null,
    (report.unreadPages ?? []).length ? `Unread pages: ${(report.unreadPages ?? []).join("; ")}` : null,
    `${report.principal} · ${report.tenderTitle}`,
    report.reference ? `Reference: ${report.reference}` : null,
    report.hardBlockerOverride
      ? `Verdict: NO-GO (Hard Blocker Override) · ${report.score}/100`
      : `Verdict: ${report.verdict} · ${report.score}/100`,
    `Closing: ${close.value}${close.timezone && !close.value.includes(close.timezone) ? ` ${close.timezone}` : ""}${
      close.closed ? " · CLOSED" : close.daysLeft !== null ? ` · ${close.daysLeft} days left` : ""
    }`,
    closing?.citation ? `Closing source: ${formatCitation(closing.citation, multiFile)}` : null,
    closing?.supersededValue ? supersededDateWording(closing) : null,
    closing?.verificationWarning ?? null,
    `High red flags: ${highRedFlagCount(report)} · Total red flags: ${report.redFlagCount}`,
    report.preview
      ? "Full compliance, schedules and AI notes are locked on this preview."
      : `Compliance: ${tally.pass} pass · ${tally.check} check · ${tally.missing} missing compliance items · Missing documents: ${tally.missingDocuments}`,
    "",
    "Key reasons:",
    ...report.reasons.slice(0, 5).map((reason) => `• ${reason}`),
  ];
  if (report.hardBlockers?.length) {
    lines.push("", baselineSummaryHeading(report));
    report.hardBlockers.forEach((blocker) => lines.push(`• ${blocker}`));
  }
  if (report.missingDocuments) {
    lines.push("", "Missing pack documents:");
    lines.push(report.missingDocuments.detail);
    report.missingDocuments.references.forEach((reference) => lines.push(`• ${reference}`));
  }
  if (report.briefing) {
    lines.push("", "Estimator briefing:", report.briefing.summary);
    if (report.briefing.clarificationQuestions.length) {
      lines.push("", "Clarification questions:");
      report.briefing.clarificationQuestions.forEach((question, index) => {
        lines.push(`${index + 1}. ${question}`);
      });
    }
    if (report.briefing.takeaways.length) {
      lines.push("", "Bid strategy:");
      report.briefing.takeaways.forEach((item) => lines.push(`• ${item}`));
    }
  }
  lines.push("", "Verify every date, insurance threshold and returnable against the original RFT before lodging.");
  return lines.filter((line) => line !== null).join("\n");
}

function parseLooseDate(value: string): Date | null {
  const iso = value.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const named = value.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b/i,
  );
  if (named) return new Date(Number(named[3]), MONTHS[named[2].toLowerCase()], Number(named[1]));
  const slash = value.match(/\b(\d{1,2})[\/.](\d{1,2})[\/.](20\d{2})\b/);
  if (slash) return new Date(Number(slash[3]), Number(slash[2]) - 1, Number(slash[1]));
  return null;
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
