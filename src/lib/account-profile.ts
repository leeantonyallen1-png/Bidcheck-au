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
};

export const EMPTY_COMPANY_PROFILE: SavedCompanyProfile = {
  companyName: "",
  abn: "",
  acn: "",
  trade: "civil",
  waBased: true,
  state: "WA",
  plLimit: "20m",
  plExpiry: "",
  piLimit: "none",
  piExpiry: "",
  workersComp: true,
  wcExpiry: "",
  plantLimit: "",
  iso9001: false,
  iso45001: false,
  iso14001: false,
  licencesNotes: "",
};

export function companyProfileToAnalysis(profile: SavedCompanyProfile): CompanyProfile {
  return {
    ...DEFAULT_PROFILE,
    tradeType: profile.trade,
    waBased: profile.waBased,
    publicLiability: profile.plLimit,
    professionalIndemnity: profile.piLimit,
    workersComp: profile.workersComp,
    iso9001: profile.iso9001,
    iso45001: profile.iso45001,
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
    "No GST charged — not currently registered for GST · ABN 32 699 029 591",
  ].join("\n");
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
