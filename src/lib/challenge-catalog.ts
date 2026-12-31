import type { CompanyProfile } from "./types";
import { DEFAULT_PROFILE } from "./types";

export type ChallengePackId = "civil-infrastructure" | "mining-services" | "industrial-maintenance";

export type ChallengeDocument = {
  fileName: string;
  title: string;
  href: string;
};

export type ChallengePack = {
  id: ChallengePackId;
  title: string;
  sector: string;
  summary: string;
  documents: ChallengeDocument[];
};

export const CHALLENGE_PACKS: ChallengePack[] = [
  {
    id: "civil-infrastructure",
    title: "Kestrel Road reconstruction",
    sector: "Civil infrastructure",
    summary: "Fictional Shire of Wattleford RFT with conditions, specification, returnables, pricing, special conditions and Addendum 1.",
    documents: [
      { fileName: "01-Conditions-of-Tendering.pdf", title: "Conditions of Tendering", href: "/challenge-packs/civil-infrastructure/01-Conditions-of-Tendering.pdf" },
      { fileName: "02-Specification-Extract.pdf", title: "Specification extract", href: "/challenge-packs/civil-infrastructure/02-Specification-Extract.pdf" },
      { fileName: "03-Returnable-Schedules.pdf", title: "Returnable schedules", href: "/challenge-packs/civil-infrastructure/03-Returnable-Schedules.pdf" },
      { fileName: "04-Pricing-Schedule.pdf", title: "Pricing schedule", href: "/challenge-packs/civil-infrastructure/04-Pricing-Schedule.pdf" },
      { fileName: "05-Special-Conditions.pdf", title: "Special conditions", href: "/challenge-packs/civil-infrastructure/05-Special-Conditions.pdf" },
      { fileName: "06-Addendum-1.pdf", title: "Addendum 1", href: "/challenge-packs/civil-infrastructure/06-Addendum-1.pdf" },
    ],
  },
  {
    id: "mining-services",
    title: "Harrier mine shutdown support",
    sector: "Mining services",
    summary: "Fictional Redmesa Resources Pilbara package with site access, FIFO, commercial traps and two addenda.",
    documents: [
      { fileName: "01-Invitation-and-Conditions.pdf", title: "Invitation and conditions", href: "/challenge-packs/mining-services/01-Invitation-and-Conditions.pdf" },
      { fileName: "02-Site-Access-Induction-FIFO.pdf", title: "Site access, induction and FIFO", href: "/challenge-packs/mining-services/02-Site-Access-Induction-FIFO.pdf" },
      { fileName: "03-WHS-PCBU-Returnables.pdf", title: "WHS and PCBU returnables", href: "/challenge-packs/mining-services/03-WHS-PCBU-Returnables.pdf" },
      { fileName: "04-Commercial-Terms.pdf", title: "Commercial terms", href: "/challenge-packs/mining-services/04-Commercial-Terms.pdf" },
      { fileName: "05-Addendum-1.pdf", title: "Addendum 1", href: "/challenge-packs/mining-services/05-Addendum-1.pdf" },
      { fileName: "06-Addendum-2.pdf", title: "Addendum 2", href: "/challenge-packs/mining-services/06-Addendum-2.pdf" },
    ],
  },
  {
    id: "industrial-maintenance",
    title: "Harbourline shutdown panel",
    sector: "Industrial maintenance",
    summary: "Fictional processing-plant panel with schedule of rates, KPIs, licences, ISO gates, a missing attachment and Addendum 1.",
    documents: [
      { fileName: "01-Panel-Invitation.pdf", title: "Panel invitation", href: "/challenge-packs/industrial-maintenance/01-Panel-Invitation.pdf" },
      { fileName: "02-Schedule-of-Rates.pdf", title: "Schedule of rates", href: "/challenge-packs/industrial-maintenance/02-Schedule-of-Rates.pdf" },
      { fileName: "03-KPIs-and-Licences.pdf", title: "KPIs and licences", href: "/challenge-packs/industrial-maintenance/03-KPIs-and-Licences.pdf" },
      { fileName: "04-Addendum-1.pdf", title: "Addendum 1", href: "/challenge-packs/industrial-maintenance/04-Addendum-1.pdf" },
    ],
  },
];

export const CHALLENGE_DEFAULTS: Record<ChallengePackId, CompanyProfile> = {
  "civil-infrastructure": DEFAULT_PROFILE,
  "mining-services": {
    ...DEFAULT_PROFILE,
    tradeType: "other",
    publicLiability: "20m",
    professionalIndemnity: "none",
    workersComp: true,
    iso45001: false,
    siteVisitAttended: false,
  },
  "industrial-maintenance": {
    ...DEFAULT_PROFILE,
    tradeType: "electrical",
    electricalLicence: true,
    highRiskWorkLicences: false,
    iso9001: false,
    iso45001: false,
  },
};

export const CHALLENGE_PRESETS: Array<{ id: string; label: string; profile: CompanyProfile }> = [
  { id: "default", label: "Default civil WA profile", profile: DEFAULT_PROFILE },
  {
    id: "underinsured",
    label: "Underinsured civil contractor",
    profile: { ...DEFAULT_PROFILE, publicLiability: "10m", professionalIndemnity: "none" },
  },
  {
    id: "uninsured",
    label: "No PL or workers compensation",
    profile: { ...DEFAULT_PROFILE, publicLiability: "none", workersComp: false },
  },
  {
    id: "covered",
    label: "Licensed, insured and ISO certified",
    profile: {
      ...DEFAULT_PROFILE,
      tradeType: "electrical",
      publicLiability: "50m",
      professionalIndemnity: "10m",
      workersComp: true,
      iso9001: true,
      iso45001: true,
      electricalLicence: true,
      highRiskWorkLicences: true,
      siteVisitAttended: true,
      prequalifications: "Redmesa vendor portal prequalification noted — manual check still required",
    },
  },
];

export function isChallengePackId(value: string): value is ChallengePackId {
  return CHALLENGE_PACKS.some((pack) => pack.id === value);
}
