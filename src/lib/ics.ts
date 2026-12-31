import { isoDateFromValue } from "./normalised-date";
import { parseAuDate } from "./parser";
import { parseClock } from "./normalised-date";
import { formatDateTime } from "./format-datetime";
import { formatCitation } from "./report-facts";
import { MISSING_ADDENDUM_WARNING, type AnalysisReport } from "./types";
import { exportFileName } from "./export-name";
import { missingDocumentWarning } from "./missing-docs";
import type { TrackedSchedule } from "./schedule-tracker";

const TZID: Record<string, string> = {
  AWST: "Australia/Perth",
  ACST: "Australia/Adelaide",
  ACDT: "Australia/Adelaide",
  AEST: "Australia/Sydney",
  AEDT: "Australia/Sydney",
};

const JURISDICTION_TZ: Record<string, string> = {
  NT: "Australia/Darwin",
  SA: "Australia/Adelaide",
  WA: "Australia/Perth",
  QLD: "Australia/Brisbane",
  NSW: "Australia/Sydney",
  VIC: "Australia/Melbourne",
  ACT: "Australia/Sydney",
  TAS: "Australia/Hobart",
};

const SAMPLE_ICS_NOTE = "FICTIONAL SAMPLE / DEMO TENDER — DO NOT DIARY AS A LIVE COUNCIL DEADLINE.";

function sampleSummary(report: AnalysisReport, summary: string): string {
  const provisional =
    Boolean(report.missingDocuments?.references.some((item) => /^Addendum\b/i.test(item)))
      ? "[PROVISIONAL — MISSING ADDENDUM] "
      : "";
  const sample = report.fictionalSample || report.source === "sample" ? "[SAMPLE] " : "";
  return `${provisional}${sample}${summary}`;
}

function sampleDescription(report: AnalysisReport, description: string): string {
  return report.fictionalSample || report.source === "sample" ? `${SAMPLE_ICS_NOTE}\n${description}` : description;
}

