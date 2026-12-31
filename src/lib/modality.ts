const NON_MANDATORY =
  /\b(?:not mandatory|not required|is not required|are not required|no longer required|encouraged|desirable|preferred|optional|may\b|can be considered|advantageous|if held|where held)\b/i;

const MANDATORY = /\b(?:must|mandatory|shall|required|is required|are required|compulsory|non-conforming if omitted)\b/i;

export type RequirementModality = "mandatory" | "optional" | "unstated";

export function requirementModality(sentence: string | null | undefined): RequirementModality {
  if (!sentence) return "unstated";
  if (NON_MANDATORY.test(sentence)) return "optional";
  if (MANDATORY.test(sentence)) return "mandatory";
  return "unstated";
}

export function isOptionalRequirement(sentence: string | null | undefined): boolean {
  return requirementModality(sentence) === "optional";
}

export function isMandatoryRequirement(sentence: string | null | undefined): boolean {
  return requirementModality(sentence) === "mandatory";
}

export function explicitlyMandatory(sentence: string | null | undefined): boolean {
  if (!sentence || isOptionalRequirement(sentence)) return false;
  return /\b(?:must|shall|mandatory|required|compulsory|non-conforming)\b/i.test(sentence);
}
