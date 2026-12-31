const ZONES = "AWST|ACST|ACDT|AEST|AEDT";

export function sanitiseText(value: string): string {
  if (!value) return value;
  let next = value.replace(/\s+/g, " ").trim();
  next = next.replace(/\b(Complete)\s+\1\b/gi, "$1");
  next = next.replace(/\bComplete\s+Completed\b/gi, "Complete");
  next = next.replace(/\bCompleted\s+Complete\b/gi, "Complete");
  next = next.replace(/^(Complete|Submit|Acknowledge|Lodge|Attach|Provide|Return|Confirm|Obtain|Prepare|Diary|Price|Attend|Enter|Include)\s+(Complete|Submit|Acknowledge|Lodge|Attach|Provide|Return|Confirm|Obtain|Prepare|Diary|Price|Attend|Enter|Include|Completed)\b/i, "$2");
  next = next.replace(new RegExp(`\\b(${ZONES})(?:\\s*\\(\\s*detected\\s*\\))?\\s+\\1\\b`, "gi"), "$1");
  next = next.replace(new RegExp(`\\b(${ZONES})\\s*\\(\\s*detected\\s*\\)\\s*\\1\\b`, "gi"), "$1");
  next = next.replace(/(This is not a pass\.)(?:\s*This is not a pass\.)+/gi, "$1");
  next = next.replace(/\bfor\s+\./gi, ".");
  next = next.replace(/\bfor\s+$/i, "").trim();
  next = next.replace(/\s+\./g, ".");
  next = next.replace(/\.{2,}/g, ".");
  return next;
}

export function sanitiseReportText<T>(value: T): T {
  if (typeof value === "string") return sanitiseText(value) as T;
  if (Array.isArray(value)) return value.map((item) => sanitiseReportText(item)) as T;
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) next[key] = sanitiseReportText(item);
    return next as T;
  }
  return value;
}
