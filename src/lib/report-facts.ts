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
  const value = shortDateLabel(raw);
  const parsed = parseLooseDate(raw);
  const today = startOfDay(new Date());
  const daysLeft = parsed ? Math.round((startOfDay(parsed).getTime() - today.getTime()) / 86_400_000) : null;
  return {
    label: closing?.label ?? "Tender closing",
    value,
    timezone: closing?.timezone ?? report.timezoneLabel ?? "Unstated — verify local tender timezone",
    daysLeft,
    closed: daysLeft !== null && daysLeft < 0,
  };
}

export function shortDateLabel(value: string): string {
  const time = value.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/i)?.[1]?.replace(/\s+/g, "");
  const zone = value.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase() ?? null;
  const named = value.match(
    /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)?\s*\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i,
  )?.[0]?.replace(/\s+/g, " ").trim();
  if (named) return [time, zone, named].filter(Boolean).join(" · ");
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
      ? `${citation.fileName} · p. ${citation.page}`
      : `Page ${citation.page}`
    : "Page unknown";
  return citation.clause ? `${page} · ${citation.clause}` : page;
}

export function briefingStatus(report: AnalysisReport): string {
  const briefing = report.dates.find((item) => item.id === "briefing");
  if (!briefing) return report.preview ? "Unlock full dates" : "Not extracted";
  if (/does not intend|no tender briefing|not conducting/i.test(briefing.value)) return "No briefing";
  if (briefing.mandatory) return "Mandatory";
  return "Listed";
}

export function contractForm(report: AnalysisReport): string {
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

export function complianceTally(report: AnalysisReport): { pass: number; check: number; missing: number } {
  return report.compliance.reduce(
    (tally, item) => {
      tally[item.status] += 1;
      return tally;
    },
    { pass: 0, check: 0, missing: 0 },
  );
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
  const hardBlockers = report.hardBlockers ?? [];
  const highFlags = highRedFlagCount(report);
  const preAward = report.compliance.filter((item) => item.findingClass === "pre_award" && item.status !== "pass");
  const openChecks = report.compliance.filter((item) => item.status === "check" || item.status === "missing");
  const openMandatoryChecks = report.compliance.filter(
    (item) =>
      item.status === "check" &&
      (item.findingClass !== "desirable" || item.id === "buylocal" || /licence|abn|buy local/i.test(item.requirement)),
  ).length;
  const briefing = report.dates.find((item) => item.id === "briefing");
  const questions = report.dates.find((item) => item.id === "questions");
  const nextActions: string[] = [];

  if (hardBlockers.length) {
    nextActions.push(`Resolve the hard submission blocker first: ${hardBlockers[0]}`);
  }
  const preAwardInsurance = report.compliance.filter(
    (item) =>
      item.findingClass === "pre_award" &&
      (item.id === "pl" || item.id === "pi") &&
      item.status !== "pass" &&
      item.status !== "missing",
  );
  if (preAwardInsurance.length) {
    const pl = report.compliance.find((item) => item.id === "pl");
    const pi = report.compliance.find((item) => item.id === "pi");
    const bits = [
      pl && pl.status !== "pass" ? pl.requirement.replace("Public Liability ", "PL to ") : null,
      pi && pi.status !== "pass" ? pi.requirement.replace("Professional Indemnity ", "PI to ") : null,
    ].filter(Boolean);
    if (bits.length) nextActions.push(`Increase ${bits.join(" / ")} before contract award.`);
  }
  if (report.missingDocuments) {
    nextActions.push("Check for missing pack documents, including any addenda, volumes or separate schedules.");
  }
  if (briefing?.mandatory) {
    nextActions.push(
      `Diary the mandatory site briefing: ${shortDateLabel(briefing.value)}${briefing.timezone ? ` · ${briefing.timezone}` : ""}.`,
    );
  }
  if (questions) {
    nextActions.push(
      `Submit Tenderlink clarification questions before the Q&A cutoff: ${shortDateLabel(questions.value)}${
        questions.timezone ? ` · ${questions.timezone}` : ""
      }.`,
    );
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

  const canBidOk = hardBlockers.length === 0;
  const canBidClear = canBidOk && openMandatoryChecks === 0;
  return {
    canBidOk,
    canBidClear,
    canBidMessage: !canBidOk
      ? "Hard-gate override is active. Resolve every Hard Submission Blocker before treating this as a bid."
      : canBidClear
        ? "No submission blockers found"
        : `No confirmed submission blockers — ${openMandatoryChecks} mandatory check${openMandatoryChecks === 1 ? "" : "s"} still need verification before lodgement`,
    hardBlockers,
    openMandatoryChecks,
    shouldBid: [
      `${report.hardBlockerOverride ? "NO-GO (Hard Blocker Override)" : report.verdict} at ${report.score}/100`,
      `${highFlags} high commercial red flag${highFlags === 1 ? "" : "s"}`,
      `${preAward.length} pre-award gap${preAward.length === 1 ? "" : "s"} to close before award`,
      `Contract form: ${contractForm(report)}`,
    ],
    nextActions: nextActions.slice(0, 3),
  };
}

export function bidMeetingSummary(report: AnalysisReport): string {
  const close = closingFacts(report);
  const tally = complianceTally(report);
  const lines = [
    "BidCheck AU — Bid meeting summary",
    `${report.principal} · ${report.tenderTitle}`,
    report.reference ? `Reference: ${report.reference}` : null,
    report.hardBlockerOverride
      ? `Verdict: NO-GO (Hard Blocker Override) · ${report.score}/100`
      : `Verdict: ${report.verdict} · ${report.score}/100`,
    `Closing: ${close.value}${close.timezone ? ` ${close.timezone}` : ""}${
      close.closed ? " · CLOSED" : close.daysLeft !== null ? ` · ${close.daysLeft} days left` : ""
    }`,
    `High red flags: ${highRedFlagCount(report)} · Total red flags: ${report.redFlagCount}`,
    report.preview
      ? "Full compliance, schedules and AI notes are locked on this preview."
      : `Compliance: ${tally.pass} pass · ${tally.check} check · ${tally.missing} missing`,
    "",
    "Key reasons:",
    ...report.reasons.slice(0, 5).map((reason) => `• ${reason}`),
  ];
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
