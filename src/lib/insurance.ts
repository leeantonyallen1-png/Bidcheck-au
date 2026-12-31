import { profileLiabilityMillions } from "./parser";
import type { CompanyProfile, PageText, PiLevel } from "./types";

function profilePiMillions(level: PiLevel): number {
  if (level === "10m") return 10;
  if (level === "5m") return 5;
  if (level === "2m") return 2;
  return 0;
}

export type InsuranceType =
  | "public liability"
  | "workers compensation"
  | "professional indemnity"
  | "contract works"
  | "motor vehicle";

export type CoverageState = "meets" | "below" | "unknown";

export type InsuranceResponsibility = {
  type: InsuranceType;
  party: "principal" | "head contractor" | "tenderer";
  statement: string;
};

const TYPE_PATTERNS: Array<{ type: InsuranceType; pattern: RegExp }> = [
  { type: "public liability", pattern: /public liability/i },
  { type: "workers compensation", pattern: /workers['’]?\s*compensation/i },
  { type: "professional indemnity", pattern: /professional indemnity/i },
  { type: "contract works", pattern: /contract works/i },
  { type: "motor vehicle", pattern: /motor vehicle|mobile plant/i },
];

export function insuranceTypesOf(value: string): InsuranceType[] {
  return TYPE_PATTERNS.filter((item) => item.pattern.test(value)).map((item) => item.type);
}

export function otherPartyHolds(value: string): boolean {
  return /held by the principal|maintained by the principal|carried by the principal|principal(?:'s| is to| shall| will| maintains| holds| carries)|(?:held|maintained|carried|arranged) by the head contractor|head contractor(?:'s| is to| shall| will| maintains| holds| carries)|not required to arrange|tenderer is not required|not required of the tenderer/i.test(
    value,
  );
}

export function otherPartyName(value: string): "principal" | "head contractor" | null {
  if (/head contractor/i.test(value) && otherPartyHolds(value)) return "head contractor";
  if (/principal/i.test(value) && otherPartyHolds(value)) return "principal";
  return otherPartyHolds(value) ? "principal" : null;
}

export function collectInsuranceResponsibility(pages: PageText[]): InsuranceResponsibility[] {
  const found: InsuranceResponsibility[] = [];
  for (const page of pages) {
    const sentences = page.text.replace(/\s*\n\s*/g, " ").split(/(?<=[.;])\s+/);
    for (const sentence of sentences) {
      for (const type of insuranceTypesOf(sentence)) {
        const party = otherPartyForType(sentence, type);
        if (!party) continue;
        if (found.some((item) => item.type === type && item.party === party)) continue;
        found.push({ type, party, statement: sentence.trim() });
      }
    }
  }
  return found;
}

export function carriedByOtherParty(type: InsuranceType, pages: PageText[], extra = ""): InsuranceResponsibility | null {
  const sentences = extra.replace(/\s*\n\s*/g, " ").split(/(?<=[.;])\s+/);
  for (const sentence of sentences) {
    const party = otherPartyForType(sentence, type);
    if (!party) continue;
    return { type, party, statement: sentence };
  }
  return collectInsuranceResponsibility(pages).find((item) => item.type === type) ?? null;
}

export function otherPartyForType(sentence: string, type: InsuranceType): "principal" | "head contractor" | null {
  if (!insuranceTypesOf(sentence).includes(type)) return null;
  const sentences = sentence.replace(/\s*\n\s*/g, " ").split(/(?<=[.;])\s+/).filter(Boolean);
  if (sentences.length > 1) {
    for (const part of sentences) {
      if (!insuranceTypesOf(part).includes(type)) continue;
      const party = otherPartyForType(part, type);
      if (party) return party;
      if (tendererHolds(part, type)) return null;
    }
    return null;
  }
  const clauses = sentence.split(/\s*(?:;|\band the\b|\bbut\b)\s*/i).filter(Boolean);
  const relevant = clauses.filter((clause) => insuranceTypesOf(clause).includes(type));
  const scope = relevant.length ? relevant : [typeWindow(sentence, type)];
  for (const clause of scope) {
    if (tendererHolds(clause, type)) return null;
    if (!otherPartyHolds(clause) || !insuranceTypesOf(clause).includes(type)) continue;
    if (insuranceTypesOf(clause).length > 1 && !otherPartyHolds(typeWindow(clause, type))) continue;
    return otherPartyName(clause) === "head contractor" ? "head contractor" : "principal";
  }
  return null;
}

function tendererHolds(clause: string, type: InsuranceType): boolean {
  if (!insuranceTypesOf(clause).includes(type)) return false;
  return /\b(?:subcontractor|tenderer|respondent|contractor)\b.{0,40}\b(?:must|shall|is required to|are required to)\b.{0,40}\b(?:hold|maintain|effect|arrange)\b/i.test(clause)
    && !/\bhead contractor\b.{0,24}\b(?:maintains|holds|carries)\b/i.test(clause);
}

function typeWindow(sentence: string, type: InsuranceType): string {
  const pattern = TYPE_PATTERNS.find((item) => item.type === type)?.pattern;
  const index = pattern ? sentence.search(pattern) : -1;
  if (index < 0) return sentence;
  return sentence.slice(Math.max(0, index - 80), Math.min(sentence.length, index + 80));
}

export function clauseImposesOnTenderer(requirement: string, excerpt: string, type: InsuranceType): boolean {
  const clause = `${requirement} ${excerpt}`;
  if (!insuranceTypesOf(clause).includes(type) && !insuranceTypesOf(requirement).includes(type)) return false;
  if (!insuranceTypesOf(excerpt).includes(type) && !insuranceTypesOf(requirement).includes(type)) return false;
  if (otherPartyForType(clause, type)) return false;
  return (
    insuranceTypesOf(requirement).includes(type) &&
    (insuranceTypesOf(excerpt).includes(type) || /insurance|certificate|cover/i.test(excerpt))
  );
}

export function coverageState(type: InsuranceType, profile: CompanyProfile, text: string): CoverageState {
  const threshold = Number(text.match(/\$?\s*(\d+(?:\.\d+)?)\s*(?:million|m)\b/i)?.[1] ?? "");
  if (type === "public liability") {
    if (profile.profileUnknown || profile.publicLiability === "unknown") return "unknown";
    if (!Number.isFinite(threshold) || threshold <= 0) return profileLiabilityMillions(profile) > 0 ? "meets" : "below";
    return profileLiabilityMillions(profile) >= threshold ? "meets" : "below";
  }
  if (type === "workers compensation") {
    if (profile.profileUnknown || profile.workersCompStatus === "unknown") return "unknown";
    return profile.workersComp || profile.workersCompStatus === "yes" ? "meets" : "below";
  }
  if (type === "professional indemnity") {
    if (profile.profileUnknown || profile.professionalIndemnity === "unknown") return "unknown";
    if (!Number.isFinite(threshold) || threshold <= 0) return profilePiMillions(profile.professionalIndemnity) > 0 ? "meets" : "unknown";
    return profilePiMillions(profile.professionalIndemnity) >= threshold ? "meets" : "below";
  }
  if (type === "motor vehicle") {
    if (profile.profileUnknown || profile.motorVehiclePlantStatus === "unknown") return "unknown";
    if (!profile.motorVehiclePlant || /^unknown$/i.test(profile.motorVehiclePlant)) return "unknown";
    return "meets";
  }
  return "unknown";
}

export function coverageLabel(state: CoverageState): string {
  if (state === "meets") return "meets";
  if (state === "below") return "below requirement";
  return "unknown";
}
