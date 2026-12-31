import {
  annexureWindow,
  findAllCitations,
  findCitation,
  fullText,
  isInactiveAnnexureValue,
  operativePages,
  pageContains,
  sentenceAround,
} from "./citations";
import { isOptionalRequirement } from "./modality";
import { clauseFromMatch } from "./quote-verify";
import { extractEvaluationCriteria, type EvaluationCriterion } from "./evaluation";
import { extractObligations, type ExtractedObligation } from "./requirement-extract";
import type {
  Citation,
  CompanyProfile,
  DateItem,
  PageText,
  RedFlag,
  ScheduleItem,
} from "./types";

export type ParsedTender = {
  tenderTitle: string;
  principal: string;
  reference: string | null;
  timezone: string;
  timezoneLabel: string;
  timezoneNote: string;
  dates: DateItem[];
  requirements: ExtractedRequirements;
  schedules: ScheduleItem[];
  redFlags: RedFlag[];
  workersCompLegacyAct: boolean;
  missingAddendum: boolean;
  obligations: ExtractedObligation[];
  evaluationCriteria: EvaluationCriterion[];
  jurisdiction: string | null;
  secondaryChecks?: Array<{ id: string; requirement: string; detail: string; citation: Citation | null }>;
  contractForm?: string | null;
  issuingOrganisation?: string | null;
  headContractPrincipal?: string | null;
  aiCanonical?: boolean;
};

export type ExtractedRequirements = {
  publicLiabilityMillions: number | null;
  publicLiabilityCitation: Citation | null;
  workersComp: boolean;
  workersCompMillions: number | null;
  workersCompCitation: Citation | null;
  professionalIndemnityMillions: number | null;
  piCitation: Citation | null;
  electricalLicence: boolean;
  electricalCitation: Citation | null;
  plumbingLicence: boolean;
  plumbingCitation: Citation | null;
  builderRegistration: boolean;
  builderCitation: Citation | null;
  licencesRequired: boolean;
  licencesCitation: Citation | null;
  iso9001: boolean;
  iso9001Required: boolean;
  iso9001Citation: Citation | null;
  iso45001: boolean;
  iso45001Required: boolean;
  iso45001Citation: Citation | null;
  iso14001: boolean;
  iso14001Required: boolean;
  iso14001Citation: Citation | null;
  motorVehiclePlant: boolean;
  motorVehiclePlantMillions: number | null;
  motorVehiclePlantCitation: Citation | null;
  plantEquipment: boolean;
  plantEquipmentCitation: Citation | null;
  contractWorks: boolean;
  contractWorksByHeadContractor: boolean;
  contractWorksCitation: Citation | null;
  qualitySystem: boolean;
  qualityCitation: Citation | null;
  siteInduction: boolean;
  inductionCitation: Citation | null;
  abn: boolean;
  abnCitation: Citation | null;
  buyLocal: boolean;
  buyLocalCitation: Citation | null;
  regionalPreference: boolean;
  regionalCitation: Citation | null;
  whiteCard: boolean;
  whiteCardCitation: Citation | null;
  waMention: boolean;
  workersCompLegacyAct: boolean;
  piRequiredForLodgement: boolean;
  publicLiabilityStage: "pre_award" | "hard_blocker";
  workersCompStage: "pre_award" | "hard_blocker";
  professionalIndemnityStage: "pre_award" | "hard_blocker";
  licenceStage: "pre_award" | "hard_blocker";
  addendumAcknowledgement: boolean;
  addendumAcknowledgementCitation: Citation | null;
};

const MONTHS: Record<string, number> = {
  january: 0,
  february: 1,
  march: 2,
  april: 3,
  may: 4,
  june: 5,
  july: 6,
  august: 7,
  september: 8,
  october: 9,
  november: 10,
  december: 11,
};

const PLACEHOLDER_PRINCIPAL = /^(?:the\s+)?(?:principal|contractor|tenderer|superintendent|shire of principal|city of principal)$/i;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

export type DetectedTimezone = {
  zone: string | null;
  label: string;
  note: string;
  waTender: boolean;
};

export function parseTender(pages: PageText[]): ParsedTender {
  const text = fullText(pages);
  const detected = detectTimezone(text);
  const requirements = extractRequirements(pages, text);

  return {
    tenderTitle: extractTitle(pages, text),
    principal: extractPrincipal(pages, text),
    reference: extractReference(text),
    timezone: detected.zone ?? detected.label,
    timezoneLabel: detected.label,
    timezoneNote: detected.note,
    dates: extractDates(pages, jurisdictionTimezoneFallback(text, detected.label)),
    requirements,
    schedules: mergeObligationSchedules(extractSchedules(pages), extractObligations(pages)),
    redFlags: extractRedFlags(pages, text),
    obligations: extractObligations(pages),
    evaluationCriteria: extractEvaluationCriteria(pages),
    jurisdiction: detectJurisdiction(text),
    workersCompLegacyAct: requirements.workersCompLegacyAct,
    missingAddendum: hasMissingAddendum(pages),
  };
}

