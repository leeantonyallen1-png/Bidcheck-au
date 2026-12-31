import { fullText } from "./citations";
import { addendumNumber } from "./parser";
import type { Citation, MissingDocumentWarning, PageText } from "./types";

const REFERENCE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Addendum", pattern: /\bAddendum\s*(?:No\.?|Number|#)?\s*0*\d+/gi },
  { label: "Volume 2", pattern: /\bVolume\s*(?:2|II|Two)\b[^.\n]{0,40}(?:issued separately|not bound|separate|attached)/gi },
  {
    label: "Attachment",
    pattern: /\b(?:Attachment|Annexure|Appendix)\s+(?:[A-Z]|\d{1,2})\b(?:\s+[A-Z][A-Za-z]+){0,6}[^.\n]{0,40}(?:issued separately|not bound|not attached|to be issued|available separately|not included|has not yet been issued|not yet been issued|not yet issued|available on request)/gi,
  },
  {
    label: "Drawing",
    pattern: /\b(?:Drawing|Dwg)\s*[A-Z]?\-?\d{1,4}[A-Z]?\b[^.\n]{0,80}(?:issued separately|not bound|attached separately|not yet issued|to be issued)/gi,
  },
  { label: "Head Contract", pattern: /\b(?:priced against|read with)\s+(?:the\s+)?Head Contract\b|\bHead Contract\b[^.\n]{0,80}(?:issued separately|not bound|not attached|to be issued|not included)/gi },
  { label: "Principal's Specification", pattern: /\b(?:priced against|read with)\s+(?:the\s+)?(?:Head Contract and the )?Principal'?s Specification\b|\bPrincipal'?s Specification\b[^.\n]{0,80}(?:issued separately|not bound|not attached|to be issued|not included)/gi },
  {
    label: "Named register",
    pattern: /\b(?:Hazard|Drawing|Asset|Risk) Register\b[^.\n]{0,50}(?:issued separately|not bound|available on request|to be issued|not attached)/gi,
  },
];

export function detectMissingDocuments(
  pages: PageText[],
  fileNames: string[],
): MissingDocumentWarning | null {
  const text = fullText(pages);
  const uploaded = fileNames.map((name) => name.toLowerCase());
  const references: string[] = [];

  for (const item of REFERENCE_PATTERNS) {
    const matches = text.match(item.pattern) ?? [];
    for (const match of matches) {
      const addendum = match.match(/(\d+)/);
      const cleaned =
        item.label === "Addendum" && addendum
          ? `Addendum ${Number(addendum[1])}`
          : item.label === "Head Contract"
            ? "Head Contract"
            : item.label === "Principal's Specification"
              ? "Principal's Specification"
              : cleanDocumentName(match);
      const named = normaliseDocumentName(cleaned);
      if (!named || isCommonWord(named) || postAwardInstrument(named, match) || boundInsidePack(named, text, uploaded)) continue;
      const cleanedName = named;
      if (!references.some((existing) => existing.toLowerCase() === cleanedName.toLowerCase())) references.push(cleanedName);
    }
  }

  if (!references.length) return null;

  const presentAddenda = new Set(
    pages.map((page) => addendumNumber(page.fileName, page.text)).filter((value) => value > 0),
  );
  for (const name of fileNames) {
    const number = addendumNumber(name, "");
    if (number > 0) presentAddenda.add(number);
  }

  const unmatched = references.filter((reference) => {
    const addendum = reference.match(/^Addendum\s+(\d+)$/i);
    if (addendum) return !presentAddenda.has(Number(addendum[1]));
    if (boundInsidePack(reference, text, uploaded)) return false;
    const token = reference.toLowerCase().replace(/[^a-z0-9]+/g, "");
    return !uploaded.some((name) => name.replace(/[^a-z0-9]+/g, "").includes(token));
  });

  const shown = dedupeReferences(unmatched).slice(0, 8);
  if (!shown.length) return null;

  const kinds = documentKinds(shown);
  return {
    title: "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS",
    detail: missingDetail(kinds),
    references: shown,
    citation: citationForReference(pages, shown[0]),
  };
}

