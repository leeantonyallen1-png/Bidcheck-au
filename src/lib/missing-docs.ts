import { fullText } from "./citations";
import type { MissingDocumentWarning, PageText } from "./types";

const REFERENCE_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "Addendum", pattern: /\bAddend(?:um|a)\s*(?:No\.?|Number|#)?\s*\d+/gi },
  { label: "Volume 2", pattern: /\bVolume\s*(?:2|II|Two)\b/gi },
  { label: "Part B — Returnable Schedules", pattern: /\bPart\s*B\b[^.\n]{0,40}Returnable Schedules/gi },
  { label: "Separate Pricing Schedule", pattern: /\bSeparate Pricing Schedule\b/gi },
  { label: "Annexure A", pattern: /\bAnnexure\s*A\b[^.\n]{0,50}(?:attached|separate|enclosed)/gi },
  { label: "Technical Specification attached separately", pattern: /\bTechnical Specification\b[^.\n]{0,60}(?:attached separately|separate(?:ly)? attached|issued separately)/gi },
  { label: "Attachment issued separately", pattern: /\bAttachment\s+[A-Z]\b[^.\n]{0,90}(?:issued separately|not bound|separate attachment)/gi },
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
      const cleaned = match.replace(/\s+/g, " ").trim();
      if (!references.includes(cleaned)) references.push(cleaned);
    }
  }

  if (!references.length) return null;

  const unmatched = references.filter((reference) => {
    const token = reference.toLowerCase().replace(/[^a-z0-9]+/g, "");
    return !uploaded.some((name) => name.replace(/[^a-z0-9]+/g, "").includes(token) || token.includes(name.replace(/[^a-z0-9]+/g, "").slice(0, 12)));
  });

  if (fileNames.length > 1 && unmatched.length === 0) return null;

  const shown = (fileNames.length === 1 ? references : unmatched).slice(0, 8);
  if (!shown.length) return null;

  return {
    title: "INCOMPLETE PACK — VERIFY MISSING DOCUMENTS",
    detail:
      fileNames.length === 1
        ? "This upload is a single PDF, but the extracted text refers to separate attachments. The assessment is incomplete until the addenda, volumes, annexures and returnable schedules are checked."
        : "The tender text refers to attachments whose file names were not among the uploaded PDFs. The assessment is incomplete. VERIFY AGAINST MISSING ADDENDUM BEFORE LODGEMENT.",
    references: shown,
  };
}