export function addendumNumber(fileName?: string | null, text?: string): number {
  const fromName = fileName?.match(/addend(?:um|a)[-_\s.]*(?:no\.?|number|#)?[-_\s.]*0*(\d+)/i);
  if (fromName) return Number(fromName[1]);
  const titleLines = (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8);
  for (const line of titleLines) {
    const heading = line.match(/^addendum\s*(?:no\.?|number|#)?\s*0*(\d+)\b/i);
    if (heading) return Number(heading[1]);
  }
  return 0;
}

function pageRank(page: PageText): number {
  return addendumNumber(page.fileName, page.text);
}

function hasMissingAddendum(pages: PageText[]): boolean {
  const text = fullText(pages);
  const referenced = [...text.matchAll(/\bAddendum\s*(?:No\.?|Number|#)?\s*0*(\d+)\b/gi)].map((match) => Number(match[1]));
  if (!referenced.length) return false;
  const present = new Set(pages.map((page) => addendumNumber(page.fileName, page.text)).filter((value) => value > 0));
  return referenced.some((number) => !present.has(number));
}

export function detectTimezone(text: string): DetectedTimezone {
  const waTender = /Western Australia|\bWA\b|Perth/i.test(text);
  const explicit = text.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/);
  if (explicit?.[1]) {
    const zone = explicit[1].toUpperCase();
    return {
      zone,
      label: `${zone} (detected)`,
      note: `Timezone stated in the RFT: ${zone} (detected). Confirm any daylight-saving change if the close falls near a clock change.`,
      waTender,
    };
  }
  if (/Western Standard Time|UTC\+8/i.test(text)) {
    return {
      zone: "AWST",
      label: "AWST (detected)",
      note: "Timezone stated in the RFT: AWST (detected).",
      waTender: true,
    };
  }
  if (/Central Standard Time|UTC\+9:30/i.test(text)) {
    return {
      zone: "ACST",
      label: "ACST (detected)",
      note: "Timezone stated in the RFT: ACST (detected). Confirm ACDT if the close falls in daylight saving.",
      waTender,
    };
  }
  if (/Eastern Standard Time|UTC\+10/i.test(text)) {
    return {
      zone: "AEST",
      label: "AEST (detected)",
      note: "Timezone stated in the RFT: AEST (detected). Confirm AEDT if the close falls in daylight saving.",
      waTender,
    };
  }

  const stateCue = detectStateCue(text);
  if (stateCue) {
    return {
      zone: stateCue.zone,
      label: `${stateCue.zone} (detected)`,
      note: `No clock abbreviation was printed. ${stateCue.zone} (detected) from the ${stateCue.state} cue in the RFT. Confirm the closing timezone on the lodgement clause.`,
      waTender: stateCue.state === "WA" || waTender,
    };
  }

  return {
    zone: null,
    label: "Unstated — verify local tender timezone",
    note: "Unstated — verify local tender timezone. The RFT did not state AWST, ACST, ACDT, AEST or AEDT, and no clear state cue was found.",
    waTender: false,
  };
}

const STATE_CUES: Array<{ state: string; zone: string; pattern: RegExp }> = [
  { state: "NT", zone: "ACST", pattern: /Northern Territory|\bNT\b|Darwin/i },
  { state: "SA", zone: "ACST", pattern: /South Australia|\bSA\b|Adelaide/i },
  { state: "WA", zone: "AWST", pattern: /Western Australia|\bWA\b|Perth/i },
  { state: "QLD", zone: "AEST", pattern: /Queensland|\bQLD\b|Brisbane/i },
  { state: "NSW", zone: "AEST", pattern: /New South Wales|\bNSW\b|Sydney/i },
  { state: "VIC", zone: "AEST", pattern: /\bVictoria\b|\bVIC\b|Melbourne/i },
  { state: "TAS", zone: "AEST", pattern: /Tasmania|\bTAS\b|Hobart/i },
  { state: "ACT", zone: "AEST", pattern: /Australian Capital Territory|\bACT\b|Canberra/i },
];

function detectStateCue(text: string): { state: string; zone: string } | null {
  return STATE_CUES.find((cue) => cue.pattern.test(text)) ?? null;
}

export function detectJurisdiction(text: string): string | null {
  const scoped = [
    text.match(/\bgoverning law\b[^.\n]{0,100}/i)?.[0],
    text.match(/\b(?:site(?: address)?|works(?: location)?|location of (?:the )?works)\b[^.\n]{0,100}/i)?.[0],
    text.match(/\b(?:principal|issued by|client|buyer address|address)\b[^.\n]{0,100}/i)?.[0],
    text.match(/\b(?:Act|legislation)\b[^.\n]{0,80}/i)?.[0],
    text.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/)?.[0],
  ].filter((value): value is string => Boolean(value));
  for (const source of scoped) {
    const cue = detectStateCue(source);
    if (cue) return cue.state;
  }
  const found = STATE_CUES.filter((cue) => cue.pattern.test(text));
  if (found.length === 1) return found[0].state;
  if (found.some((cue) => cue.state === "NT") && !/\bgoverning law\b[^.\n]{0,80}(?:Western Australia|South Australia)/i.test(text)) {
    const siteOrLaw = `${text.match(/\bgoverning law\b[^.\n]{0,100}/i)?.[0] ?? ""} ${text.match(/\bsite\b[^.\n]{0,100}/i)?.[0] ?? ""}`;
    if (/Northern Territory|\bNT\b|Darwin/i.test(siteOrLaw) || /Northern Territory|\bNT\b|Darwin/i.test(text)) return "NT";
  }
  return found[0]?.state ?? null;
}

export function jurisdictionFromProfile(profile: { operatingJurisdictions?: string; licenceJurisdiction?: string; waBased?: boolean }): string | null {
  const haystack = `${profile.operatingJurisdictions ?? ""} ${profile.licenceJurisdiction ?? ""}`;
  const cue = detectStateCue(haystack);
  if (cue) return cue.state;
  return profile.waBased ? "WA" : null;
}

function extractTitle(pages: PageText[], text: string): string {
  const cover = pages[0]?.text ?? text;
  const lines = cover
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const numberedTitle = text.match(/\bRFT\s+[A-Z0-9]+(?:-[A-Z0-9]+)+\s*:\s*([^\n]{4,200})/i);
  if (numberedTitle?.[1]) return clipTitle(cleanTitle(numberedTitle[1]));

  const invitation = cover.match(
    /(?:Invitation to (?:Tender|Quote)|Subcontract(?:or)? Invitation|Request for (?:Tender|Quotation|Proposal))\s*[:\-]\s*([^\n]{8,220})/i,
  );
  if (invitation?.[1]) {
    const title = clipTitle(cleanTitle(invitation[1]));
    if (title.length > 8) return title;
  }

  const labelled = cover.match(
    /Request for Tender\s*:\s*([^\n]+(?:\n(?!Deadline|Address for Delivery|Closing|RFT Number)[^\n]+){0,2})/i,
  );
  if (labelled?.[1]) {
    const title = cleanTitle(labelled[1].replace(/\n/g, " "));
    if (title.length > 8) return title;
  }

  const rftLine = lines.findIndex((line) => /^(?:RFT|RFQ|EOI|ITT)\b/i.test(line));
  if (rftLine >= 0) {
    const collected: string[] = [];
    for (const line of lines.slice(rftLine + 1)) {
      if (/^(deadline|address for delivery|closing|rft number|tender closing)\b/i.test(line)) break;
      if (/invites|tenders close|principal:/i.test(line)) break;
      collected.push(line);
      if (collected.join(" ").length > 110) break;
    }
    if (collected.length) return cleanTitle(collected.join(" "));
  }

  const refIndex = lines.findIndex(
    (line) => /^(?:RFT|RFQ|EOI|ITT)\b/i.test(line) || /request for tender/i.test(line),
  );
  if (refIndex >= 0) {
    const collected: string[] = [];
    const startLine = lines[refIndex];
    const afterLabel = startLine.match(/request for tender\s*:\s*(.+)/i);
    if (afterLabel?.[1]) collected.push(afterLabel[1]);
    for (const line of lines.slice(refIndex + 1)) {
      if (/^(deadline|address for delivery|closing|rft number)\b/i.test(line)) break;
      if (/invites|tender closing|tenders close|principal:|lodgement:/i.test(line)) break;
      if (
        (/^(request for tender|western australia)$/i.test(line) ||
          (/^(?:RFT|RFQ|EOI|ITT)\b/i.test(line) && line.length < 24)) &&
        collected.length === 0
      ) {
        continue;
      }
      collected.push(line);
      if (collected.join(" ").length > 110) break;
    }
    if (collected.length) return cleanTitle(collected.join(" "));
  }

  const named = text.match(
    /((?:Road|Street|Civil|Electrical|Building|Drainage|Pavement)[^\n]{8,90}(?:Upgrade|Works|Construction|Rehabilitation|Widening|Services)[^\n]{0,40})/i,
  );
  if (named) return cleanTitle(named[1]);
  const firstLong = lines.find(
    (line) =>
      line.length > 28 &&
      line.length < 140 &&
      !/request for tender|page \d|deadline:|fictional qa test|not a live tender/i.test(line),
  );
  return firstLong ? cleanTitle(firstLong) : "Untitled Request for Tender";
}

function cleanTitle(value: string): string {
  const cleaned = value
    .replace(/\s+/g, " ")
    .replace(/[·|]+/g, " ")
    .replace(/\s*(?:Deadline|Address for Delivery|Closing)\s*:.*$/i, "")
    .replace(/^(?:Request for Tender|Invitation to Tender|Invitation to Quote|Subcontract(?:or)? Invitation|Conditions of Tendering|Returnable Schedules)\s*[:\-]?\s*/i, "")
    .replace(/\b(?:fictitious|fictional sample|for testing only|for testing|sample only|not a live tender|not real|any resemblance)[^.]*\.?/gi, "")
    .replace(/\bAll Organisations, Sites, Licence References, Contacts and Dates\b[^.]*\.?/gi, "")
    .split(/(?<=\.)\s+/)[0]
    .replace(/^(?:FICTIONAL SAMPLE[^.]*\.?\s*)/i, "")
    .trim();
  return clipTitle(titleCase(cleaned));
}

function titleCase(value: string): string {
  return value.replace(/\b([A-Za-z][A-Za-z'’-]*)\b/g, (word) => {
    if (/^(of|and|the|for|to|in|on|a|an)$/i.test(word)) return word.toLowerCase();
    if (/^[A-Z0-9-]{2,}$/.test(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  }).replace(/^[a-z]/, (letter) => letter.toUpperCase());
}

export function clipTitle(value: string): string {
  if (value.length <= 140) return value;
  const slice = value.slice(0, 139);
  const space = slice.lastIndexOf(" ");
  return `${(space > 12 ? slice.slice(0, space) : slice).trim()}…`;
}

export function finaliseTitle(value: string): string {
  return cleanTitle(value);
}

function extractPrincipal(pages: PageText[], text: string): string {
  const cover = pages[0]?.text ?? "";
  const headers = pages
    .slice(0, 8)
    .map((page) => page.text.split("\n").slice(0, 6).join("\n"))
    .join("\n");
  const subcontract = /invitation to quote|subcontract|sub-tender/i.test(`${cover}\n${text.slice(0, 2500)}`);
  const issuerSignals = [
    text.match(/(?:^|\n)\s*(?:Head Contractor|Inviting Contractor|Issued by|Invitation sender)\s*[:\-]\s*([^\n]{3,90})/i)?.[1],
    text.match(/\bContractor\s+(?:means|is)\s+([A-Z][^\n.]{3,90})/i)?.[1],
    text.match(/\b(?:lodged with|returned to|submit(?:ted)? to)\s+(?:the\s+)?([A-Z][A-Za-z0-9&.'’ -]{3,80}(?:Pty Ltd|Limited|Ltd))/i)?.[1],
    cover.split("\n").map((line) => line.trim()).find((line) => acceptablePrincipal(line)),
  ];
  if (subcontract) {
    for (const signal of issuerSignals) {
      if (!signal) continue;
      const value = tidyPrincipal(clipPrincipal(signal));
      if (acceptablePrincipal(value)) return value;
    }
  }
  const defined = text.match(/\b(?:the\s+)?(?:Principal|Buyer|Client)\s+(?:means|is)\s+([A-Z][^\n.]{3,90})/i);
  if (defined?.[1]) {
    const value = tidyPrincipal(clipPrincipal(defined[1]));
    if (acceptablePrincipal(value)) return value;
  }
  const invited = `${cover}\n${headers}`.match(/\b([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,5}\s+(?:Pty Ltd|Limited|Ltd|Corporation|Authority|Council))\s+(?:invites|invitation)/);
  if (invited?.[1] && acceptablePrincipal(invited[1])) return tidyPrincipal(invited[1]);
  const coverLegal = coverLegalEntity(`${cover}\n${headers}`);
  if (coverLegal) return coverLegal;

  const headContractor = text.match(
    /(?:^|\n)\s*(?:Head Contractor|Inviting Contractor|Contractor)\s*[:\-]\s*([^\n]{3,90})/i,
  );
  if (headContractor?.[1] && /subcontract|invitation to quote|head contractor/i.test(`${cover}\n${text.slice(0, 1200)}`)) {
    const value = tidyPrincipal(headContractor[1]);
    if (acceptablePrincipal(value)) return value;
  }

  const titled = `${cover}\n${headers}`.match(
    /\b([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,4}\s+(?:Pty Ltd|Limited|Ltd|Corporation|Authority|Shire|Council|Commission))\b/,
  );
  if (titled?.[1] && !PLACEHOLDER_PRINCIPAL.test(titled[1]) && !genericPrincipal(titled[1])) return tidyPrincipal(clipPrincipal(titled[1]));

  const namedCouncil = `${cover}\n${headers}`.match(/\b([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,3}\s+(?:Regional Council|Shire Council|City Council))\b/);
  if (namedCouncil?.[1]) return tidyPrincipal(namedCouncil[1]);

  const councils = [...text.matchAll(/\b((?:City|Shire|Town|Regional Council) of [A-Za-z]+)/gi)].map((match) =>
    tidyPrincipal(match[1]),
  );
  const realCouncils = councils.filter((name) => !PLACEHOLDER_PRINCIPAL.test(name));
  const coverCouncil = realCouncils.find((name) => new RegExp(name, "i").test(cover));
  if (coverCouncil) return coverCouncil;

  const labelled = text.match(/(?:^|\n)Principal\s*[:\-]\s*([^\n]{3,80})/i);
  if (labelled?.[1]) {
    const value = tidyPrincipal(labelled[1]);
    if (acceptablePrincipal(value) && !/principal/i.test(value)) return expandPrincipal(clipPrincipal(value), text);
  }

  if (realCouncils.length) {
    const counts = new Map<string, number>();
    for (const name of realCouncils) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  const agency = text.match(
    /\b((?:[A-Z][A-Za-z]+\s+){0,3}(?:Main Roads|Department of|Water Corporation|Western Power|Horizon Power)(?:\s+[A-Z][A-Za-z]+){0,3})/,
  );
  if (agency?.[1]) return tidyPrincipal(agency[1]);

  const namedShire = text.match(/\b(?:for|by)\s+([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,3}\s+Shire)\b/);
  if (namedShire?.[1] && !PLACEHOLDER_PRINCIPAL.test(namedShire[1])) return tidyPrincipal(namedShire[1]);
  const bareShire = text.match(/\b([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,2}\s+Shire)\b/);
  if (bareShire?.[1] && !/^(?:the\s+)?shire$/i.test(bareShire[1]) && !PLACEHOLDER_PRINCIPAL.test(bareShire[1])) {
    return tidyPrincipal(bareShire[1]);
  }
  return "Principal not clearly named";
}

function coverLegalEntity(cover: string): string | null {
  const labelled = cover.match(
    /(?:^|\n)\s*(?:Principal|Client|Issued by|Inviting party|Head Contractor)\s*[:\-]\s*([^\n]{3,90})/i,
  );
  if (labelled?.[1]) {
    const value = tidyPrincipal(labelled[1]);
    if (acceptablePrincipal(value)) return clipPrincipal(value);
  }
  const legal = cover.match(
    /\b([A-Z][A-Za-z]+(?:\s+[A-Z][A-Za-z]+){0,5}\s+(?:Corporation|Limited|Ltd|Pty Ltd|Authority|Commission))\b/,
  );
  if (legal?.[1] && !PLACEHOLDER_PRINCIPAL.test(legal[1]) && !genericPrincipal(legal[1])) return tidyPrincipal(clipPrincipal(legal[1]));
  return null;
}

function expandPrincipal(value: string, text: string): string {
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const longer = text.match(new RegExp(`\\b([A-Z][A-Za-z]+(?:\\s+[A-Z][A-Za-z]+){0,3}\\s+${escaped})\\b`));
  return longer?.[1] ? tidyPrincipal(longer[1]) : value;
}

function clipPrincipal(value: string): string {
  return (
    value
      .split(/\s+[·|]\s+|\s+Contract Form\b|\s+(?:RFT|RFQ|EOI|ITT|ATM)\b|\s+Reference\b/i)[0]
      ?.replace(/\b(?:RFT|RFQ|EOI|ITT|ATM)[-/\s]*[A-Z0-9][A-Z0-9./-]*/gi, "")
      .replace(/\s+/g, " ")
      .trim() || value
  );
}

function genericPrincipal(value: string): boolean {
  return /^(?:request for tender|invitation to tender|conditions of tendering|tender|the works|project|principal not clearly named)$/i.test(value.trim());
}

export function acceptablePrincipal(value: string): boolean {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned || PLACEHOLDER_PRINCIPAL.test(cleaned) || genericPrincipal(cleaned)) return false;
  if (/\b(?:not obliged|reserves the right|not required to|may reject|lowest priced or any)\b/i.test(cleaned)) return false;
  return /\b(?:Pty Ltd|Limited|Ltd|Council|Authority|Corporation|Department|Water|Commission|Shire|University|Board|Agency)\b/i.test(cleaned)
    || /^(?:City|Shire|Town) of [A-Z]/i.test(cleaned);
}

function jurisdictionTimezoneFallback(text: string, detectedLabel: string): string {
  const cue = detectStateCue(text);
  return cue ? `${cue.zone} (detected)` : detectedLabel;
}

function tidyPrincipal(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(/[.,;:]+$/g, "")
    .replace(/\b([A-Za-z]+)\b/g, (word) =>
      /^(of|and|the)$/i.test(word) ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .replace(/^(?:the|subcontract tenderers?|head contractor|inviting contractor)\s+/i, "")
    .replace(/^(?:the|subcontract tenderers?|head contractor)\s+/i, "")
    .trim();
}

function extractReference(text: string): string | null {
  const labelled = text.match(/\bRFT\s*Number\s*:\s*((?:RFT)?\s*\d{1,4}(?:[\/.-]\d{1,4}){0,3})/i);
  if (labelled?.[1]) {
    const raw = labelled[1].replace(/\s+/g, "");
    return /^rft/i.test(raw) ? raw : `RFT ${raw}`;
  }
  const coded = text.match(/\b((?:RFT|RFQ|EOI|ITT)\s+[A-Z0-9]+(?:-[A-Z0-9]+)+)(?![A-Za-z0-9-])/i);
  if (coded?.[1]) return coded[1].replace(/\s+/g, " ").replace(/^(RFT|RFQ|EOI|ITT)\s*/i, "$1 ").replace(/([0-9])([A-Z][a-z].*)$/, "$1");
  const dotted = text.match(/\b((?:RFT|RFQ|EOI|ITT|ATM)\s*\d{1,4}(?:[\/.-]\d{1,4}){1,3})(?![A-Za-z0-9])/i);
  if (dotted?.[1]) return dotted[1].replace(/\s+/g, " ").replace(/^(RFT|RFQ|EOI|ITT|ATM)\s*/i, "$1 ").replace(/([0-9])([A-Z][a-z].*)$/, "$1");
  const plain = text.match(/\b((?:RFT|RFQ|EOI|ITT)\s?\d{2,6})(?![A-Za-z0-9])/i);
  return plain?.[1]?.replace(/\s+/g, " ") ?? null;
}

const CLOSING_PATTERNS = [
  /Deadline\s*:\s*[^\n]{0,90}/i,
  /Deadline for this request is[^.\n]{0,90}/i,
  /tenders?\s+close[sd]?\s+at[^.\n]{0,90}/i,
  /tender closing(?: date(?: and time)?)?[:\s][^.\n]{0,90}/i,
  /closing date(?: and time)?[:\s][^.\n]{0,90}/i,
  /(?:revised|extended|amended|new)\s+(?:tender\s+)?clos(?:e|ing)(?:\s+date)?[^.\n]{0,110}/i,
  /closing date (?:is|has been) (?:extended|revised|amended|changed)[^.\n]{0,110}/i,
  /tenders? now close[^.\n]{0,90}/i,
  /submissions? close[^.\n]{0,90}/i,
  /closing time[^.\n]{0,100}/i,
  /(?:closing|close) (?:date and time|time) (?:is|has been) (?:extended|revised|amended|changed)[^.\n]{0,110}/i,
  /extended to\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)[^.\n]{0,80}/i,
];

const BRIEFING_PATTERNS = [
  /does not intend to conduct a tender briefing[^.\n]{0,80}/i,
  /non-mandatory Tender Briefing[^.\n]{0,140}/i,
  /mandatory tender briefing[^.\n]{0,140}/i,
  /Tender Briefing\s*\/\s*Site Inspection[^.\n]{0,160}/i,
  /mandatory site (?:visit|inspection|meeting)[^.\n]{0,140}/i,
  /site inspection[^.\n]{0,120}/i,
  /site visit[^.\n]{0,120}/i,
  /tender briefing[^.\n]{0,140}/i,
];

function extractDates(pages: PageText[], timezone: string): DateItem[] {
  const items: DateItem[] = [];
  const missingAddendum = hasMissingAddendum(pages);
  const warning = missingAddendum ? "VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT" : null;
  const closingChoice = controllingDateCitation(pages, CLOSING_PATTERNS);
  const closing = closingChoice?.citation ?? null;
  items.push({
    id: "closing",
    label: "Tender closing",
    value: closingChoice?.display && parseAuDate(closingChoice.display)
      ? tidyDateValue(closingChoice.display)
      : "Closing date not clearly extracted — check the RFT cover and lodgement clause.",
    timezone: dateTimezone(closing?.excerpt, timezone),
    mandatory: true,
    citation: closing,
    calendarNote: closingChoice?.display ? calendarNoteFor(closingChoice.display) : null,
    supersededValue: closingChoice?.supersededValues?.length
      ? closingChoice.supersededValues.join("; ")
      : closingChoice?.superseded?.excerpt
        ? tidyDateValue(closingChoice.superseded.excerpt)
        : null,
    supersededValues: closingChoice?.supersededValues ?? null,
    supersededCitation: closingChoice?.superseded ?? null,
    supersededBy: closingChoice?.supersededBy ?? null,
    verificationWarning: closingChoice?.conflict
      ? "Conflicting dates: two sources give different dates for this same event. Check the cited pages before relying on either date."
      : warning,
  });

  const briefingChoice = controllingDateCitation(pages, BRIEFING_PATTERNS);
  const briefing = briefingChoice?.citation ?? null;
  if (briefing) {
    const noBriefing = /does not intend|no tender briefing|not conducting/i.test(briefing.excerpt);
    const context = briefingContext(pages, briefing);
    const mandatory =
      !noBriefing &&
      /mandatory/i.test(context) &&
      !/non-mandatory/i.test(context) &&
      !isOptionalRequirement(context);
    items.push({
      id: "briefing",
      label: noBriefing
        ? "Briefing / site visit"
        : mandatory
          ? "Mandatory briefing / site visit"
          : "Briefing / site visit",
      value: applyCalendarCorrection(tidyDateValue(briefingChoice?.display ?? bindDateToLabel(briefing.excerpt, /briefing|site (?:visit|inspection|meeting)/i))),
      timezone: dateTimezone(briefing.excerpt, timezone),
      mandatory,
      citation: briefing,
      calendarNote: briefingChoice?.display ? calendarNoteFor(briefingChoice.display) : null,
      supersededValue: briefingChoice?.supersededValues?.length
        ? briefingChoice.supersededValues.join("; ")
        : briefingChoice?.superseded?.excerpt
          ? applyCalendarCorrection(tidyDateValue(briefingChoice.superseded.excerpt))
          : null,
      supersededCitation: briefingChoice?.superseded ?? null,
      supersededBy: briefingChoice?.supersededBy ?? null,
      verificationWarning: briefingChoice?.conflict
        ? "Conflicting dates: two sources give different dates for this same event. Check the cited pages before relying on either date."
        : warning,
    });
  }

  const questionPatterns = [
    /no requests for information or clarification[^.\n]{0,120}/i,
    /later than\s+\d+\s+days prior to the Deadline[^.\n]{0,40}/i,
    /deadline for questions[^.\n]{0,100}/i,
    /questions deadline[^.\n]{0,100}/i,
    /revised (?:question|clarification) deadline[^.\n]{0,100}/i,
    /questions and requests for clarification[^.\n]{0,100}/i,
    /(?:RFI|clarification)s? (?:must be|close|deadline)[^.\n]{0,100}/i,
    /last date for questions[^.\n]{0,80}/i,
    /written queries close[^.\n]{0,100}/i,
    /queries close[^.\n]{0,90}/i,
    /questions close[^.\n]{0,90}/i,
    /(?:question|clarification|quer(?:y|ies)) deadline[^.\n]{0,100}/i,
    /(?:questions|queries|clarifications) (?:deadline )?(?:is|are) (?:extended|revised|amended)[^.\n]{0,100}/i,
    /(?:questions|queries|clarifications|RFIs?) (?:must be|are to be|close|due)[^.\n]{0,100}/i,
    /last (?:day|date) for (?:questions|queries|clarifications)[^.\n]{0,80}/i,
  ];
  const questionsChoice = controllingDateCitation(pages, questionPatterns);
  const questions = questionsChoice?.citation ?? findCitation(pages, questionPatterns);
  if (questions) {
    items.push({
      id: "questions",
      label: "Q&A / clarification deadline",
      value: applyCalendarCorrection(tidyDateValue(questionsChoice?.display ?? bindDateToLabel(questions.excerpt, /question|quer(?:y|ies)|clarification|RFI/i))),
      timezone: dateTimezone(questions.excerpt, timezone),
      mandatory: false,
      citation: questions,
      calendarNote: questionsChoice?.display ? calendarNoteFor(questionsChoice.display) : null,
      supersededValue: questionsChoice?.supersededValues?.length
        ? questionsChoice.supersededValues.join("; ")
        : questionsChoice?.superseded?.excerpt && parseAuDate(questionsChoice.superseded.excerpt)
          ? applyCalendarCorrection(tidyDateValue(questionsChoice.superseded.excerpt))
          : null,
      supersededCitation: questionsChoice?.superseded ?? null,
      supersededBy: questionsChoice?.supersededBy ?? null,
      verificationWarning: questionsChoice?.conflict
        ? "Conflicting dates: two sources give different dates for this same event. Check the cited pages before relying on either date."
        : warning,
    });
  }

  const term = findCitation(pages, [
    /contract term[:\s][^.\n]{0,140}/i,
    /period of (?:the )?contract is[^.\n]{0,120}/i,
    /(?:initial )?term of\s+\d+\s+(?:months?|years?|weeks?)[^.\n]{0,40}/i,
    /contract period[:\s][^.\n]{0,80}/i,
  ]);
  if (term) {
    const duration = term.excerpt.match(/\b\d+\s*(?:months?|years?|weeks?|days?)\b/i)?.[0];
    items.push({
      id: "term",
      label: "Contract term",
      value: duration ? tidyDateValue(term.excerpt) : applyCalendarCorrection(tidyDateValue(term.excerpt)),
      timezone: null,
      mandatory: false,
      citation: term,
      calendarNote: calendarNoteFor(term.excerpt),
    });
  }

  return items;
}

function controllingDateCitation(
  pages: PageText[],
  patterns: RegExp[],
): {
  citation: Citation;
  superseded: Citation | null;
  supersededBy: string | null;
  supersededValues: string[] | null;
  conflict: boolean;
  display: string;
} | null {
  const ranked = [...pages].sort((a, b) => pageRank(b) - pageRank(a));
  const hits = patterns.flatMap((pattern) => findAllCitations(ranked, pattern, { skipToc: false }));
  const dated = hits
    .map((hit) => ({ hit, citation: citationFromHit(hit) }))
    .map((item) => ({ ...item, resolved: resolveEventDate(item.citation.excerpt, item.hit.pageText, item.hit.index) }))
    .filter((item) => item.resolved);
  if (!dated.length) {
    const fallback = findBestDateCitation(pages, patterns);
    return fallback ? { citation: fallback, superseded: null, supersededBy: null, supersededValues: null, conflict: false, display: formatEventDate(fallback.excerpt) ?? fallback.excerpt } : null;
  }
  dated.sort((a, b) => {
    const rankDelta =
      addendumNumber(b.citation.fileName, b.hit.pageText) - addendumNumber(a.citation.fileName, a.hit.pageText);
    if (rankDelta) return rankDelta;
    return closingSpecificity(b.citation.excerpt) - closingSpecificity(a.citation.excerpt);
  });
  const winner = dated.find((item) => !item.resolved?.unchanged) ?? dated[0];
  const winnerRank = addendumNumber(winner.citation.fileName, winner.hit.pageText);
  const winnerKey = winner.resolved?.key ?? "";
  const olderItems = dated.filter((item) => {
    const rank = addendumNumber(item.citation.fileName, item.hit.pageText);
    if (rank >= winnerRank || !item.resolved) return false;
    if (winner.resolved?.unchanged) return false;
    return item.resolved.key !== winnerKey;
  });
  const amendmentFrom = winner.resolved?.supersededDisplay ?? null;
  const supersededValues = [
    ...new Set(
      [amendmentFrom, ...olderItems.map((item) => item.resolved?.display ?? "")]
        .filter((value): value is string => Boolean(value && parseAuDate(value) && value !== winner.resolved?.display)),
    ),
  ];
  const baseDates = new Set(
    dated
      .filter((item) => addendumNumber(item.citation.fileName, item.hit.pageText) === 0)
      .map((item) => parseAuDate(item.resolved?.display ?? "")?.getTime())
      .filter((value): value is number => value != null),
  );
  const citation = winner.citation;
  return {
    citation,
    superseded: olderItems[0]?.citation ?? (amendmentFrom ? winner.citation : null),
    supersededBy: (olderItems.length || amendmentFrom) && winnerRank > 0 ? `Addendum ${winnerRank}` : null,
    supersededValues: supersededValues.length ? supersededValues : null,
    conflict: winnerRank === 0 && baseDates.size > 1,
    display: winner.resolved?.display ?? winner.citation.excerpt,
  };
}

type ResolvedDate = {
  display: string;
  key: string;
  unchanged: boolean;
  supersededDisplay: string | null;
};

function resolveEventDate(excerpt: string, pageText: string, index: number): ResolvedDate | null {
  const sentence = sentenceAt(pageText, index);
  const line = lineAt(pageText, index);
  const withdrawn = /\b(?:withdrawn|no longer applies|cancelled|canceled)\b/i.test(`${sentence} ${line}`);
  const fromHit = pageText.slice(index, index + 360);
  if (withdrawn) {
    const replacement = fromHit
      .split(/(?<=\.)\s+/)
      .find((part) => parseAuDate(part) && !/\b(?:withdrawn|no longer applies|cancelled|canceled)\b/i.test(part));
    if (!replacement) return null;
    const display = formatEventDate(replacement);
    if (!display) return null;
    return {
      display,
      key: `${parseAuDate(display)?.getTime() ?? ""}|${clockKey(display)}`,
      unchanged: false,
      supersededDisplay: null,
    };
  }
  const sentenceFromHit = sentence.slice(Math.max(0, sentence.toLowerCase().indexOf(fromHit.slice(0, 24).toLowerCase())));
  const local = parseAuDate(sentenceFromHit) ? sentenceFromHit : parseAuDate(line) && /briefing|site |questions|close/i.test(line) ? line : fromHit;
  const window = eventSlice(local.replace(/\s+/g, " ") || excerpt);
  const unchanged = /\b(?:unchanged|remains(?: the same)?|no change|not changed|stays the same)\b/i.test(window);
  const amendment = window.match(/\bfrom\s+(.{6,70}?)\s+to\s+(.{6,80})/i);
  const currentSource = amendment?.[2] && parseAuDate(amendment[2]) ? amendment[2] : window;
  const display = formatEventDate(currentSource) ?? formatEventDate(window);
  if (!display) return null;
  const supersededDisplay = amendment?.[1] ? formatEventDate(amendment[1]) ?? amendment[1].trim() : null;
  return {
    display,
    key: `${parseAuDate(display)?.getTime() ?? ""}|${clockKey(display)}`,
    unchanged,
    supersededDisplay: unchanged ? null : supersededDisplay,
  };
}

function eventSlice(value: string): string {
  const labels = [
    { type: "closing", pattern: /tenders?\s+close|closing time|closing date|tender closing/i },
    { type: "questions", pattern: /questions?|queries|clarifications?|RFI/i },
    { type: "briefing", pattern: /briefing|site inspection|site visit/i },
  ];
  const hits = labels
    .map((label) => ({ type: label.type, index: value.search(label.pattern) }))
    .filter((item) => item.index >= 0)
    .sort((a, b) => a.index - b.index);
  const start = hits[0]?.index ?? 0;
  const startType = hits[0]?.type;
  const tail = value.slice(start);
  const next = labels
    .filter((label) => label.type !== startType)
    .map((label) => tail.slice(12).search(label.pattern))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  return (next != null ? tail.slice(0, next + 12) : tail).trim();
}

function closingSpecificity(excerpt: string): number {
  if (/tenders?\s+close|closing date|closing time|submissions?\s+close/i.test(excerpt)) return 2;
  if (/deadline/i.test(excerpt)) return 1;
  return 0;
}

function briefingContext(pages: PageText[], citation: Citation): string {
  const page = pages.find((item) => item.page === citation.page && (!citation.fileName || item.fileName === citation.fileName));
  if (!page) return citation.excerpt;
  const needle = citation.excerpt.slice(0, 24).toLowerCase();
  const index = Math.max(0, page.text.toLowerCase().indexOf(needle));
  const lineStart = page.text.lastIndexOf("\n", index) + 1;
  const lineEnd = page.text.indexOf("\n", index);
  return `${page.text.slice(lineStart, lineEnd >= 0 ? lineEnd : page.text.length)} ${citation.excerpt}`;
}

function formatEventDate(value: string): string | null {
  const parsed = parseAuDate(value);
  if (!parsed) return null;
  const dateText = value.match(
    /\b(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+)?\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i,
  )?.[0];
  const time = value.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i)?.[0];
  const zone = value.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[0];
  return [time, zone, dateText].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

function citationFromHit(hit: Citation & { index: number; pageText: string }): Citation {
  const window = dateWindow(hit.pageText, hit.index);
  const sentence = sentenceAt(hit.pageText, hit.index);
  const line = lineAt(hit.pageText, hit.index);
  const excerpt = parseAuDate(sentence) ? sentence : parseAuDate(line) ? line : parseAuDate(window) ? window : window || sentence || hit.excerpt;
  const clause = clauseFromMatch(hit.pageText, excerpt) ?? (hit.clause && excerpt.toLowerCase().includes(hit.clause.toLowerCase()) ? hit.clause : excerpt.match(/(?:Clause|AD)\s*\d+(?:\.\d+)?/i)?.[0] ?? null);
  return {
    page: hit.page,
    clause,
    excerpt,
    fileName: hit.fileName ?? null,
  };
}

function dateWindow(text: string, index: number): string {
  const slice = text.slice(index, Math.min(text.length, index + 280)).replace(/\s+/g, " ").trim();
  return slice;
}

function lineAt(text: string, index: number): string {
  const start = text.lastIndexOf("\n", index) + 1;
  const end = text.indexOf("\n", index);
  return text.slice(start, end >= 0 ? end : text.length).replace(/\s+/g, " ").trim();
}

function sentenceAt(text: string, index: number): string {
  const before = text.slice(0, index);
  const startBreak = Math.max(before.lastIndexOf(". "), before.lastIndexOf(".\n"), before.lastIndexOf("\n\n"));
  const start = startBreak >= 0 ? startBreak + 1 : 0;
  const rest = text.slice(index);
  const endRel = rest.search(/\.(?!\d)(?:\s|$)|[!?](?:\s|$)/);
  const slice = text.slice(start, endRel >= 0 ? index + endRel + 1 : Math.min(text.length, index + 220));
  return slice.replace(/\s+/g, " ").trim();
}

function findBestDateCitation(pages: PageText[], patterns: RegExp[]): Citation | null {
  const hits = patterns.flatMap((pattern) => findAllCitations(pages, pattern));
  const dated = hits.find((hit) => parseAuDate(hit.excerpt) || parseAuDate(sentenceAt(hit.pageText, hit.index)));
  const chosen = dated ?? hits[0] ?? null;
  if (!chosen) return findCitation(pages, patterns);
  return citationFromHit(chosen);
}

function tidyDateValue(excerpt: string): string {
  return applyCalendarCorrection(excerpt.replace(/\s+/g, " ").trim());
}

function bindDateToLabel(excerpt: string, label: RegExp): string {
  const text = excerpt.replace(/\s+/g, " ").trim();
  const flags = label.flags.includes("g") ? label.flags : `${label.flags}g`;
  const matches = [...text.matchAll(new RegExp(label.source, flags))];
  if (!matches.length) return text;
  const dated = matches
    .map((match) => {
      const tail = text.slice(match.index ?? 0);
      const date = tail.search(/\b\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/i);
      return { tail, date };
    })
    .filter((item) => item.date >= 0)
    .sort((a, b) => a.date - b.date)[0];
  const tail = dated?.tail ?? text.slice(matches[matches.length - 1].index ?? 0);
  const dates = [...tail.matchAll(/\b\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+20\d{2}\b/gi)];
  if (!dates.length) return text;
  return tail.trim() || text;
}

function clockKey(value: string): string {
  return value.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i)?.[0]?.toLowerCase().replace(/\s+/g, "") ?? "";
}

function dateTimezone(excerpt: string | undefined, fallback: string): string {
  const stated = excerpt?.match(/\b(AWST|ACST|ACDT|AEST|AEDT)\b/i)?.[1];
  return stated ? `${stated.toUpperCase()} (detected)` : fallback;
}

export function calendarNoteFor(value: string): string | null {
  const parsed = parseAuDate(value);
  if (!parsed) return null;
  const stated = value.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i)?.[1];
  if (!stated) return null;
  const actual = WEEKDAYS[parsed.getDay()];
  const day = parsed.getDate();
  const month = parsed.toLocaleString("en-AU", { month: "short" });
  const year = parsed.getFullYear();
  if (stated.toLowerCase() === actual.toLowerCase()) {
    return `Calendar check: ${day} ${month} ${year} is a ${actual}`;
  }
  return `Calendar check: ${day} ${month} ${year} is a ${actual}`;
}

export function applyCalendarCorrection(value: string): string {
  const parsed = parseAuDate(value);
  const stated = value.match(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/i);
  if (!parsed || !stated) return value;
  const actual = WEEKDAYS[parsed.getDay()];
  if (stated[1].toLowerCase() === actual.toLowerCase()) return value;
  return value.replace(stated[0], actual);
}

export function parseAuDate(value: string): Date | null {
  const iso = value.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  const named = value.match(
    /\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b/i,
  );
  if (named) {
    return new Date(Number(named[3]), MONTHS[named[2].toLowerCase()], Number(named[1]));
  }
  const slash = value.match(/\b(\d{1,2})[\/.](\d{1,2})[\/.](20\d{2})\b/);
  if (slash) return new Date(Number(slash[3]), Number(slash[2]) - 1, Number(slash[1]));
  return null;
}

function extractRequirements(pages: PageText[], text: string): ExtractedRequirements {
  const operative = operativePages(pages);
  const ranked = controllingPages(operative);
  const plCitation = findCitation(ranked, [
    /public liability[^.\n]{0,80}/i,
    /\$\s?20\s?(?:million|m)\b[^.\n]{0,40}public liability/i,
  ]);
  const wcCitation = findWorkersCompCitation(operative);
  const piCitation = findCitation(ranked, [/professional indemnity[^.\n]{0,90}/i]);
  const elecCitation = findCitation(operative, [
    /electrical contractor(?:'|’)?s? licence[^.\n]{0,80}/i,
    /electrical licence[^.\n]{0,60}/i,
  ]);
  const plumbCitation = findCitation(operative, [/plumb(?:ing|er)(?:'|’)?s? licence[^.\n]{0,60}/i]);
  const builderCitation = findCitation(operative, [
    /builder(?:'|’)?s? registration[^.\n]{0,60}/i,
    /registered builder[^.\n]{0,60}/i,
  ]);
  const licencesCitation = findCitation(operative, [
    /licen[cs]es required[^.\n]{0,80}/i,
    /evidence of licen[cs]es[^.\n]{0,80}/i,
    /business registration[^.\n]{0,60}/i,
  ]);
  const iso9001Citation = findCitation(ranked, [/ISO\s?9001[^.\n]{0,70}/i]);
  const iso45001Citation = findCitation(ranked, [/ISO\s?45001[^.\n]{0,70}/i]);
  const iso14001Citation = findCitation(ranked, [/ISO\s?14001[^.\n]{0,70}/i]);
  const motorCitation = findCitation(ranked, [
    /motor vehicle[^.\n]{0,80}/i,
    /mobile plant[^.\n]{0,80}/i,
  ]);
  const plantCitation = findCitation(ranked, [/plant and equipment[^.\n]{0,80}/i]);
  const contractWorksCitation = findCitation(ranked, [/contract works(?: insurance)?[^.\n]{0,100}/i]);
  const qualityCitation = findCitation(operative, [
    /quality assurance[^.\n]{0,80}/i,
    /quality system[^.\n]{0,80}/i,
  ]);
  const inductionCitation = findCitation(operative, [
    /(?:principal|shire|contractor|project|online|safety)\s+(?:site\s+)?induction[^.\n]{0,80}/i,
    /SCC\s*14\s+Induction/i,
    /project induction[^.\n]{0,60}/i,
  ]);
  const abnCitation =
    findCitation(operative, [
      /must (?:state|provide|include)[^.\n]{0,40}\bABN\b[^.\n]{0,40}/i,
      /current ABN[^.\n]{0,50}/i,
      /\bABN\b[^.\n]{0,40}(?:required|must|shall)/i,
    ]) ?? abnRequirementCitation(operative);
  const buyLocalCitation = findCitation(operative, [/Buy Local[^.\n]{0,90}/i]);
  const regionalCitation = findCitation(operative, [
    /Regional Price Preference(?: Policy)?[^.\n]{0,100}/i,
    /Local Purchasing Preference[^.\n]{0,80}/i,
  ]);
  const whiteCardCitation = findCitation(operative, [/white card|construction induction[^.\n]{0,60}/i]);

  return {
    publicLiabilityMillions: coverLimitFromSentences(ranked, /public liability/i),
    publicLiabilityCitation: plCitation,
    workersComp: Boolean(wcCitation),
    workersCompMillions: workersCompLimit(ranked),
    workersCompCitation: wcCitation,
    professionalIndemnityMillions: coverLimitFromSentences(ranked, /professional indemnity/i),
    piCitation,
    electricalLicence: Boolean(elecCitation),
    electricalCitation: elecCitation,
    plumbingLicence: Boolean(plumbCitation),
    plumbingCitation: plumbCitation,
    builderRegistration: Boolean(builderCitation),
    builderCitation,
    licencesRequired: Boolean(licencesCitation),
    licencesCitation,
    iso9001: Boolean(iso9001Citation),
    iso9001Required: isMandatoryRequirement(controllingSentence(ranked, /ISO\s?9001/i)),
    iso9001Citation,
    iso45001: Boolean(iso45001Citation),
    iso45001Required: isMandatoryRequirement(controllingSentence(ranked, /ISO\s?45001/i)),
    iso45001Citation,
    iso14001: Boolean(iso14001Citation),
    iso14001Required: isMandatoryRequirement(controllingSentence(ranked, /ISO\s?14001/i)),
    iso14001Citation,
    motorVehiclePlant: Boolean(motorCitation) && !isOptionalRequirement(controllingSentence(ranked, /motor vehicle|mobile plant/i)),
    motorVehiclePlantMillions: coverLimitFromSentences(ranked, /motor vehicle|mobile plant third party|mobile plant/i),
    motorVehiclePlantCitation: motorCitation,
    plantEquipment: Boolean(plantCitation) && !isOptionalRequirement(controllingSentence(ranked, /plant and equipment/i)),
    plantEquipmentCitation: plantCitation,
    contractWorks: Boolean(contractWorksCitation),
    contractWorksByHeadContractor: /maintained by the (?:Head Contractor|Principal)|not required to arrange|tenderers? are not required|principal (?:will|shall) (?:arrange|maintain|effect)/i.test(
      `${contractWorksCitation?.excerpt ?? ""} ${controllingSentence(ranked, /contract works/i) ?? ""}`,
    ),
    contractWorksCitation,
    qualitySystem: Boolean(qualityCitation),
    qualityCitation,
    siteInduction: Boolean(inductionCitation),
    inductionCitation,
    abn: Boolean(abnCitation) || pageContains(operative, /\bABN\b/),
    abnCitation,
    buyLocal: Boolean(buyLocalCitation),
    buyLocalCitation,
    regionalPreference: Boolean(regionalCitation),
    regionalCitation,
    whiteCard: Boolean(whiteCardCitation),
    whiteCardCitation,
    waMention: /Western Australia|\bWA\b|AWST/i.test(text),
    workersCompLegacyAct: /Workers['’]?\s+Compensation and Injury Management Act 1981/i.test(text),
    piRequiredForLodgement:
      requirementStage(piCitation?.excerpt ?? "", citationPageText(operative, piCitation), "pre_award") === "hard_blocker" ||
      piRequiredAtLodgement(controllingSentence(ranked, /professional indemnity/i), citationPageText(operative, piCitation)),
    publicLiabilityStage: requirementStage(plCitation?.excerpt ?? "", citationPageText(operative, plCitation), "pre_award"),
    workersCompStage: requirementStage(wcCitation?.excerpt ?? "", citationPageText(operative, wcCitation), "pre_award"),
    professionalIndemnityStage: requirementStage(piCitation?.excerpt ?? "", citationPageText(operative, piCitation), "pre_award"),
    licenceStage: requirementStage(
      `${elecCitation?.excerpt ?? ""} ${plumbCitation?.excerpt ?? ""} ${builderCitation?.excerpt ?? ""} ${licencesCitation?.excerpt ?? ""}`,
      citationPageText(operative, elecCitation ?? plumbCitation ?? builderCitation ?? licencesCitation),
      "pre_award",
    ),
    addendumAcknowledgement: Boolean(acknowledgementCitation(operative)),
    addendumAcknowledgementCitation: acknowledgementCitation(operative),
  };
}

function citationPageText(pages: PageText[], citation: Citation | null): string {
  if (!citation) return "";
  const page = pages.find(
    (item) => item.page === citation.page && (!citation.fileName || item.fileName === citation.fileName),
  );
  return page?.text ?? citation.excerpt;
}

function acknowledgementCitation(pages: PageText[]): Citation | null {
  return findCitation(pages, [
    /signed acknowledgements? of (?:every |each )?addend(?:um|a)[^.\n]{0,80}/i,
    /acknowledg(?:e)?ment of (?:every |each |Addendum\s+\d+)?addend(?:um|a)?[^.\n]{0,80}/i,
    /return signed acknowledg(?:e)?ment of Addendum\s+\d+[^.\n]{0,40}/i,
  ]);
}

const SUBMISSION_STAGE =
  /at submission|with tender submission|at lodgement|at tender lodgement|required to submit|mandatory with tender|at tender submission|required at submission|mandatory at submission|mandatory at lodgement|required with tender submission|must hold at tender close|non-conforming if omitted at close|must be lodged with the tender/i;

const PRE_AWARD_STAGE =
  /before award|prior to award|within 14 days of acceptance|prior to commencement|prior to mobilisation|prior to mobilization|upon award|on contract execution|before contract award|prior to contract execution|certificate of currency before award|not at tender submission|not at submission/i;

export function requirementStage(
  clauseText: string,
  localContext: string,
  fallback: "pre_award" | "hard_blocker",
): "pre_award" | "hard_blocker" {
  const clause = clauseText.trim();
  const local = `${clause} ${localContext}`.trim();
  if (clause && SUBMISSION_STAGE.test(clause) && !PRE_AWARD_STAGE.test(clause)) return "hard_blocker";
  if (clause && PRE_AWARD_STAGE.test(clause) && !SUBMISSION_STAGE.test(clause)) return "pre_award";
  if (SUBMISSION_STAGE.test(local) && !PRE_AWARD_STAGE.test(local)) return "hard_blocker";
  if (PRE_AWARD_STAGE.test(local) && !SUBMISSION_STAGE.test(local)) return "pre_award";
  if (clause && SUBMISSION_STAGE.test(clause)) return "hard_blocker";
  if (local && PRE_AWARD_STAGE.test(local)) return "pre_award";
  return fallback;
}

function controllingPages(pages: PageText[]): PageText[] {
  return [...pages].sort(
    (a, b) => addendumNumber(b.fileName, b.text) - addendumNumber(a.fileName, a.text),
  );
}

const COVER_BOUNDARY =
  /public liability|professional indemnity|workers(?:'|’)?\s+compensation|contract works|motor vehicle|mobile plant|plant and equipment|third party/i;

function coverLimitFromSentences(pages: PageText[], label: RegExp): number | null {
  for (const page of pages) {
    const rows = page.text.split(/\n+/);
    const sentences = page.text.replace(/\s*\n\s*/g, " ").split(/(?<=\.)\s+/);
    for (const part of [...rows, ...sentences]) {
      label.lastIndex = 0;
      const found = label.exec(part);
      if (!found || found.index === undefined) continue;
      if (isOptionalRequirement(part)) continue;
      const tail = part.slice(found.index);
      const nextCover = tail.slice(found[0].length).search(COVER_BOUNDARY);
      const window = nextCover >= 0 ? tail.slice(0, found[0].length + nextCover) : tail.slice(0, 140);
      if (/not required|not applicable|no professional indemnity|is not required/i.test(window)) continue;
      const million = window.match(/\$?\s?(\d+(?:\.\d+)?)\s*(?:million|m)\b/i);
      if (million) return Number(million[1]);
      const full = window.match(/\$\s?(\d{1,3}(?:,\d{3}){2,})/);
      if (full) return Number(full[1].replace(/,/g, "")) / 1_000_000;
    }
  }
  return null;
}

function workersCompLimit(pages: PageText[]): number | null {
  for (const page of pages) {
    const rows = [...page.text.split(/\n+/), ...page.text.replace(/\s*\n\s*/g, " ").split(/(?<=\.)\s+/)];
    for (const part of rows) {
      if (!/workers(?:'|’)?\s+compensation/i.test(part)) continue;
      if (/statutory|common law/i.test(part) && !/\$\s?\d|\d+\s*million/i.test(part)) return null;
      const label = /workers(?:'|’)?\s+compensation/i;
      const found = label.exec(part);
      if (!found || found.index === undefined) continue;
      const tail = part.slice(found.index);
      const nextCover = tail.slice(found[0].length).search(/public liability|professional indemnity|contract works|motor vehicle|mobile plant|plant and equipment/i);
      const window = nextCover >= 0 ? tail.slice(0, found[0].length + nextCover) : tail;
      if (!/\$\s?\d|\d+\s*million/i.test(window)) continue;
      const million = window.match(/\$?\s?(\d+(?:\.\d+)?)\s*(?:million|m)\b/i);
      if (million) return Number(million[1]);
      const full = window.match(/\$\s?(\d{1,3}(?:,\d{3}){2,})/);
      if (full) return Number(full[1].replace(/,/g, "")) / 1_000_000;
    }
  }
  return null;
}

function abnRequirementCitation(pages: PageText[]): Citation | null {
  for (const page of pages) {
    const lines = page.text.split("\n");
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (index < 6 && /fictional sample|request for tender|principal:/i.test(line)) continue;
      if (!/\bABN\b/.test(line)) continue;
      if (/^\s*ABN\s+\d/.test(line) && !/must|required|shall|tenderer/i.test(line)) continue;
      return {
        page: page.page,
        clause: line.match(/Clause\s+\d+(?:\.\d+)?/i)?.[0] ?? null,
        excerpt: line.trim(),
        fileName: page.fileName ?? null,
      };
    }
  }
  return null;
}

function controllingSentence(pages: PageText[], pattern: RegExp): string | null {
  for (const page of pages) {
    const match = pattern.exec(page.text);
    if (match?.index !== undefined) return sentenceAround(page.text, match.index);
  }
  return null;
}

function mergeObligationSchedules(schedules: ScheduleItem[], obligations: ExtractedObligation[]): ScheduleItem[] {
  const next = [...schedules];
  for (const item of obligations) {
    if (item.findingClass !== "hard_blocker") continue;
    if (next.some((schedule) => schedule.name.toLowerCase().includes(item.requirement.toLowerCase().slice(0, 18)))) continue;
    if (!/\b(?:must|shall)\b.{0,40}\b(?:submit|provide|lodge|include|return)\b/i.test(item.detail)) continue;
    if (item.requirement.length > 70 || /\b(?:must|shall|tenderer)\b/i.test(item.requirement)) continue;
    next.push({
      id: `sch-ob-${next.length + 1}`,
      name: item.requirement,
      required: true,
      requiredStatus: "required",
      citation: item.citation,
    });
  }
  return next.slice(0, 40);
}

function extractSchedules(pages: PageText[]): ScheduleItem[] {
  const found = new Map<string, ScheduleItem>();
  const operative = operativePages(pages);
  let nextScheduleId = 1;

  const add = (name: string, page: number, excerpt: string, required = true, fileName?: string) => {
    const cleaned = name
      .replace(/\s+/g, " ")
      .replace(/[.…]+$/g, "")
      .replace(/\(mandatory\)/i, "")
      .replace(/[☐☑□]+/g, "")
      .trim();
    if (cleaned.length < 8 || cleaned.length > 110) return;
    if (/schedule of rates of prices in the|pricing schedule includes|pricing schedule submitted|obtainable by|pursuant to their/i.test(cleaned)) {
      return;
    }
    if (/^(?:site rules|special conditions|general conditions|performance clause)\b/i.test(cleaned)) return;
    const key = cleaned.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const scheduleNo = cleaned.match(/^schedule\s+([a-z0-9]+)/i)?.[1]?.toLowerCase();
    const existingKey = [...found.keys()].find((existing) => {
      if (existing === key || existing.includes(key) || key.includes(existing)) return true;
      const existingNo = found.get(existing)?.name.match(/^schedule\s+([a-z0-9]+)/i)?.[1]?.toLowerCase();
      return Boolean(scheduleNo && existingNo && scheduleNo === existingNo);
    });
    if (existingKey) {
      const existing = found.get(existingKey);
      if (existing && page >= (existing.citation?.page ?? 0) && cleaned.length <= existing.name.length + 8) {
        found.delete(existingKey);
      } else {
        return;
      }
    }
    found.set(key, {
      id: `sch-${nextScheduleId++}`,
      name: cleaned,
      required,
      requiredStatus: required ? "required" : "conditional",
      citation: { page, clause: null, excerpt, fileName: fileName ?? null },
    });
  };

  for (const page of operative) {
    const numbered = /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?Schedule\s+(\d+)\s*[–\-:]\s*([^\n]{3,80})/gi;
    let match: RegExpExecArray | null;
    while ((match = numbered.exec(page.text))) {
      add(`Schedule ${match[1]} — ${match[2].replace(/\s+/g, " ").trim()}`, page.page, match[0].trim(), scheduleRequired(page.text, match[0]), page.fileName);
    }

    const lettered = /(?:^|\n)\s*[•\-]?\s*Schedule\s+([A-Z][A-Z0-9-]*)\s*[—\-:]\s*([^\n]{3,80})/gi;
    while ((match = lettered.exec(page.text))) {
      add(`Schedule ${match[1]} — ${match[2].replace(/\s+/g, " ").trim()}`, page.page, match[0].trim(), scheduleRequired(page.text, match[0]), page.fileName);
    }

    const tableRows =
      /(?:^|\n)\s*(\d+(?:\.\d+)*)\s+([A-Z][A-Za-z0-9'’\/,&()\- ]{6,90}?)\s*(?:[-–—|]\s*|\s{2,}|\t+)(Mandatory|Optional|Required|If applicable)\b/gi;
    while ((match = tableRows.exec(page.text))) {
      const required = !/optional|if applicable/i.test(match[3]);
      add(match[2].replace(/\s+/g, " ").trim(), page.page, match[0].trim(), required, page.fileName);
    }

    const marked = /(?:^|\n)\s*([A-Z][^\n]{3,80}?)\s*\[(Required|Optional|Mandatory|If applicable)\]/gi;
    while ((match = marked.exec(page.text))) {
      add(match[1].replace(/\s+/g, " ").trim(), page.page, match[0].trim(), !/optional|if applicable/i.test(match[2]), page.fileName);
    }

    const checklistContext = /returnable|complete and return|lodged with (?:the|your) tender|submission checklist|tender checklist/i.test(page.text);
    if (checklistContext) {
      const bareRows = /(?:^|\n)\s*(?:\d+(?:\.\d+)*|[•\-☐☑])\s+([A-Z][^\n]{6,90})/g;
      while ((match = bareRows.exec(page.text))) {
        const name = match[1].replace(/\s+/g, " ").trim();
        if (/site rules|special conditions|performance|questionnaire item/i.test(name)) continue;
        if (/\b(?:must|shall|will|should|tenderer|respondent)\b/i.test(name) || name.split(" ").length > 8) continue;
        add(name, page.page, match[0].trim(), !/optional|if applicable/i.test(name), page.fileName);
      }
    }

    const addedReturnable =
      /(?:^|\n)[^\n]{0,40}((?:Undertaking|Declaration|Schedule|Form|Statement|Certificate)[^\n]{6,80}?)\s+(?:remains mandatory|is added|must still be returned|is now mandatory)/gi;
    while ((match = addedReturnable.exec(page.text))) {
      add(match[1].replace(/\s+/g, " ").trim(), page.page, match[0].trim(), true, page.fileName);
    }
  }

  const namedReturnables: Array<{ pattern: RegExp; name: string }> = [
    { pattern: /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?Form of Tender\b/i, name: "Form of Tender" },
    { pattern: /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?Tenderer'?s Offer\b/i, name: "Tenderer's Offer" },
    { pattern: /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?Compliance Criteria\b/i, name: "Compliance Criteria" },
    { pattern: /Risk Assessment/i, name: "Risk Assessment" },
    { pattern: /Local Purchasing Preference/i, name: "Local Purchasing Preference" },
    { pattern: /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?Price Schedule\b/i, name: "Price Schedule" },
    { pattern: /Work Health and Safety Questionnaire/i, name: "Contractor's Work Health and Safety Questionnaire" },
    { pattern: /Project Reference Sheet/i, name: "Project Reference Sheet" },
    { pattern: /Tenderer'?s Resource Schedule|Resources Schedule/i, name: "Tenderer's Resource Schedule" },
    { pattern: /(?:^|\n)\s*Pricing Schedule\b/i, name: "Pricing Schedule" },
  ];

  for (const page of operative) {
    if (/comprised of the following parts/i.test(page.text)) continue;
    const returnableContext =
      /complete and return|returnable|submitted with (?:their|your) tender|tick if attached|must complete/i.test(
        page.text,
      );
    for (const item of namedReturnables) {
      if (!item.pattern.test(page.text)) continue;
      if (!returnableContext && !/complete and return|part\s+\d/i.test(page.text)) continue;
      add(item.name, page.page, item.name, true, page.fileName);
    }
  }

  const acknowledgement = acknowledgementCitation(operative);
  if (acknowledgement) {
    add(
      "Signed acknowledgement of every issued addendum",
      acknowledgement.page ?? 1,
      acknowledgement.excerpt,
      true,
      acknowledgement.fileName ?? undefined,
    );
  }

  if (found.size === 0) {
    const fallback = findCitation(pages, [/returnable schedule/i, /schedules to be submitted/i]);
    if (fallback) {
      found.set("returnables", {
        id: "sch-1",
        name: "Returnable schedules listed in the RFT — confirm each form before lodgement",
        required: true,
        requiredStatus: "required",
        citation: fallback,
      });
    }
  }

  return [...found.values()].slice(0, 30);
}

function scheduleRequired(pageText: string, line: string): boolean {
  if (/\[\s*optional\s*\]|\boptional\b|if applicable|where applicable/i.test(line)) return false;
  if (/\[\s*required\s*\]|\b(?:required|mandatory|must be submitted|submit with)\b/i.test(line)) return true;
  return /returnable|complete and return|lodged with (?:the|your) tender|submission checklist|tender checklist|must submit/i.test(pageText);
}

function piRequiredAtLodgement(sentence: string | null, text: string): boolean {
  if (/pi is not required|not required for construct-only|construct-only delivery with no design/i.test(text)) {
    return false;
  }
  return isMandatoryRequirement(sentence);
}

function isMandatoryRequirement(sentence: string | null): boolean {
  if (!sentence) return false;
  if (isOptionalRequirement(sentence)) return false;
  return /must|mandatory|required|shall hold|shall be certified/i.test(sentence);
}

function extractRedFlags(pages: PageText[], text: string): RedFlag[] {
  const flags: RedFlag[] = [];
  const operative = operativePages(pages);

  const ld = firstActiveCitation(operative, [/liquidated damages[^.\n]{0,80}/i, /\bLDs?\b[^.\n]{0,40}per day/i]);
  if (ld) {
    const cap = findLdCap(operative);
    flags.push({
      id: "ld",
      title: "Liquidated damages",
      severity: "high",
      findingClass: "commercial",
      detail: cap ? `${ld.excerpt} Cap stated elsewhere: ${cap}` : ld.excerpt,
      citation: ld,
    });
  }

  const retention = firstActiveCitation(operative, [
    /contractor shall provide security[^.\n]{0,80}/i,
    /retention money on[^.\n]{0,80}/i,
    /bank guarantees? on[^.\n]{0,80}/i,
    /bank guarantee[^.\n]{0,100}/i,
    /retention[^.\n]{0,80}/i,
    /security of \d+%[^.\n]{0,60}/i,
    /tender security|bid bond/i,
  ]);
  if (retention && !isOptionalRequirement(retention.excerpt) && !/not required|no tender security|bid bond is not required/i.test(retention.excerpt)) {
    flags.push({
      id: "retention",
      title: "Security, retention or bank guarantee",
      severity: "medium",
      findingClass: "commercial",
      detail: retention.excerpt,
      citation: retention,
    });
  }

  const as4000 =
    findCitation(operative, [/Clause\s+7\.1[^\n]*AS\s?4000/i, /as amended by the Principal'?s/i]) ??
    findCitation(operative, [/AS\s?4000[^.\n]{0,80}/i]);
  if (
    as4000 &&
    /as amended|amended by|special conditions of contract/i.test(text) &&
    !/no special conditions/i.test(text) &&
    !/AS\s?4000 is not used|instead of AS\s?4000/i.test(as4000.excerpt)
  ) {
    flags.push({
      id: "as4000",
      title: "AS 4000 amendments or special conditions",
      severity: "medium",
      findingClass: "commercial",
      detail: as4000.excerpt,
      citation: as4000,
    });
  }

  const as2124 = findCitation(operative, [
    /shall incorporate the General Conditions of Contract AS\s?2124[^.\n]{0,40}/i,
    /General Conditions of Contract are the Australian Standard AS\s?2124[^.\n]{0,40}/i,
    /General Conditions of Contract AS\s?2124[^.\n]{0,80}/i,
  ]) ?? findCitation(operative, [/AS\s?2124-1992[^.\n]{0,40}/i]);
  if (
    as2124 &&
    /as amended|amended by|special conditions of contract/i.test(text) &&
    !/no special conditions/i.test(text) &&
    !/not used|instead of AS\s?2124|Means the Australian Standard/i.test(as2124.excerpt)
  ) {
    flags.push({
      id: "as2124",
      title: "AS 2124 contract form",
      severity: "medium",
      findingClass: "commercial",
      detail: as2124.excerpt,
      citation: as2124,
    });
  }

  const special = operativeSentenceCitation(operative, /special conditions of contract/i)
    ?? findCitation(operative, [/special conditions of contract[^.\n]{0,90}/i]);
  if (special && !/^special conditions of contract$/i.test(special.excerpt.trim())) {
    flags.push({
      id: "special",
      title: "Special Conditions of Contract",
      severity: "medium",
      findingClass: "commercial",
      detail: special.excerpt,
      citation: special,
    });
  } else if (special) {
    const follow = operativeSentenceCitation(operative, /indemnif|the contractor shall|delay damages|latent condition/i);
    if (follow) {
      flags.push({
        id: "special",
        title: "Special Conditions of Contract",
        severity: "medium",
        findingClass: "commercial",
        detail: follow.excerpt,
        citation: follow,
      });
    }
  }

  const indemnity = findCitation(operative, [
    /indemnif(?:y|ies|ication)[^.\n]{0,140}/i,
    /indemnity is not capped/i,
  ]);
  if (indemnity) {
    flags.push({
      id: "indemnity",
      title: "Indemnity wording",
      severity: /not capped|unlimited indemnity|hold harmless/i.test(indemnity.excerpt) ? "high" : "medium",
      findingClass: "commercial",
      detail: indemnity.excerpt,
      citation: indemnity,
    });
  }

  const tight = findCitation(operative, [
    /tight turnaround[^.\n]{0,80}/i,
    /practical completion within \d+\s+weeks/i,
    /time is of the essence/i,
  ]);
  if (tight) {
    flags.push({
      id: "programme",
      title: "Tight programme or turnaround",
      severity: "medium",
      findingClass: "commercial",
      detail: tight.excerpt,
      citation: tight,
    });
  }

  const extraFlags: Array<{ id: string; title: string; severity: RedFlag["severity"]; pattern: RegExp }> = [
    { id: "consequential", title: "Consequential loss", severity: "medium", pattern: /consequential loss[^.\n]{0,120}/i },
    { id: "unlimited", title: "Unlimited liability", severity: "medium", pattern: /liability is unlimited|no cap on the contractor liability|unlimited indemnity/i },
    { id: "payment", title: "Payment terms", severity: "medium", pattern: /payment is \d+ days[^.\n]{0,80}/i },
    { id: "works", title: "Contract works insurance", severity: "medium", pattern: /contract works insurance[^.\n]{0,100}/i },
    { id: "fifo", title: "FIFO and camp", severity: "medium", pattern: /FIFO flights[^.\n]{0,80}/i },
    { id: "fatigue", title: "Fatigue management", severity: "medium", pattern: /fatigue management[^.\n]{0,100}/i },
    { id: "msic", title: "Site security clearance", severity: "medium", pattern: /MSIC-style clearance[^.\n]{0,80}/i },
    { id: "portal", title: "Prequalification portal", severity: "medium", pattern: /prequalification portal[^.\n]{0,100}|vendor portal[^.\n]{0,80}/i },
    { id: "kpi", title: "KPI abatement", severity: "high", pattern: /KPI abatement[^.\n]{0,100}/i },
    { id: "back-to-back", title: "Back-to-back obligations", severity: "high", pattern: /back[- ]to[- ]back[^.\n]{0,120}/i },
    { id: "payment-conditions", title: "Payment conditions", severity: "medium", pattern: /(?:paid|payment is made) only (?:when|if|after)[^.\n]{0,80}|payment is conditional[^.\n]{0,80}|pay[- ]when[- ]paid|pay[- ]if[- ]paid/i },
    { id: "set-off", title: "Set-off", severity: "medium", pattern: /set[- ]off[^.\n]{0,100}/i },
    { id: "eot", title: "Extension of time conditions", severity: "medium", pattern: /extension of time[^.\n]{0,120}/i },
    { id: "liability-cap", title: "Liability cap or exclusion", severity: "medium", pattern: /(?:liability|exclusion)[^.\n]{0,40}(?:capped|limited to|excluded|consequential)[^.\n]{0,80}/i },
    { id: "rate-adjustment", title: "Rate adjustment", severity: "medium", pattern: /(?:rise and fall|rate adjustment|price adjustment)[^.\n]{0,100}/i },
    { id: "indicative-qty", title: "Indicative quantities", severity: "medium", pattern: /indicative quantit[^.\n]{0,100}|quantities are indicative[^.\n]{0,80}/i },
    { id: "highrisk", title: "High-risk work licences", severity: "high", pattern: /high-risk work licences[^.\n]{0,100}/i },
    { id: "panel", title: "Panel term and options", severity: "medium", pattern: /panel term[^.\n]{0,90}/i },
  ];
  for (const flag of extraFlags) {
    const citation = operativeSentenceCitation(controllingPages(operative), flag.pattern) ?? findCitation(controllingPages(operative), [flag.pattern]);
    if (!citation) continue;
    if (flag.id === "works" && /maintained by the (?:Head Contractor|Principal)/i.test(citation.excerpt)) continue;
    if (flag.id === "unlimited" && findLdCap(operative)) continue;
    if (flag.id !== "set-off" && isOptionalRequirement(citation.excerpt)) continue;
    flags.push({
      id: flag.id,
      title: flag.title,
      severity: flag.severity,
      findingClass: "commercial",
      detail: citation.excerpt,
      citation,
    });
  }

  const sop = findCitation(operative, [/Security of Payment[^.\n]{0,80}/i]);
  if (sop) {
    flags.push({
      id: "sop",
      title: "Security of Payment timing",
      severity: "low",
      findingClass: "commercial",
      detail: sop.excerpt,
      citation: sop,
    });
  }

  return flags;
}

function findLdCap(pages: PageText[]): string | null {
  for (const page of pages) {
    const match = page.text.match(
      /(?:liquidated damages|LDs?).{0,40}(?:capped at|cap of|maximum of|not exceed|limited to)[^.\n]{0,60}|(?:capped at|maximum liquidated damages|LD cap)[^.\n]{0,80}/i,
    );
    if (match) return match[0].replace(/\s+/g, " ").trim();
  }
  return null;
}

function operativeSentenceCitation(pages: PageText[], pattern: RegExp): Citation | null {
  for (const page of pages) {
    const match = pattern.exec(page.text);
    if (match?.index === undefined) continue;
    const lines = page.text.split("\n");
    let offset = 0;
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      const next = offset + line.length;
      if (match.index >= offset && match.index <= next) {
        const headingOnly = /^(?:\d+(?:\.\d+)*\s+)?[A-Z][A-Za-z0-9 /&'-]{3,60}$/.test(line.trim()) && !/[.!?]$/.test(line.trim());
        const operative = headingOnly
          ? lines
              .slice(index + 1)
              .map((item) => item.trim())
              .find((item) => item.length > 24 && !/synthetic regression fixture/i.test(item) && /[.!?]/.test(item)) ?? line
          : line;
        return {
          page: page.page,
          clause: line.match(/Clause\s+\d+(?:\.\d+)?/i)?.[0] ?? null,
          excerpt: operative.replace(/\s+/g, " ").trim(),
          fileName: page.fileName ?? null,
        };
      }
      offset = next + 1;
    }
    return {
      page: page.page,
      clause: null,
      excerpt: sentenceAround(page.text, match.index),
      fileName: page.fileName ?? null,
    };
  }
  return null;
}

function findWorkersCompCitation(pages: PageText[]): Citation | null {
  const hits = findAllCitations(pages, /workers(?:'|’)?\s+compensation/i);
  const withLimit = hits.find((hit) => {
    const sentence = sentenceAround(hit.pageText, hit.index);
    return /workers(?:'|’)?\s+compensation/i.test(sentence) && /\$\s?\d|\d+\s*million/i.test(sentence);
  });
  const chosen = withLimit ?? hits.find((hit) => /must|required|shall|schedule|statutory/i.test(hit.excerpt)) ?? hits[0];
  return chosen
    ? { page: chosen.page, clause: chosen.clause, excerpt: chosen.excerpt, fileName: chosen.fileName ?? null }
    : null;
}

function firstActiveCitation(pages: PageText[], patterns: RegExp[]): Citation | null {
  for (const pattern of patterns) {
    const hits = findAllCitations(pages, pattern);
    for (const hit of hits) {
      const window = annexureWindow(hit.pageText, hit.index);
      if (isInactiveAnnexureValue(window)) continue;
      const sentence = sentenceAround(hit.pageText, hit.index);
      const excerpt = sentence && sentence.length > 24 ? sentence : window || hit.excerpt;
      return { page: hit.page, clause: hit.clause, excerpt, fileName: hit.fileName ?? null };
    }
  }
  return null;
}

export function profileLiabilityMillions(profile: CompanyProfile): number {
  if (profile.publicLiability === "unknown") return 0;
  if (profile.publicLiability === "50m") return 50;
  if (profile.publicLiability === "20m") return 20;
  if (profile.publicLiability === "10m") return 10;
  return 0;
}