export function buildTenderIcs(report: AnalysisReport, schedules: TrackedSchedule[]): string {
  const stamp = utcStamp(new Date());
  const events: string[] = [];
  const closing = report.dates.find((item) => item.id === "closing");
  if (closing) {
    const event = dateEvent({
      uid: `${report.id}-closing@bidcheck.au`,
      stamp,
      summary: sampleSummary(report, `Tender Close — ${report.reference ?? "RFT"} (${report.principal})`),
      description: sampleDescription(report, dateDescription(report, closing)),
      value: closing.value,
      timezone: eventTimezone(closing),
      jurisdiction: report.jurisdiction,
      alarmHours: 24,
    });
    if (event) events.push(event);
  }

  const briefing = report.dates.find((item) => item.id === "briefing");
  if (briefing && !/does not intend|no tender briefing|not conducting/i.test(briefing.value) && !eventPassed(briefing.value, report)) {
    const event = dateEvent({
      uid: `${report.id}-briefing@bidcheck.au`,
      stamp,
      summary: sampleSummary(
        report,
        `${briefing.mandatory ? "Mandatory" : "Optional"} site briefing · ${report.reference ?? report.tenderTitle}`,
      ),
      description: sampleDescription(report, dateDescription(report, briefing)),
      value: briefing.value,
      timezone: eventTimezone(briefing),
      jurisdiction: report.jurisdiction,
      alarmHours: 12,
    });
    if (event) events.push(event);
  }

  const questions = report.dates.find((item) => item.id === "questions");
  if (questions && !eventPassed(questions.value, report)) {
    const event = dateEvent({
      uid: `${report.id}-questions@bidcheck.au`,
      stamp,
      summary: sampleSummary(report, `Q&A clarification deadline · ${report.reference ?? report.tenderTitle}`),
      description: sampleDescription(report, dateDescription(report, questions)),
      value: questions.value,
      timezone: eventTimezone(questions),
      jurisdiction: report.jurisdiction,
      alarmHours: 24,
    });
    if (event) events.push(event);
  }

  const calendarSchedules = schedules.length
    ? schedules
    : report.schedules
        .filter((item) => item.requiredStatus !== "optional")
        .map((item) => ({
          ...item,
          done: false,
          owner: "",
          dueDate: closing?.date || "",
          dueTime: closing?.time ?? null,
          dueTimezone: closing?.timezone ?? null,
        }));
  for (const item of calendarSchedules) {
    if (item.requiredStatus === "optional") continue;
    if (/certificate|insurance|public liability|workers compensation/i.test(item.name)) continue;
    if (!item.dueDate && closing?.value) item.dueDate = closing.date || closing.value.slice(0, 10);
    const suggestedOwner = "suggestedOwner" in item ? item.suggestedOwner : null;
    const owner = item.owner.trim() || (suggestedOwner ? `Suggested: ${suggestedOwner}` : "");
    const timedValue = item.dueTime || closing?.time ? `${item.dueDate} ${item.dueTime ?? closing?.time ?? ""} ${item.dueTimezone ?? closing?.timezone ?? ""}` : item.dueDate;
    const event = item.dueTime || closing?.time
      ? dateEvent({
          uid: `${report.id}-${item.id}@bidcheck.au`,
          stamp,
          summary: sampleSummary(report, owner ? `${item.name} · ${owner}` : item.name),
          description: sampleDescription(
            report,
            [
              item.requiredStatus === "conditional" ? "Conditional returnable" : item.required ? "Required returnable" : "Returnable if applicable",
              owner ? `Owner: ${owner}` : "Owner not assigned",
              `Due: ${timedValue}`,
            ].join("\n"),
          ),
          value: timedValue,
          timezone: item.dueTimezone ?? eventTimezone(closing),
          jurisdiction: report.jurisdiction,
          alarmHours: 24,
        })
      : allDayEvent({
          uid: `${report.id}-${item.id}@bidcheck.au`,
          stamp,
          summary: sampleSummary(report, owner ? `${item.name} · ${owner}` : item.name),
          description: sampleDescription(
            report,
            [
              item.requiredStatus === "conditional" ? "Conditional returnable" : item.required ? "Required returnable" : "Returnable if applicable",
              owner ? `Owner: ${owner}` : "Owner not assigned",
              `Due: ${item.dueDate}`,
            ].join("\n"),
          ),
          date: item.dueDate,
        });
    if (event) events.push(event);
  }

  return foldIcs(
    [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//BidCheck AU//Tender Calendar//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      ...events,
      "END:VCALENDAR",
      "",
    ].join("\r\n"),
  );
}

function foldIcs(content: string): string {
  return content
    .split("\r\n")
    .map((line) => foldLine(line))
    .join("\r\n");
}

function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let limit = 75;
  for (const char of line) {
    const next = current + char;
    if (encoder.encode(next).length > limit) {
      parts.push(current);
      current = char;
      limit = 74;
    } else {
      current = next;
    }
  }
  if (current) parts.push(current);
  return parts.map((part, index) => (index === 0 ? part : ` ${part}`)).join("\r\n");
}

