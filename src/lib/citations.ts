import type { Citation, PageText } from "./types";

export function excerptAround(text: string, index: number, radius = 140): string {
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + radius);
  return text.slice(start, end).replace(/\s+/g, " ").trim();
}

export function sentenceAround(text: string, index: number): string {
  const leftBreak = Math.max(text.lastIndexOf("\n", index), text.lastIndexOf(". ", index));
  const start = leftBreak >= 0 ? leftBreak + 1 : 0;
  const rightDot = text.indexOf(". ", index);
  const rightNl = text.indexOf("\n", index);
  const ends = [rightDot, rightNl].filter((value) => value >= 0);
  const end = ends.length ? Math.min(...ends) + 1 : Math.min(text.length, index + 180);
  const sentence = text.slice(start, end).replace(/\s+/g, " ").trim();
  return sentence || excerptAround(text, index);
}

export function isTocPage(text: string): boolean {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (/^(table of contents|contents)\b/im.test(text)) return true;
  const dotted = lines.filter((line) => /\.{4,}/.test(line) && /\d+\s*$/.test(line)).length;
  if (dotted >= 4) return true;
  const indexed = lines.filter((line) => /^\d+(?:\.\d+)*\s+\S.{6,}\s+\d{1,3}$/.test(line)).length;
  return indexed >= 6;
}

export function operativePages(pages: PageText[]): PageText[] {
  const operative = pages.filter((page) => !isTocPage(page.text));
  return operative.length ? operative : pages;
}

export function clauseNear(text: string, index: number): string | null {
  const lineStart = text.lastIndexOf("\n", index) + 1;
  const sameLine = text.slice(lineStart, index).match(/Clause\s+\d+(?:\.\d+)?(?:\s*\([a-z0-9]+\))?/i);
  if (sameLine) return sameLine[0];
  const prevLineStart = text.lastIndexOf("\n", Math.max(0, lineStart - 2)) + 1;
  const prevLine = text.slice(prevLineStart, lineStart).trim();
  const prevClause = prevLine.match(/^Clause\s+\d+(?:\.\d+)?/i);
  if (prevClause) return prevClause[0];
  const ahead = text.slice(index, index + 240);
  const nextLabel = ahead.search(/\n[A-Z][^\n]{8,80}:/);
  const window = nextLabel > 12 ? ahead.slice(0, nextLabel) : ahead;
  const after = window.match(/\(Clause\s+[^)]+\)/i) ?? window.match(/\bClause\s+\d+(?:\.\d+)?/i);
  return after ? after[0].replace(/[()]/g, "") : null;
}

export function findCitation(
  pages: PageText[],
  patterns: RegExp[],
  clauseHint?: RegExp,
  options?: { skipToc?: boolean },
): Citation | null {
  const searchPages = options?.skipToc === false ? pages : operativePages(pages);
  for (const page of searchPages) {
    for (const pattern of patterns) {
      const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
      const re = new RegExp(pattern.source, flags);
      const match = re.exec(page.text);
      if (!match || match.index === undefined) continue;
      const hinted = clauseHint
        ? page.text.slice(Math.max(0, match.index - 40), match.index + 180).match(clauseHint)
        : null;
      return {
        page: page.page,
        clause: hinted?.[0] ?? clauseNear(page.text, match.index),
        excerpt: paragraphAround(page.text, match.index),
        fileName: page.fileName ?? null,
      };
    }
  }
  return null;
}

export function findAllCitations(
  pages: PageText[],
  pattern: RegExp,
  options?: { skipToc?: boolean },
): Array<Citation & { index: number; pageText: string }> {
  const found: Array<Citation & { index: number; pageText: string }> = [];
  const searchPages = options?.skipToc === false ? pages : operativePages(pages);
  for (const page of searchPages) {
    const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
    const re = new RegExp(pattern.source, flags);
    let match: RegExpExecArray | null;
    while ((match = re.exec(page.text))) {
      const index = match.index ?? 0;
      found.push({
        page: page.page,
        clause: clauseNear(page.text, index),
        excerpt: paragraphAround(page.text, index),
        fileName: page.fileName ?? null,
        index,
        pageText: page.text,
      });
      if (found.length >= 40) return found;
    }
  }
  return found;
}

export function pageContains(pages: PageText[], pattern: RegExp): boolean {
  return pages.some((page) => pattern.test(page.text));
}

export function fullText(pages: PageText[]): string {
  return pages.map((page) => page.text).join("\n");
}

export function paragraphAround(text: string, index: number, max = 2400): string {
  let start = text.lastIndexOf("\n", index);
  start = start >= 0 ? start + 1 : 0;
  let end = index;
  while (end < text.length && end - start < max) {
    const nextNl = text.indexOf("\n", end + 1);
    if (nextNl < 0) {
      end = text.length;
      break;
    }
    const nextLineEnd = text.indexOf("\n", nextNl + 1);
    const nextLine = text.slice(nextNl + 1, nextLineEnd === -1 ? text.length : nextLineEnd);
    const currentLine = text.slice(start, nextNl).trim();
    if (
      /^\s*(?:[•\-]|\d+\.|Clause\s+\d|Schedule\s+[A-Z0-9])/i.test(nextLine) ||
      nextLine.trim() === "" ||
      (/[.!?]$/.test(currentLine) && /^[A-Z]/.test(nextLine.trim()))
    ) {
      end = nextNl;
      break;
    }
    end = nextNl;
  }
  const block = text.slice(start, Math.min(text.length, Math.max(end, index + 80))).replace(/\s+/g, " ").trim();
  return block || excerptAround(text, index);
}

export function sentenceFor(pages: PageText[], pattern: RegExp): string | null {
  for (const page of operativePages(pages)) {
    const match = pattern.exec(page.text);
    if (match?.index !== undefined) return sentenceAround(page.text, match.index);
  }
  return null;
}

export function annexureWindow(text: string, index: number): string {
  return text.slice(index, Math.min(text.length, index + 260)).replace(/\s+/g, " ").trim();
}

export function isInactiveAnnexureValue(window: string): boolean {
  const value = window
    .replace(/^[^:]{0,80}:/, "")
    .replace(/\(Clause\s+[^)]+\)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/\$\s?\d|\d+(?:\.\d+)?\s*%|\d+\s*(?:million|weeks?|months?|days?)/i.test(value.slice(0, 80))) {
    return false;
  }
  return /^(?:not applicable|n\/a|nil)\b/i.test(value) || /\b(?:not applicable|n\/a)\b/i.test(value.slice(0, 90));
}