function boundInsidePack(reference: string, text: string, uploaded: string[]): boolean {
  const token = reference.toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (uploaded.some((name) => name.replace(/[^a-z0-9]+/g, "").includes(token))) return true;
  const shortRef = reference.match(/^(?:Attachment|Annexure|Appendix)\s+(?:[A-Z]|\d{1,2})\b/i)?.[0] ?? reference;
  const escaped = shortRef.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const bound = new RegExp(`(?:^|\\n)\\s*${escaped}\\b`, "i");
  const included = new RegExp(`${escaped}[^.]{0,40}(?:is bound|is included|forms part of|attached to this|contained in this)`, "i");
  const absent = new RegExp(`${escaped}[^.]{0,80}(?:issued separately|not bound|not yet issued|not yet been issued|has not yet been issued|to be issued|available on request|not attached)`, "i");
  if (absent.test(text)) return false;
  return bound.test(text) || included.test(text);
}

function isCommonWord(value: string): boolean {
  return /^(?:register|registration|registered|the register)$/i.test(value.trim());
}

function postAwardInstrument(name: string, context: string): boolean {
  return /\b(?:form of agreement|formal instrument of agreement|instrument of agreement)\b/i.test(`${name} ${context}`)
    && /\b(?:after award|upon award|executed after|following award|successful tenderer)\b/i.test(context);
}

function citationForReference(pages: PageText[], reference: string): Citation | null {
  const needle = reference.slice(0, 24).toLowerCase();
  for (const page of pages) {
    const index = page.text.toLowerCase().indexOf(needle);
    if (index < 0) continue;
    const excerpt = page.text.slice(Math.max(0, index - 20), index + 140).replace(/\s+/g, " ").trim();
    return { page: page.page, clause: null, excerpt, fileName: page.fileName ?? null };
  }
  return null;
}

function dedupeReferences(references: string[]): string[] {
  const cleaned = references.map((item) => cleanDocumentName(item)).filter(Boolean);
  return cleaned.filter((item, index) => {
    const token = item.toLowerCase();
    return !cleaned.some((other, otherIndex) => otherIndex !== index && other.toLowerCase().includes(token) && other.length > item.length);
  });
}

function normaliseDocumentName(value: string): string {
  const cleaned = cleanDocumentName(value).trim();
  const id = cleaned.match(/^(Attachment|Annexure|Appendix)\s+([A-Z]|\d{1,2})\b(?:\s+(.+))?$/i);
  if (!id) return cleaned;
  const title = (id[3] ?? "")
    .replace(/\b(?:and submit|submit it|mandatory|with its tender)\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const safeTitle = title && !/^(?:and|or|the|mandatory)$/i.test(title) ? ` ${title}` : "";
  return `${id[1][0].toUpperCase()}${id[1].slice(1).toLowerCase()} ${id[2].toUpperCase()}${safeTitle}`.trim();
}

export function cleanDocumentName(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(
      /\s+(?:is|are|was|were|has|have)?\s*(?:been\s+)?(?:issued separately|issued|not bound|attached separately|separate(?:ly)? attached|separate attachment|has not yet been issued|not yet issued|not yet been issued|available on request|to be issued|not attached).*$/i,
      "",
    )
    .replace(/\s+(?:and is not bound|and is issued separately).*$/i, "")
    .replace(/\s+is$/i, "")
    .replace(/\s+Synthetic regression fixture.*$/i, "")
    .replace(/[.,;:]+$/g, "")
    .trim();
}

export function missingDocumentWarning(references: string[]): string {
  const kinds = documentKinds(references);
  if (kinds.addendum && !kinds.attachment) return "VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT";
  if (kinds.addendum && kinds.attachment) {
    return "VERIFY MISSING ADDENDA AND ATTACHMENTS BEFORE PRICING OR LODGEMENT";
  }
  return "VERIFY MISSING ATTACHMENTS, DRAWINGS OR SCHEDULES BEFORE PRICING OR LODGEMENT";
}

function documentKinds(references: string[]): { addendum: boolean; attachment: boolean } {
  return {
    addendum: references.some((item) => /^Addendum\b/i.test(item)),
    attachment: references.some((item) => !/^Addendum\b/i.test(item)),
  };
}

function missingDetail(kinds: { addendum: boolean; attachment: boolean }): string {
  if (kinds.addendum && !kinds.attachment) {
    return "The tender text refers to an addendum whose file was not among the uploaded PDFs. The assessment is incomplete. VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT.";
  }
  return "The tender text refers to a document that is not among the uploaded PDFs and is not bound inside them. The assessment is incomplete. VERIFY MISSING ATTACHMENTS, DRAWINGS OR SCHEDULES BEFORE PRICING OR LODGEMENT.";
}
