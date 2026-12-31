import { fullText } from "./citations";
import { addendumNumber } from "./parser";
import type { Citation, MissingDocumentWarning, PageText } from "./types";

const REFERENCE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Addendum", pattern: /\bAddendum\s*(?:No\.?|Number|#)?\s*0*\d+/gi },
  { label: "Volume 2", pattern: /\bVolume\s*(?:2|II|Two)\b/gi },
  { label: "Part B — Returnable Schedules", pattern: /\bPart\s*B\b[^.\n]{0,40}Returnable Schedules/gi },
  { label: "Separate Pricing Schedule", pattern: /\bSeparate Pricing Schedule\b/gi },
  { label: "Annexure A", pattern: /\bAnnexure\s*A\b[^.\n]{0,50}(?:attached|separate|enclosed)/gi },
  { label: "Technical Specification", pattern: /\bTechnical Specification\b[^.\n]{0,60}(?:attached separately|separate(?:ly)? attached|issued separately)/gi },
  {
    label: "Attachment",
    pattern: /\bAttachment\s+[A-Z]\b[^.\n]{0,90}(?:issued separately|not bound|separate attachment|has not yet been issued|not yet been issued|not yet issued)/gi,
  },
  {
    label: "Drawing",
    pattern: /\b(?:Drawing|Drawings)\s+[A-Z0-9][A-Z0-9.\-]{0,20}\b[^.\n]{0,80}(?:issued separately|not bound|attached separately|has not yet been issued|not yet issued)/gi,
  },
  {
    label: "Schedule",
    pattern: /\b(?:Schedule|Pricing Schedule)\s+[A-Z0-9]\b[^.\n]{0,80}(?:issued separately|not bound|attached separately|has not yet been issued|not yet issued)/gi,
  },
  { label: "Head Contract", pattern: /\b(?:the )?Head Contract\b/gi },
  { label: "Principal's Specification", pattern: /\bPrincipal'?s Specification\b/gi },
  { label: "Annexure", pattern: /\b(?:Annexure|Appendix|Attachment)\s+[A-Z0-9]\b/gi },
  { label: "Drawing", pattern: /\b(?:Drawing|Dwg)\s*[A-Z]?\-?\d{1,4}[A-Z]?\b/gi },
  { label: "Register", pattern: /\b(?:asset|drawing|risk|hazard)?\s*register\b/gi },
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
        item.label === "Addendum" && addendum ? `Addendum ${Number(addendum[1])}` : cleanDocumentName(match);
      if (!cleaned) continue;
      if (!references.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) references.push(cleaned);
    }
  }

  const unissued = [...text.matchAll(/\b((?:Attachment|Annexure|Appendix|Drawing|Schedule|Volume|Head Contract|Principal'?s Specification|[A-Za-z]+ Register)[^.\n]{0,70}?)\s+(?:has not yet been issued|is not yet issued|not yet issued|has not been issued|available on request|is issued separately|issued separately|to be issued)\b/gi)];
  for (const match of unissued) {
    const cleaned = cleanDocumentName(match[1]);
    if (cleaned && !references.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
      references.push(cleaned);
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
    const token = reference.toLowerCase().replace(/[^a-z0-9]+/g, "");
    return !uploaded.some((name) => name.replace(/[^a-z0-9]+/g, "").includes(token) || token.includes(name.replace(/[^a-z0-9]+/g, "").slice(0, 12)));
  });

  if (fileNames.length > 1 && unmatched.length === 0) return null;

  const shown = dedupeReferences(fileNames.length === 1 ? references : unmatched).slice(0, 8);
  if (!shown.length) return null;

  const kinds = documentKinds(shown);
  return {
    title: "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS",
    detail: missingDetail(fileNames.length === 1, kinds, shown),
    references: shown,
    citation: citationForReference(pages, shown[0]),
  };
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

export function cleanDocumentName(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .replace(
      /\s+(?:is|are|was|were|has|have)?\s*(?:been\s+)?(?:issued separately|not bound|attached separately|separate(?:ly)? attached|separate attachment|has not yet been issued|not yet issued|not yet been issued).*$/i,
      "",
    )
    .replace(/\s+(?:and is not bound|and is issued separately).*$/i, "")
    .replace(/\s+is$/i, "")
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

function missingDetail(singleFile: boolean, kinds: { addendum: boolean; attachment: boolean }, references: string[]): string {
  const unissued = references.some((item) => /not yet issued|not yet been issued/i.test(item));
  if (singleFile) {
    return "This upload is a single PDF, but the extracted text refers to separate attachments. The assessment is incomplete until the addenda, volumes, annexures and returnable schedules are checked.";
  }
  if (kinds.addendum && !kinds.attachment) {
    return "The tender text refers to an addendum whose file was not among the uploaded PDFs. The assessment is incomplete. VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT.";
  }
  if (unissued) {
    return "An uploaded addendum or invitation states that a referenced attachment has not yet been issued. The assessment is incomplete until that document is supplied. VERIFY MISSING ATTACHMENTS, DRAWINGS OR SCHEDULES BEFORE PRICING OR LODGEMENT.";
  }
  return "The tender text refers to attachments, drawings or schedules whose files were not among the uploaded PDFs. The assessment is incomplete. VERIFY MISSING ATTACHMENTS, DRAWINGS OR SCHEDULES BEFORE PRICING OR LODGEMENT.";
}
