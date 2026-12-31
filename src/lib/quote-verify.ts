import type { Citation, PageText } from "./types";

export type CitedClaim = {
  quote: string;
  file: string;
  page: number;
};

export function verifyQuote(pages: PageText[], claim: CitedClaim): Citation | null {
  const quote = claim.quote.replace(/\s+/g, " ").trim();
  if (quote.length < 12) return null;
  const page = pages.find(
    (item) => item.page === claim.page && (!claim.file || !item.fileName || item.fileName === claim.file),
  );
  if (!page) return null;
  const haystack = normalise(page.text);
  const needle = normalise(quote);
  if (!haystack.includes(needle) && !fuzzyContains(haystack, needle)) return null;
  const clause = clauseFromMatch(page.text, quote);
  return {
    page: page.page,
    clause,
    excerpt: quote.slice(0, 280),
    fileName: page.fileName ?? claim.file ?? null,
  };
}

function clauseFromMatch(pageText: string, quote: string): string | null {
  const index = normalise(pageText).indexOf(normalise(quote).slice(0, 40));
  const window = index >= 0 ? pageText.slice(Math.max(0, index - 80), index + quote.length + 40) : quote;
  return window.match(/\b(?:Clause|AD)\s*\d+(?:\.\d+)?/i)?.[0] ?? quote.match(/\b(?:Clause|AD)\s*\d+(?:\.\d+)?/i)?.[0] ?? null;
}

function fuzzyContains(haystack: string, needle: string): boolean {
  const tokens = needle.split(" ").filter((token) => token.length > 2);
  if (tokens.length < 4) return false;
  const hits = tokens.filter((token) => haystack.includes(token)).length;
  return hits / tokens.length >= 0.86;
}

function normalise(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}
