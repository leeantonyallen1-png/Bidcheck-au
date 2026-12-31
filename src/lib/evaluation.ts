import { operativePages } from "./citations";
function addendumRank(fileName?: string | null, text?: string): number {
  const fromName = fileName?.match(/addend(?:um|a)[-_\s.]*(?:no\.?|number|#)?[-_\s.]*0*(\d+)/i);
  if (fromName) return Number(fromName[1]);
  const heading = (text ?? "").split("\n").slice(0, 8).join("\n").match(/addendum\s*(?:no\.?|number|#)?\s*0*(\d+)/i);
  return heading ? Number(heading[1]) : 0;
}
import type { Citation, PageText } from "./types";

export type EvaluationCriterion = {
  id: string;
  criterion: string;
  weighting: string;
  citation: Citation;
  supersededBy?: string | null;
};

export function extractEvaluationCriteria(pages: PageText[]): EvaluationCriterion[] {
  const found = new Map<string, EvaluationCriterion>();
  const ranked = [...operativePages(pages)].sort(
    (a, b) => addendumRank(a.fileName, a.text) - addendumRank(b.fileName, b.text),
  );

  for (const page of ranked) {
    const rank = addendumRank(page.fileName, page.text);
    const lines = page.text.split("\n").map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      const next = lines[lines.indexOf(line) + 1] ?? "";
      const match =
        line.match(/^(.{3,70}?)\s*(?:[-–—:|]\s*|\s{2,})(\d{1,3})\s*%/) ??
        line.match(/\b([A-Za-z][A-Za-z0-9 /&'-]{2,50})\s+(?:weighting|weighted)\s+(?:of\s+|to\s+|is\s+)?(\d{1,3})\s*%/i) ??
        line.match(/\bweighting for ([A-Za-z][A-Za-z0-9 /&'-]{2,40}) is (?:amended to |changed to )?(\d{1,3})\s*%/i) ??
        line.match(/\b([A-Za-z][A-Za-z0-9 /&'-]{1,30}?)\s+weighting is (?:amended|changed|revised) to (\d{1,3})\s*%/i) ??
        line.match(/^([A-Za-z][A-Za-z0-9 /&'-]{2,50})\s+(\d{1,3})\s*%$/) ??
        (/^\d{1,3}\s*%$/.test(next) ? line.match(/^([A-Za-z][A-Za-z0-9 /&'-]{2,50})$/) && [line, line, next.replace(/\D/g, "")] : null) ??
        line.match(/\b([A-Za-z][A-Za-z0-9 /&'-]{2,40})\s+(?:weighting\s+)?(?:is\s+)?(?:amended|changed|revised)\s+to\s+(\d{1,3})\s*%/i);
      if (!match) continue;
      if (/gst|retention|liquidated|insurance|million/i.test(line)) continue;
      const criterion = match[1].replace(/\s+/g, " ").trim();
      const key = criterion.toLowerCase().replace(/[^a-z0-9]+/g, " ");
      const previous = found.get(key);
      found.set(key, {
        id: `eval-${key.replace(/\s+/g, "-").slice(0, 32)}`,
        criterion,
        weighting: `${match[2]}%`,
        citation: {
          page: page.page,
          clause: null,
          excerpt: line.slice(0, 220),
          fileName: page.fileName ?? null,
        },
        supersededBy: previous && rank > 0 ? `Addendum ${rank}` : previous?.supersededBy ?? null,
      });
    }
  }

  return [...found.values()].slice(0, 16);
}
