import { parseAuDate } from "./parser";

export type NormalisedDate = {
  date: string | null;
  time: string | null;
  timezone: string | null;
  display: string;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function parseClock(value: string): { hours: number; minutes: number } | null {
  const twelve = value.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (twelve) {
    let hours = Number(twelve[1]);
    const minutes = Number(twelve[2] ?? "0");
    const meridiem = twelve[3].toLowerCase();
    if (meridiem === "pm" && hours < 12) hours += 12;
    if (meridiem === "am" && hours === 12) hours = 0;
    return { hours, minutes };
  }
  const twentyFour = value.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (!twentyFour) return null;
  return { hours: Number(twentyFour[1]), minutes: Number(twentyFour[2]) };
}

export function recoverTimeFromQuote(quote: string): string | null {
  const clock = parseClock(quote);
  if (!clock) return null;
  return formatClock(clock.hours, clock.minutes);
}

export function normaliseDateParts(effective: string, time?: string | null, timezone?: string | null, quote?: string): NormalisedDate {
  const recovered = time?.trim() || recoverTimeFromQuote(effective) || recoverTimeFromQuote(quote ?? "");
  const parsed = parseAuDate(effective) ?? (/\b(?:day|days|month|months|year|years)\b/i.test(effective) ? null : parseAuDate(quote ?? ""));
  const zone = timezone?.trim() || effective.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase() || quote?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1]?.toUpperCase() || null;
  const date = parsed ? isoDate(parsed) : isoFromEffective(effective);
  return {
    date,
    time: recovered,
    timezone: zone,
    display: formatTenderDate({ date, time: recovered, timezone: zone, fallback: effective }),
  };
}

export function formatTenderDate(parts: { date: string | null; time: string | null; timezone: string | null; fallback?: string }): string {
  if (!parts.date) return parts.fallback?.replace(/\s+/g, " ").trim() || "";
  const parsed = parseAuDate(parts.date);
  if (!parsed) return parts.fallback?.replace(/\s+/g, " ").trim() || parts.date;
  const weekday = WEEKDAYS[parsed.getDay()];
  const named = `${parsed.getDate()} ${MONTHS[parsed.getMonth()]} ${parsed.getFullYear()}`;
  return [weekday, named, parts.time, parts.timezone].filter(Boolean).join(", ").replace(", ,", ",");
}

export function isoDateFromValue(value: string): string {
  const iso = value.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const parsed = parseAuDate(value);
  return parsed ? isoDate(parsed) : "";
}

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function isoFromEffective(value: string): string | null {
  const iso = value.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  return iso?.[1] ?? null;
}

function formatClock(hours: number, minutes: number): string {
  const meridiem = hours >= 12 ? "pm" : "am";
  const hour12 = hours % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${meridiem}`;
}
