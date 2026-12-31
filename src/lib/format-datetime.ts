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
