import { clauseFromMatch } from "./quote-verify";
import type { AnalysisReport, Citation, PageText } from "./types";

export function repairReportCitations(report: AnalysisReport, pages: PageText[]): AnalysisReport {
  const fix = (citation: Citation | null, finding: string): Citation | null => {
    if (!citation) return citation;
    const page = pages.find((item) => item.page === citation.page && (!citation.fileName || item.fileName === citation.fileName)) ?? pages.find((item) => item.page === citation.page);
    if (!page) return citation;
    let clause = citation.clause;
    const footnote = footnoteLabel(page.text, citation.excerpt);
    const appendix = appendixLabel(page.text, citation.excerpt);
    if (footnote) clause = footnote;
    else if (appendix) clause = appendix;
    else if (/^addendum\b/i.test(clause ?? "") || (citation.page === 1 && (!clause || /^\(?[a-z]\)$/i.test(clause) || /closing time|extended to|form of tender must be lodged/i.test(clause ?? "")))) {
      if (/cover|invitation|request for tender|tenders close/i.test(`${page.text.slice(0, 400)} ${citation.excerpt}`)) clause = "Cover page";
    }
    if (/lodg|email|portal|submit/i.test(finding) && clause && /closing time|extended to|revised closing/i.test(`${clause} ${citation.excerpt}`) && !/lodg|email|portal/i.test(citation.excerpt)) {
      const operative = findOperativeClause(pages, /lodg|by email|portal/i);
      if (operative) return operative;
    }
    if (clause && /^\(?[a-z]\)$/i.test(clause)) {
      const enclosing = clauseFromMatch(page.text, citation.excerpt);
      if (enclosing && !/^\(?[a-z]\)$/i.test(enclosing)) clause = enclosing;
    }
    const amending = amendingClause(pages, finding);
    if (amending && clause && !clause.includes(amending)) clause = `${clause}; amended by ${amending}`;
    if (clause && !/^(cover page|footnote|appendix|annexure|attachment)\b/i.test(clause) && !citation.excerpt.toLowerCase().includes(clause.toLowerCase()) && !page.text.toLowerCase().includes(clause.toLowerCase())) {
      clause = null;
    }
    if (!clause || /^(cover page|contents|index)$/i.test(clause) || citation.page === 1 && /contents|index/i.test(page.text.slice(0, 80))) {
      const body = bodyObligation(pages, finding, citation.excerpt);
      if (body) return body;
    }
    return { ...citation, clause };
  };

  report.compliance = report.compliance.map((item) => ({ ...item, citation: fix(item.citation, `${item.requirement} ${item.detail}`) }));
  report.redFlags = report.redFlags.map((flag) => ({ ...flag, citation: fix(flag.citation, `${flag.title} ${flag.detail}`) }));
  report.schedules = report.schedules.map((item) => ({ ...item, citation: fix(item.citation, item.name) }));
  report.dates = report.dates.map((item) => ({ ...item, citation: fix(item.citation, `${item.label} ${item.value}`) }));
  return report;
}

function footnoteLabel(pageText: string, excerpt: string): string | null {
  const index = pageText.toLowerCase().indexOf(excerpt.slice(0, 24).toLowerCase());
  if (index < 0) return null;
  const window = pageText.slice(Math.max(0, index - 80), index + excerpt.length);
  const note = window.match(/\b(?:footnote|note)\s*(\d+)\b/i) ?? window.match(/\[\s*(\d+)\s*\]/);
  return note ? `Footnote ${note[1]}` : null;
}

function appendixLabel(pageText: string, excerpt: string): string | null {
  const index = pageText.toLowerCase().indexOf(excerpt.slice(0, 24).toLowerCase());
  if (index < 0) return null;
  const before = pageText.slice(0, index);
  const heading = [...before.matchAll(/\b((?:Appendix|Annexure|Attachment)\s+[A-Z0-9]+)\b/gi)].at(-1);
  return heading?.[1] ?? null;
}

function findOperativeClause(pages: PageText[], pattern: RegExp): Citation | null {
  for (const page of pages) {
    const match = pattern.exec(page.text);
    if (!match || match.index === undefined) continue;
    const excerpt = page.text.slice(Math.max(0, match.index - 20), match.index + 140).replace(/\s+/g, " ").trim();
    return {
      page: page.page,
      clause: clauseFromMatch(page.text, excerpt) ?? "Lodgement",
      excerpt,
      fileName: page.fileName ?? null,
    };
  }
  return null;
}

function bodyObligation(pages: PageText[], finding: string, excerpt: string): Citation | null {
  const tokens = finding.toLowerCase().match(/[a-z]{4,}/g)?.filter((token) => !/^(signed|form|tender|must|with|submit)$/.test(token)).slice(0, 3) ?? [];
  const needle = tokens.length ? tokens : excerpt.toLowerCase().match(/[a-z]{5,}/g)?.slice(0, 2) ?? [];
  if (!needle.length) return null;
  for (const page of pages) {
    const chunks = page.text.split(/\n|(?<=\.)\s+/);
    for (const sentence of chunks) {
      const lower = sentence.toLowerCase();
      if (!needle.some((token) => lower.includes(token))) continue;
      if (!/\b(?:must|shall|required)\b/i.test(sentence)) continue;
      if (/^\s*(contents|index)\b/i.test(sentence) && !/\bmust\b/i.test(sentence)) continue;
      const clause = sentence.match(/\bclause\s+\d+(?:\.\d+)+\b/i)?.[0] ?? clauseFromMatch(page.text, sentence) ?? sentence.match(/\b\d+(?:\.\d+)+\b/)?.[0] ?? null;
      if (!clause || /cover page|contents|index/i.test(clause)) continue;
      return { page: page.page, clause, excerpt: sentence.replace(/\s+/g, " ").trim(), fileName: page.fileName ?? null };
    }
  }
  return null;
}

function amendingClause(pages: PageText[], finding: string): string | null {
  const token = finding.split(/\s+/).slice(0, 3).join(" ");
  if (token.length < 6) return null;
  for (const page of pages) {
    if (!/addendum/i.test(`${page.fileName ?? ""} ${page.text.slice(0, 80)}`)) continue;
    if (!page.text.toLowerCase().includes(token.toLowerCase().slice(0, 12))) continue;
    const clause = page.text.match(/\b(?:clause|item)\s+\d+(?:\.\d+)*/i)?.[0];
    const addendum = `${page.fileName ?? ""} ${page.text}`.match(/addendum\s*(?:no\.?)?\s*(\d+)/i)?.[1];
    if (addendum) return clause ? `Addendum ${addendum} ${clause}` : `Addendum ${addendum}`;
  }
  return null;
}
