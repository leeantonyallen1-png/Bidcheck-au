import { operativePages } from "./citations";
import { explicitlyMandatory, isOptionalRequirement } from "./modality";
function addendumRank(fileName?: string | null, text?: string): number {
  const fromName = fileName?.match(/addend(?:um|a)[-_\s.]*(?:no\.?|number|#)?[-_\s.]*0*(\d+)/i);
  if (fromName) return Number(fromName[1]);
  const heading = (text ?? "").split("\n").slice(0, 8).join("\n").match(/addendum\s*(?:no\.?|number|#)?\s*0*(\d+)/i);
  return heading ? Number(heading[1]) : 0;
}
import type { Citation, PageText } from "./types";

export type ExtractedObligation = {
  id: string;
  requirement: string;
  detail: string;
  findingClass: "hard_blocker" | "pre_award" | "post_award";
  citation: Citation;
  profileCheck?: "public_liability" | "workers_compensation" | "professional_indemnity" | "electrical_licence" | "plumbing_licence" | "builder_registration" | "document";
  kind?: "registration_required" | "site_attendance" | "attendance_evidence" | "document";
};

const OBLIGATION = /\b(?:must|shall|is required|are required|tenderers are to|respondent is to|tenderer is to)\b/i;
const SUBMISSION =
  /\b(?:with the tender|at lodgement|as part of the submission|returnable|with the submission|at tender close|lodged with|submitted with|include with)\b/i;
const PRE_AWARD =
  /\b(?:prior to award|before award|before execution|before contract execution|within \d+ days of (?:award|acceptance))\b/i;
const POST_AWARD =
  /\b(?:prior to commencement|prior to mobilisation|prior to mobilization|after award|pre-start|before commencing|payment claim)\b/i;

const CLASS_PATTERNS: Array<{ id: string; label: string; pattern: RegExp }> = [
  { id: "personnel", label: "Nominated personnel and competency", pattern: /\bnominate\b.{0,80}\b(?:who holds|supervisor|lead|competenc)/i },
  { id: "competency", label: "Competency or qualification evidence", pattern: /\b(?:competenc|qualification|trade certificate|evidence of experience)\b/i },
  { id: "whs-plan", label: "Outline WHS or safety management plan", pattern: /\b(?:WHS|safety management|safety plan|outline safety)\b/i },
  { id: "subcontractors", label: "Subcontractor list with licence numbers", pattern: /\bsubcontractors?\b.{0,60}\blicen[cs]e/i },
  { id: "form-of-tender", label: "Signed form of tender", pattern: /\b(?:signed )?form of tender\b/i },
  { id: "pricing", label: "Completed schedule of rates or pricing schedule", pattern: /\b(?:schedule of rates|pricing schedule|price schedule)\b/i },
  { id: "statutory-decl", label: "Statutory declaration", pattern: /\bstatutory declaration\b/i },
  { id: "undertaking", label: "Undertaking", pattern: /\bundertaking\b/i },
  { id: "addenda-list", label: "List of addenda received on the tender form", pattern: /\b(?:list all addenda|addenda received|acknowledge(?:ment)? of addenda)\b/i },
];

export function obligationKind(text: string): NonNullable<ExtractedObligation["kind"]> {
  if (/intention to tender|register(?:ing)? (?:an )?intention|registration required to receive addenda/i.test(text)) {
    return "registration_required";
  }
  if (
    /(?:include|submit|attach|lodge|provide).{0,48}(?:attendance evidence|evidence of attendance|signed attendance|attendance record)|attendance evidence|evidence of (?:site )?attendance/i.test(
      text,
    )
  ) {
    return "attendance_evidence";
  }
  if (/site visit|site briefing|attend(?:ance)? (?:the )?(?:mandatory )?(?:site|briefing)|attendance register|sign(?:ing)? the (?:attendance )?register/i.test(text)) {
    return "site_attendance";
  }
  return "document";
}

export function extractObligations(pages: PageText[]): ExtractedObligation[] {
  const found: ExtractedObligation[] = [];
  const operative = [...operativePages(pages)].sort(
    (a, b) => addendumRank(b.fileName, b.text) - addendumRank(a.fileName, a.text),
  );

  for (const page of operative) {
    const sentences = splitSentences(page.text);
    for (const sentence of sentences) {
      if (isOptionalRequirement(sentence)) continue;
      if (!OBLIGATION.test(sentence) && !SUBMISSION.test(sentence) && !PRE_AWARD.test(sentence)) continue;
      const matched = CLASS_PATTERNS.find((item) => item.pattern.test(sentence) && labelFits(item.id, sentence));
      if (!matched && !(OBLIGATION.test(sentence) && (SUBMISSION.test(sentence) || PRE_AWARD.test(sentence) || POST_AWARD.test(sentence)))) continue;
      const findingClass = classifyStage(sentence);
      if (findingClass === "hard_blocker" && !SUBMISSION.test(sentence) && !matched) continue;
      push(found, {
        id: matched?.id ?? slug(sentence),
        requirement: matched?.label ?? shortLabel(sentence),
        detail: sentence,
        findingClass,
        citation: citation(page, sentence),
        kind: obligationKind(sentence),
      });
    }

    for (const row of tableRows(page.text)) {
      if (isOptionalRequirement(row.text) || /optional|if applicable/i.test(row.status)) continue;
      push(found, {
        id: slug(row.item),
        requirement: row.item,
        detail: row.text,
        findingClass: classifyStage(row.text),
        citation: citation(page, row.text),
        kind: obligationKind(`${row.item} ${row.text}`),
      });
    }

    for (const note of footnotes(page.text)) {
      if (isOptionalRequirement(note)) continue;
      if (!OBLIGATION.test(note) && !SUBMISSION.test(note)) continue;
      push(found, {
        id: slug(note),
        requirement: shortLabel(note),
        detail: note,
        findingClass: classifyStage(note),
        citation: citation(page, note),
        kind: obligationKind(note),
      });
    }
  }

  return found.slice(0, 40);
}

function classifyStage(sentence: string): ExtractedObligation["findingClass"] {
  if (POST_AWARD.test(sentence) && !SUBMISSION.test(sentence)) return "post_award";
  if (PRE_AWARD.test(sentence) && !SUBMISSION.test(sentence)) return "pre_award";
  return explicitlyMandatory(sentence) ? "hard_blocker" : "pre_award";
}

function labelFits(id: string, sentence: string): boolean {
  if (id === "whs-plan") return /plan|management system/i.test(sentence) && !/weighting|evaluation/i.test(sentence);
  if (id === "subcontractors") return /subcontractor/i.test(sentence) && /list|schedule/i.test(sentence);
  if (id === "competency") return /competenc|qualification|certificate/i.test(sentence);
  return true;
}

function push(found: ExtractedObligation[], item: ExtractedObligation): void {
  const key = item.detail.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (found.some((existing) => existing.detail.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === key)) return;
  if (found.some((existing) => existing.requirement.toLowerCase() === item.requirement.toLowerCase() && existing.findingClass === item.findingClass)) return;
  found.push(item);
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\s*\n\s*/g, " ")
    .split(/(?<=[.!?])\s+/)
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter((item) => item.length > 24);
}

function tableRows(text: string): Array<{ item: string; status: string; text: string }> {
  const rows: Array<{ item: string; status: string; text: string }> = [];
  const pattern =
    /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?([A-Z][A-Za-z0-9'’\/,&()\- ]{6,90}?)\s*(?:[-–—|]\s*|\s{2,}|\t+)(Mandatory|Required|Optional|If applicable|Yes|No)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    rows.push({ item: match[1].replace(/\s+/g, " ").trim(), status: match[2], text: match[0].replace(/\s+/g, " ").trim() });
  }
  return rows;
}

function footnotes(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^(?:note|\*|†|\d+\))\s*[:.\-]?\s+/i.test(line) && line.length > 24);
}

function citation(page: PageText, excerpt: string): Citation {
  return {
    page: page.page,
    clause: clauseOnSameLine(page.text, excerpt),
    excerpt: excerpt.slice(0, 280),
    fileName: page.fileName ?? null,
  };
}

function clauseOnSameLine(pageText: string, excerpt: string): string | null {
  const line = pageText.split("\n").find((item) => item.includes(excerpt.slice(0, 32)));
  return line?.match(/^\s*(Clause\s+\d+(?:\.\d+)?)/i)?.[1] ?? null;
}

export function shortTitle(value: string): string {
  const cleaned = value.replace(/\s+/g, " ").replace(/^(?:page\s+\d+\s+of\s+\d+|request for tender)\s*/i, "").trim();
  if (cleaned.length <= 72) return cleaned;
  const slice = cleaned.slice(0, 72);
  const space = slice.lastIndexOf(" ");
  return (space > 24 ? slice.slice(0, space) : slice).trim();
}

function shortLabel(sentence: string): string {
  return sentence.replace(/\s+/g, " ").replace(/^(?:page\s+\d+\s+of\s+\d+|request for tender)\s*/i, "").trim();
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "requirement";
}
