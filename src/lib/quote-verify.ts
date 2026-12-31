import type { Citation, PageText } from "./types";

export type CitedClaim = {
  quote: string;
  file: string;
  page: number;
  clause?: string | null;
};

export type QuoteVerification = {
  citation: Citation;
  relocated: boolean;
};

export function verifyQuote(pages: PageText[], claim: CitedClaim): Citation | null {
  return verifyQuoteDetailed(pages, claim)?.citation ?? null;
}

export function verifyQuoteDetailed(pages: PageText[], claim: CitedClaim): QuoteVerification | null {
  const quote = claim.quote.replace(/\s+/g, " ").trim();
  if (!quote) return null;
  const candidates = candidatePages(pages, claim);
  for (const page of candidates) {
    const match = locateQuote(page.text, quote);
    if (!match) continue;
    const clause = governingClause(page.text, match.index, claim.clause);
    return {
      relocated: page.page !== claim.page || !sameFile(page.fileName, claim.file),
      citation: {
        page: page.page,
        clause,
        excerpt: quote.slice(0, 280),
        fileName: page.fileName ?? claim.file ?? null,
      },
    };
  }
  return null;
}

export function clauseFromMatch(pageText: string, quote: string): string | null {
  const match = locateQuote(pageText, quote);
  return governingClause(pageText, match?.index ?? 0, null);
}

function candidatePages(pages: PageText[], claim: CitedClaim): PageText[] {
  const exact = pages.filter((item) => item.page === claim.page && sameFile(item.fileName, claim.file));
  const nearby = pages.filter(
    (item) =>
      sameFile(item.fileName, claim.file) &&
      Math.abs(item.page - claim.page) === 1 &&
      !exact.includes(item),
  );
  const sameName = pages.filter((item) => sameFile(item.fileName, claim.file) && !exact.includes(item) && !nearby.includes(item));
  return [...exact, ...nearby, ...sameName];
}

function locateQuote(pageText: string, quote: string): { index: number } | null {
  const haystack = normalise(pageText);
  const needle = normalise(quote);
  if (!needle) return null;
  const exact = haystack.indexOf(needle);
  if (exact >= 0) return { index: originalIndex(pageText, haystack, exact) };
  if (needle.length < 12 && needle.split(" ").length < 2) return null;
  const tokens = needle.split(" ").filter(Boolean);
  if (tokens.length < 2 && needle.length < 12) return null;
  const contiguous = contiguousTokenIndex(haystack, tokens);
  if (contiguous >= 0) return { index: originalIndex(pageText, haystack, contiguous) };
  return null;
}

function contiguousTokenIndex(haystack: string, tokens: string[]): number {
  if (!tokens.length) return -1;
  const hayTokens = haystack.split(" ").filter(Boolean);
  for (let start = 0; start <= hayTokens.length - tokens.length; start += 1) {
    if (tokens.every((token, offset) => hayTokens[start + offset] === token)) {
      return haystack.indexOf(tokens.join(" "));
    }
  }
  return -1;
}

function originalIndex(pageText: string, normalisedHaystack: string, normalisedIndex: number): number {
  const prefix = normalisedHaystack.slice(0, normalisedIndex);
  const targetTokens = prefix.split(" ").filter(Boolean).length;
  if (targetTokens <= 0) return 0;
  let seen = 0;
  const matcher = /[A-Za-z0-9]+/g;
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(pageText))) {
    if (seen === targetTokens) return match.index;
    seen += 1;
  }
  return Math.max(0, pageText.length - 1);
}

function governingClause(pageText: string, quoteIndex: number, claimed?: string | null): string | null {
  const before = pageText.slice(0, Math.max(0, quoteIndex));
  const heading = nearestHeading(before) ?? nearestHeading(pageText.slice(Math.max(0, quoteIndex - 240), quoteIndex + 80));
  if (claimed && heading && headingsMatch(claimed, heading)) return heading;
  if (claimed && quoteGovernedBy(pageText, quoteIndex, claimed)) return claimed;
  return heading;
}

function nearestHeading(text: string): string | null {
  const pattern =
    /(?:^|\n)\s*((?:Clause|Appendix|Annexure|Schedule|Table|Footnote|AD|Addendum)\s*[-.]?\s*[A-Z0-9]+(?:[.\-][A-Z0-9]+)*|[A-Z]{1,3}\d+(?:\.\d+)+|\d+(?:\.\d+){1,3})\b/gi;
  let last: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const value = match[1].replace(/\s+/g, " ").trim();
    if (isCrossReference(text, match.index, value)) continue;
    last = value;
  }
  return last;
}

function isCrossReference(text: string, index: number, value: string): boolean {
  const window = text.slice(Math.max(0, index - 24), index + value.length + 24).toLowerCase();
  return /\b(?:see|refer(?:s|red)? to|in accordance with|under)\b/.test(window);
}

function headingsMatch(left: string, right: string): boolean {
  return normalise(left) === normalise(right) || normalise(left).includes(normalise(right)) || normalise(right).includes(normalise(left));
}

function quoteGovernedBy(pageText: string, quoteIndex: number, claimed: string): boolean {
  const before = pageText.slice(0, quoteIndex);
  return normalise(before).includes(normalise(claimed)) || normalise(pageText.slice(quoteIndex, quoteIndex + 80)).includes(normalise(claimed));
}

function sameFile(pageFile: string | undefined, claimFile: string | undefined): boolean {
  if (!claimFile || !pageFile) return true;
  return normaliseFile(pageFile) === normaliseFile(claimFile);
}

function normaliseFile(value: string): string {
  return value.toLowerCase().replace(/\.[a-z0-9]+$/i, "").replace(/[^a-z0-9]+/g, "");
}

function normalise(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u2018\u2019\u201c\u201d]/g, "'")
    .replace(/[-–—]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
