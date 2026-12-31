const DOUBLED = /\b(\w+) \1\b/i;
const PREFIX = /^(Complete|Prepare|Submit|Provide)( and sign)? [A-Z][a-z]+/;
const TWO_IMPERATIVES = /^(Sign and lodge|Complete and sign|Complete|Prepare|Submit|Provide)\s+(Submit|Complete|Provide|Prepare|Sign|Verify|Enclose|Acknowledge|Signed)\b/i;
const REPEATED_ZONE = /\b(AWST|ACST|ACDT|AEST|AEDT)\b(?:\s*[·•,]\s*|\s+)\1\b/i;

export function outputGuardIssues(value: string): string[] {
  const issues: string[] = [];
  if (!value) return issues;
  if (DOUBLED.test(value)) issues.push("doubled word");
  if (PREFIX.test(value.trim())) issues.push("verb prefix");
  if (TWO_IMPERATIVES.test(value.trim())) issues.push("two imperatives");
  if (REPEATED_ZONE.test(value)) issues.push("repeated timezone");
  return issues;
}

export function repairOutput(value: string, label = "output"): string {
  if (!value) return value;
  let next = value;
  const before = next;
  next = next.replace(/^(Complete|Prepare|Submit|Provide)(?: and sign)?\s+(?=[A-Z][a-z]+)/, "");
  next = next.replace(/^(Sign and lodge|Complete and sign)\s+(?=(Submit|Complete|Provide|Prepare|Sign|Verify|Enclose|Acknowledge|Signed)\b)/i, "");
  next = next.replace(/^Sign and lodge Signed\s+/i, "Sign and lodge ");
  let previous = "";
  while (previous !== next) {
    previous = next;
    next = next.replace(/\b(\w+) \1\b/gi, "$1");
    next = next.replace(/\b(AWST|ACST|ACDT|AEST|AEDT)\b(?:\s*[·•,]\s*|\s+)\1\b/gi, "$1");
  }
  next = next.replace(/\s+/g, " ").trim();
  if (next !== before.replace(/\s+/g, " ").trim()) {
    console.info("Output guard repaired", label, outputGuardIssues(before).join(", ") || "hygiene");
  }
  return next;
}

export function guardRenderedText(value: string, label = "output"): string {
  return repairOutput(value, label);
}

export function guardUnknown<T>(value: T, label = "output"): T {
  if (typeof value === "string") return repairOutput(value, label) as T;
  if (Array.isArray(value)) return value.map((item, index) => guardUnknown(item, `${label}[${index}]`)) as T;
  if (value && typeof value === "object") {
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) next[key] = guardUnknown(item, `${label}.${key}`);
    return next as T;
  }
  return value;
}
