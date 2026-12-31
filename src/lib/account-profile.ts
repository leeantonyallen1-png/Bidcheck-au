import type { CompanyProfile, InsuranceLevel, PiLevel, TradeType } from "./types";
import { DEFAULT_PROFILE } from "./types";
import { expiryLabel, expiryStatus } from "./expiry";

export type SavedCompanyProfile = {
  companyName: string;
  abn: string;
  acn: string;
  trade: TradeType;
  waBased: boolean;
  state: string;
  plLimit: InsuranceLevel;
  plExpiry: string;
  piLimit: PiLevel;
  piExpiry: string;
  workersComp: boolean;
  wcExpiry: string;
  plantLimit: string;
  iso9001: boolean;
  iso45001: boolean;
  iso14001: boolean;
  licencesNotes: string;
  licences: Array<{ kind: string; number: string; expiry: string }>;
  insurances: Array<{ kind: string; limit: string; expiry: string }>;
  prequalificationRows: Array<{ name: string; reference: string; expiry: string }>;
  prequalifications: string;
  certifications: string;
  standardExclusions: string;
  capacity: string;
  experience: string;
};

export const EMPTY_COMPANY_PROFILE: SavedCompanyProfile = {
  companyName: "",
  abn: "",
  acn: "",
  trade: "civil",
  waBased: true,
  state: "WA",
  plLimit: "none",
  plExpiry: "",
  piLimit: "none",
  piExpiry: "",
  workersComp: false,
  wcExpiry: "",
  plantLimit: "",
  iso9001: false,
  iso45001: false,
  iso14001: false,
  licencesNotes: "",
  licences: [],
  insurances: [],
  prequalificationRows: [],
  prequalifications: "",
  certifications: "",
  standardExclusions: "",
  capacity: "",
  experience: "",
};

export function companyProfileIsEmpty(profile: SavedCompanyProfile): boolean {
  return !profile.companyName.trim() && !profile.abn.trim() && profile.plLimit === "none" && !profile.workersComp && profile.licences.length === 0;
}

export function companyProfileToAnalysis(profile: SavedCompanyProfile, today = new Date().toISOString().slice(0, 10)): CompanyProfile {
  const expired = (value: string) => Boolean(value && value < today);
  const licenceHeld = (kind: RegExp) =>
    (profile.licences ?? []).some((item) => kind.test(item.kind) && item.number.trim() && !expired(item.expiry)) ||
    (kind.test(profile.licencesNotes) && !profile.licences.length);
  return {
    ...DEFAULT_PROFILE,
    tradeType: profile.trade,
    waBased: profile.waBased,
    publicLiability: expired(profile.plExpiry) ? "none" : profile.plLimit,
    professionalIndemnity: expired(profile.piExpiry) ? "none" : profile.piLimit,
    workersComp: profile.workersComp && !expired(profile.wcExpiry),
    companyName: profile.companyName,
    experience: profile.experience,
    capacity: profile.capacity,
    iso14001: profile.iso14001,
    motorVehiclePlant: profile.plantLimit,
    plExpiry: profile.plExpiry,
    piExpiry: profile.piExpiry,
    wcExpiry: profile.wcExpiry,
    workersCompStatus: profile.workersComp ? "yes" : "no",
    iso9001Status: profile.iso9001 ? "yes" : "no",
    iso45001Status: profile.iso45001 ? "yes" : "no",
    iso14001Status: profile.iso14001 ? "yes" : "no",
    iso9001: profile.iso9001 || /iso\s?9001/i.test(profile.certifications),
    iso45001: profile.iso45001 || /iso\s?45001/i.test(profile.certifications),
    electricalLicence: licenceHeld(/electrical/i),
    highRiskWorkLicences: licenceHeld(/high-risk|scaffold|dogging|rigging/i),
    prequalifications: prequalificationText(profile),
    profileUnknown: companyProfileIsEmpty(profile),
  };
}

export function credentialSummary(profile: SavedCompanyProfile): string {
  const pl = expiryLabel(expiryStatus(profile.plExpiry));
  const pi = expiryLabel(expiryStatus(profile.piExpiry));
  const wc = expiryLabel(expiryStatus(profile.wcExpiry));
  return [
    "BidCheck AU — Pre-qualification credentials",
    `Company: ${profile.companyName || "Not entered"}`,
    `ABN: ${profile.abn || "Not entered"}`,
    `ACN: ${profile.acn || "Not entered"}`,
    `Trade: ${profile.trade}`,
    `Location: ${profile.waBased ? "WA-based" : "Not WA-based"}${profile.state ? ` · ${profile.state}` : ""}`,
    `Public Liability: ${limitLabel(profile.plLimit)}${profile.plExpiry ? ` · expires ${profile.plExpiry}` : ""}${pl ? ` · ${pl}` : ""}`,
    `Professional Indemnity: ${piLabel(profile.piLimit)}${profile.piExpiry ? ` · expires ${profile.piExpiry}` : ""}${pi ? ` · ${pi}` : ""}`,
    `Workers Compensation: ${profile.workersComp ? "Yes" : "No"}${profile.wcExpiry ? ` · expires ${profile.wcExpiry}` : ""}${wc ? ` · ${wc}` : ""}`,
    `Plant / contract works: ${profile.plantLimit || "Not entered"}`,
    `ISO 9001: ${profile.iso9001 ? "Yes" : "No"} · ISO 45001: ${profile.iso45001 ? "Yes" : "No"} · ISO 14001: ${profile.iso14001 ? "Yes" : "No"}`,
    `Licences: ${profile.licencesNotes || "Not entered"}`,
    `Licence register: ${profile.licences.length ? profile.licences.map((item) => `${item.kind} ${item.number}${item.expiry ? ` exp ${item.expiry}` : ""}`).join("; ") : "Not entered"}`,
    `Insurance register: ${(profile.insurances ?? []).length ? profile.insurances.map((item) => `${item.kind} ${item.limit}${item.expiry ? ` exp ${item.expiry}` : ""}`).join("; ") : "Not entered"}`,
    `Prequalifications: ${prequalificationText(profile) || "Not entered"}`,
    `Certifications: ${profile.certifications || "Not entered"}`,
    `Standard exclusions: ${profile.standardExclusions || "Not entered"}`,
    `Capacity: ${profile.capacity || "Not entered"}`,
    "No GST charged — not currently registered for GST · ABN 32 699 029 591",
  ].join("\n");
}

export function prequalificationText(profile: Pick<SavedCompanyProfile, "prequalifications" | "prequalificationRows">): string {
  const rows = (profile.prequalificationRows ?? [])
    .map((item) => [item.name, item.reference, item.expiry].filter(Boolean).join(" "))
    .filter(Boolean);
  return rows.length ? rows.join("; ") : profile.prequalifications || "";
}

function limitLabel(limit: InsuranceLevel): string {
  if (limit === "50m") return "$50 million";
  if (limit === "20m") return "$20 million";
  if (limit === "10m") return "$10 million";
  return "None";
}

function piLabel(limit: PiLevel): string {
  if (limit === "10m") return "$10 million+";
  if (limit === "5m") return "$5 million";
  if (limit === "2m") return "$2 million";
  return "None";
}
