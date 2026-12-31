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
  const index = clauseIndex(pageText);
  const enclosing = innermostClause(index, quoteIndex);
  if (claimed) {
    const claimedHit = index.find((entry) => headingsMatch(claimed, entry.label) && entry.offset <= quoteIndex && quoteIndex < entry.end);
    if (claimedHit) return formatClause(claimedHit, index);
  }
  if (enclosing) return formatClause(enclosing, index);
  const cover = pageText.slice(0, 240).match(/\b(?:Form of Tender|Returnable Schedule|Cover|Invitation to Tender)[^\n]{0,40}/i)?.[0];
  return cover?.trim() ?? null;
}

function innermostClause(index: ClauseHit[], quoteIndex: number): ClauseHit | null {
  const containing = index.filter((entry) => entry.offset <= quoteIndex && quoteIndex < entry.end);
  return containing.sort((a, b) => b.offset - a.offset)[0] ?? index.filter((entry) => entry.offset <= quoteIndex).at(-1) ?? null;
}

type ClauseHit = { label: string; offset: number; end: number; parent: string | null };

function clauseIndex(pageText: string): ClauseHit[] {
  if (/^\s*(?:contents|table of contents)\b/i.test(pageText.slice(0, 80))) return [];
  const pattern =
    /(?:^|\n)\s*((?:Clause|Appendix|Annexure|Schedule|Table|Footnote|Note|Addendum|Form)\s+[A-Z0-9]+(?:[.\-][A-Z0-9]+)*|(?:AD)[-.\s]?\d+(?:\.\d+)*|[A-Z]\d+(?:\.\d+)*|\d+(?:\.\d+){1,3}|\[\d+\]|\*\d+)(?=\s|[.:)\-]|$)/gi;
  const hits: ClauseHit[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(pageText))) {
    const label = match[1].replace(/\s+/g, " ").trim();
    if (!isClauseIdentifier(label)) continue;
    if (isCrossReference(pageText, match.index, label)) continue;
    if (isContentsLine(pageText, match.index)) continue;
    const parentHit = [...hits].reverse().find((entry) => isParentHeading(entry.label) && entry.offset < match!.index);
    hits.push({ label, offset: match.index, end: pageText.length, parent: parentHit?.label ?? null });
  }
  for (let i = 0; i < hits.length; i += 1) {
    hits[i].end = hits[i + 1]?.offset ?? pageText.length;
  }
  return hits;
}

function isContentsLine(text: string, index: number): boolean {
  const lineStart = text.lastIndexOf("\n", index) + 1;
  const line = text.slice(lineStart, text.indexOf("\n", index) >= 0 ? text.indexOf("\n", index) : text.length);
  return /\.{3,}\s*\d+\s*$/.test(line) || /\bcontents\b/i.test(line);
}

function isClauseIdentifier(label: string): boolean {
  if (/^(?:the|and|for|with|from|this|that|see|under)$/i.test(label)) return false;
  return /(?:\d|[A-Z]\d|Appendix|Annexure|Schedule|Table|Footnote|Addendum|Clause|AD)/i.test(label);
}

function isParentHeading(label: string): boolean {
  return /^(?:Appendix|Annexure|Schedule|Table|Addendum)\b/i.test(label);
}

function formatClause(hit: ClauseHit, index: ClauseHit[]): string {
  if (hit.parent && !isParentHeading(hit.label) && index.some((entry) => entry.label === hit.parent)) {
    return `${hit.parent} · ${hit.label}`;
  }
  return hit.label;
}

function isCrossReference(text: string, index: number, value: string): boolean {
  const lineStart = text.lastIndexOf("\n", index) + 1;
  const line = text.slice(lineStart, text.indexOf("\n", index) >= 0 ? text.indexOf("\n", index) : text.length);
  const before = text.slice(Math.max(0, index - 40), index).toLowerCase();
  if (/\b(?:see|refer(?:s|red)? to|in accordance with|under)\b/.test(before)) return true;
  if (/^\s*(?:see|refer(?:s|red)? to|in accordance with)\b/i.test(line) && line.toLowerCase().includes(value.toLowerCase())) return true;
  return false;
}

function headingsMatch(left: string, right: string): boolean {
  return normalise(left) === normalise(right) || normalise(left).includes(normalise(right)) || normalise(right).includes(normalise(left));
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
