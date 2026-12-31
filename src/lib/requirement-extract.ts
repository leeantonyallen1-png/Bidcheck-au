import { operativePages } from "./citations";
import { isOptionalRequirement } from "./modality";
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
  findingClass: "hard_blocker" | "pre_award";
  citation: Citation;
};

const OBLIGATION = /\b(?:must|shall|is required to|are required to|tenderers are to|respondent is to|tenderer is to)\b/i;
const SUBMISSION =
  /\b(?:with the tender|at lodgement|as part of the submission|returnable|with the submission|at tender close|lodged with|submitted with|include with)\b/i;
const PRE_AWARD =
  /\b(?:prior to award|before award|before execution|prior to commencement|prior to mobilisation|prior to mobilization|within \d+ days of (?:award|acceptance)|before contract execution)\b/i;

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
      const matched = CLASS_PATTERNS.find((item) => item.pattern.test(sentence));
      if (!matched && !(OBLIGATION.test(sentence) && (SUBMISSION.test(sentence) || PRE_AWARD.test(sentence)))) continue;
      const findingClass = PRE_AWARD.test(sentence) && !SUBMISSION.test(sentence) ? "pre_award" : "hard_blocker";
      if (findingClass === "hard_blocker" && !SUBMISSION.test(sentence) && !matched) continue;
      push(found, {
        id: matched?.id ?? slug(sentence),
        requirement: matched?.label ?? shortLabel(sentence),
        detail: sentence,
        findingClass: PRE_AWARD.test(sentence) && !/\bat lodgement|with the tender|returnable\b/i.test(sentence) ? "pre_award" : findingClass,
        citation: citation(page, sentence),
      });
    }

    for (const row of tableRows(page.text)) {
      if (isOptionalRequirement(row.text) || /optional|if applicable/i.test(row.status)) continue;
      push(found, {
        id: slug(row.item),
        requirement: row.item,
        detail: row.text,
        findingClass: "hard_blocker",
        citation: citation(page, row.text),
      });
    }

    for (const note of footnotes(page.text)) {
      if (isOptionalRequirement(note)) continue;
      if (!OBLIGATION.test(note) && !SUBMISSION.test(note)) continue;
      push(found, {
        id: slug(note),
        requirement: shortLabel(note),
        detail: note,
        findingClass: PRE_AWARD.test(note) ? "pre_award" : "hard_blocker",
        citation: citation(page, note),
      });
    }
  }

  return found.slice(0, 40);
}

function push(found: ExtractedObligation[], item: ExtractedObligation): void {
  if (found.some((existing) => existing.requirement.toLowerCase() === item.requirement.toLowerCase())) return;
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
    clause: excerpt.match(/Clause\s+\d+(?:\.\d+)?/i)?.[0] ?? null,
    excerpt: excerpt.slice(0, 280),
    fileName: page.fileName ?? null,
  };
}

function shortLabel(sentence: string): string {
  return sentence.replace(/\s+/g, " ").trim().slice(0, 90);
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "requirement";
}
