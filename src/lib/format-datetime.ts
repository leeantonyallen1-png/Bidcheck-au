const ZONES = "AWST|ACST|ACDT|AEST|AEDT";

export type DateTimeInput = {
  value?: string | null;
  time?: string | null;
  timezone?: string | null;
  citation?: { excerpt?: string | null } | null;
};

export function formatDateTime(date: DateTimeInput | string, zone?: string | null): string {
  const input = typeof date === "string" ? { value: date, timezone: zone ?? null } : date;
  const value = (input.value ?? "").replace(/\s+/g, " ").trim();
  const time = clockTime(input.time) || clockTime(value) || clockTime(input.citation?.excerpt ?? "");
  const day = calendarDay(value);
  const zoneToken = time ? zoneCode(zone ?? input.timezone) || zoneCode(value) : null;
  const parts = [day || stripZones(value), time].filter(Boolean);
  if (zoneToken) parts.push(zoneToken);
  return parts.join(" · ");
}

const OFFSET_HOURS: Record<string, number> = { AWST: 8, ACST: 9.5, ACDT: 10.5, AEST: 10, AEDT: 11 };

export function convertZonedTime(time: string, sourceZone: string, tenderZone: string): string | null {
  const source = zoneCode(sourceZone);
  const tender = zoneCode(tenderZone);
  if (!source || !tender || source === tender) return null;
  const minutes = clockMinutes(time);
  if (minutes === null) return null;
  const shifted = minutes + Math.round((OFFSET_HOURS[tender] - OFFSET_HOURS[source]) * 60);
  const wrapped = ((shifted % 1440) + 1440) % 1440;
  return formatClock(wrapped);
}

export function formatCutoff(time: string, sourceZone: string, tenderZone: string | null): string {
  const source = zoneCode(sourceZone);
  if (!source) return time;
  const converted = tenderZone ? convertZonedTime(time, source, tenderZone) : null;
  const tender = zoneCode(tenderZone);
  if (converted && tender) return `${normaliseClock(time)} ${source} (${converted} ${tender})`;
  return `${normaliseClock(time)} ${source}`;
}

function clockMinutes(value: string): number | null {
  const match = value.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (!match) return null;
  let hour = Number(match[1]) % 12;
  if (/pm/i.test(match[3])) hour += 12;
  return hour * 60 + Number(match[2] ?? 0);
}

function formatClock(minutes: number): string {
  const hour24 = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const suffix = hour24 >= 12 ? "pm" : "am";
  const hour = hour24 % 12 || 12;
  return `${hour}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function normaliseClock(value: string): string {
  const minutes = clockMinutes(value);
  return minutes === null ? value : formatClock(minutes);
}

export function zoneCode(value: string | null | undefined): string | null {
  return value?.match(new RegExp(`\\b(${ZONES})\\b`, "i"))?.[1]?.toUpperCase() ?? null;
}

function clockTime(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i)?.[0]?.replace(/\s+/g, " ")
    ?? value.match(/\b(?:[01]?\d|2[0-3]):[0-5]\d\b/)?.[0]
    ?? null;
}

function calendarDay(value: string): string | null {
  const named = value.match(
    /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)?\s*\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i,
  )?.[0]?.replace(/\s+/g, " ").trim();
  if (named) return named;
  const iso = value.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
  if (iso) return iso;
  return value.match(/\b\d{1,2}[\/.]\d{1,2}[\/.]20\d{2}\b/)?.[0] ?? null;
}

function stripZones(value: string): string {
  return value.replace(new RegExp(`\\b(?:${ZONES})\\b(?:\\s*\\(\\s*detected\\s*\\))?`, "gi"), "").replace(/\s+/g, " ").trim();
}
