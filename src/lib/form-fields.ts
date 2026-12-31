import type { Citation, ComplianceItem, PageText } from "./types";

const FIELD_LINE =
  /(?:^|\n)\s*(?:\d+(?:\.\d+)*\s+)?([A-Z][A-Za-z0-9'’\/&() -]{2,40})\s*[:：]\s*(?:_{3,}|\.{4,}|\[\s*\]|\$\s*_{2,}|\[\s{2,}\]|to be completed|insert)\b/g;

export function extractBlankFormFields(pages: PageText[]): ComplianceItem[] {
  const items: ComplianceItem[] = [];
  for (const page of pages) {
    if (!/form of tender|returnable|tender form|schedule|must complete|complete and return/i.test(page.text)) continue;
    const form = page.text.match(/\b(?:Form of Tender|Tender Form|Returnable Schedule|Pricing Schedule|Schedule\s+[A-Z0-9]+)\b/i)?.[0] ?? "the required form";
    let match: RegExpExecArray | null;
    const pattern = new RegExp(FIELD_LINE.source, "g");
    while ((match = pattern.exec(page.text))) {
      const field = match[1].replace(/\s+/g, " ").trim();
      if (/^(page|clause|date|note)$/i.test(field)) continue;
      const citation: Citation = {
        page: page.page,
        clause: form,
        excerpt: match[0].replace(/\s+/g, " ").trim(),
        fileName: page.fileName ?? null,
      };
      items.push({
        id: `field-${items.length + 1}`,
        requirement: `Complete the ${field} field on ${form}`,
        category: "Returnable form",
        findingClass: "hard_blocker",
        status: "check",
        detail: `Complete the ${field} field on ${form} before lodgement.`,
        citation,
      });
    }
  }
  return items.slice(0, 20);
}
