import { addendumNumber } from "./parser";
import type { PageText, RedFlag } from "./types";

type TermHit = {
  rank: number;
  text: string;
  withdrawn: boolean;
  page: PageText;
};

export function resolveCommercialAddendumChain(flags: RedFlag[], pages: PageText[]): RedFlag[] {
  return flags.map((flag) => {
    if (!/liquidated damages|retention|payment terms|defects liability/i.test(flag.title)) return flag;
    const hits = commercialHits(pages, flag.title);
    if (hits.length < 2) return flag;
    const ordered = [...hits].sort((left, right) => left.rank - right.rank);
    let effective = ordered[0];
    let withdrawnNote = "";
    for (const hit of ordered.slice(1)) {
      if (hit.withdrawn) {
        withdrawnNote = ` Addendum ${hit.rank} withdrew the intervening change, so the earlier term applies again.`;
        const withdrawnChange = ordered.filter((item) => item.rank > 0 && item.rank < hit.rank && !item.withdrawn).at(-1);
        const restored = ordered.filter((item) => item.rank < (withdrawnChange?.rank ?? hit.rank) && !item.withdrawn).at(-1) ?? ordered[0];
        effective = restored;
        continue;
      }
      effective = hit;
      withdrawnNote = "";
    }
    if (!withdrawnNote && effective.rank === 0) return flag;
    return {
      ...flag,
      detail: `${effective.text.replace(/\s+/g, " ").trim()}${withdrawnNote}`.trim(),
      citation: {
        page: effective.page.page,
        clause: flag.citation?.clause ?? null,
        excerpt: effective.text.replace(/\s+/g, " ").trim().slice(0, 220),
        fileName: effective.page.fileName ?? null,
      },
    };
  });
}

function commercialHits(pages: PageText[], title: string): TermHit[] {
  const pattern = /liquidated damages/i.test(title)
    ? /liquidated damages[^.\n]{0,120}/i
    : /retention/i.test(title)
      ? /retention[^.\n]{0,120}/i
      : /payment terms/i.test(title)
        ? /payment terms[^.\n]{0,120}/i
        : /defects liability[^.\n]{0,120}/i;
  const hits: TermHit[] = [];
  for (const page of pages) {
    const match = page.text.match(pattern);
    if (!match) continue;
    const withdrawn = /\b(?:no longer applies|withdrawn|reinstat|restored|previous (?:rate|term) applies)\b/i.test(page.text);
    hits.push({
      rank: addendumNumber(page.fileName, page.text),
      text: match[0],
      withdrawn,
      page,
    });
  }
  return hits;
}