export function downloadTenderIcs(report: AnalysisReport, schedules: TrackedSchedule[]): void {
  const blob = new Blob([buildTenderIcs(report, schedules)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = exportFileName(report, "dates.ics");
  link.click();
  URL.revokeObjectURL(url);
}

function dateDescription(report: AnalysisReport, item: AnalysisReport["dates"][number]): string {
  const multiFile = (report.fileNames?.length ?? 0) > 1;
  return [
    formatDateTime(item, item.timezone),
    item.citation ? formatCitation(item.citation, multiFile) : null,
    item.supersededValue ? `Previous ${item.label.toLowerCase()}, no longer applies: ${formatDateTime({ value: item.supersededValue, time: item.time, timezone: item.timezone }, item.timezone)}` : null,
    item.verificationWarning ||
      (report.incompletePack
        ? report.missingDocuments?.references.length
          ? missingDocumentWarning(report.missingDocuments.references)
          : MISSING_ADDENDUM_WARNING
        : null),
    (report.unreadPages ?? []).length ? `Unread pages: ${(report.unreadPages ?? []).join("; ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

function dateEvent(options: {
  uid: string;
  stamp: string;
  summary: string;
  description: string;
  value: string;
  timezone: string | null;
  jurisdiction?: string | null;
  alarmHours: number;
}): string | null {
  const date = parseAuDate(options.value);
  if (!date) return null;
  const time = parseClock(`${options.value}`);
  const zone = zoneId(options.timezone, options.jurisdiction);
  const start = time
    ? `${zone ? `DTSTART;TZID=${zone}` : "DTSTART"}:${compactDate(date)}T${pad(time.hours)}${pad(time.minutes)}00`
    : `DTSTART;VALUE=DATE:${compactDate(date)}`;
  const lines = [
    "BEGIN:VEVENT",
    `UID:${options.uid}`,
    `DTSTAMP:${options.stamp}`,
    start,
    `SUMMARY:${escapeIcs(options.summary)}`,
    `DESCRIPTION:${escapeIcs(options.description)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcs(options.summary)}`,
    `TRIGGER:-PT${options.alarmHours}H`,
    "END:VALARM",
    "END:VEVENT",
  ];
  return lines.join("\r\n");
}

function allDayEvent(options: {
  uid: string;
  stamp: string;
  summary: string;
  description: string;
  date: string;
}): string {
  const compact = options.date.replace(/-/g, "");
  return [
    "BEGIN:VEVENT",
    `UID:${options.uid}`,
    `DTSTAMP:${options.stamp}`,
    `DTSTART;VALUE=DATE:${compact}`,
    `SUMMARY:${escapeIcs(options.summary)}`,
    `DESCRIPTION:${escapeIcs(options.description)}`,
    "END:VEVENT",
  ].join("\r\n");
}

function eventPassed(value: string, report: AnalysisReport): boolean {
  const due = isoDateFromValue(value);
  return Boolean(due && report.assessmentDate && due < report.assessmentDate);
}

function eventTimezone(item: AnalysisReport["dates"][number] | undefined): string | null {
  if (!item) return null;
  const stated =
    item.timezone?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ??
    item.value.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1] ??
    item.citation?.excerpt.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1];
  return stated ? stated.toUpperCase() : item.timezone ?? null;
}

function zoneId(label: string | null | undefined, jurisdiction?: string | null): string | null {
  const stated = label?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase();
  if (stated === "AWST") return "Australia/Perth";
  if (stated === "ACDT" || stated === "ACST") {
    if (jurisdiction === "NT") return JURISDICTION_TZ.NT;
    if (jurisdiction === "SA") return JURISDICTION_TZ.SA;
    return stated === "ACDT" ? JURISDICTION_TZ.SA : jurisdiction && JURISDICTION_TZ[jurisdiction] ? JURISDICTION_TZ[jurisdiction] : JURISDICTION_TZ.SA;
  }
  if (stated === "AEDT" || stated === "AEST") {
    if (jurisdiction === "QLD") return JURISDICTION_TZ.QLD;
    if (jurisdiction === "NSW" || jurisdiction === "ACT") return JURISDICTION_TZ.NSW;
    if (jurisdiction === "VIC") return JURISDICTION_TZ.VIC;
    if (jurisdiction === "TAS") return JURISDICTION_TZ.TAS;
    return TZID[stated] ?? null;
  }
  if (jurisdiction && JURISDICTION_TZ[jurisdiction]) return JURISDICTION_TZ[jurisdiction];
  const haystack = label ?? "";
  if (/\bNT\b|Northern Territory|Darwin/i.test(haystack)) return JURISDICTION_TZ.NT;
  if (/\bSA\b|South Australia|Adelaide/i.test(haystack)) return JURISDICTION_TZ.SA;
  if (/\bWA\b|Western Australia|Perth/i.test(haystack)) return JURISDICTION_TZ.WA;
  if (/\bQLD\b|Queensland|Brisbane/i.test(haystack)) return JURISDICTION_TZ.QLD;
  if (/\bNSW\b|New South Wales|Sydney/i.test(haystack)) return JURISDICTION_TZ.NSW;
  if (/\bVIC\b|Victoria|Melbourne/i.test(haystack)) return JURISDICTION_TZ.VIC;
  if (/\bACT\b|Australian Capital Territory|Canberra/i.test(haystack)) return JURISDICTION_TZ.ACT;
  if (/\bTAS\b|Tasmania|Hobart/i.test(haystack)) return JURISDICTION_TZ.TAS;
  return null;
}

function compactDate(date: Date): string {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function utcStamp(date: Date): string {
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function escapeIcs(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}
