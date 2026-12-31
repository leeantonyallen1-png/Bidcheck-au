import { extractText, getDocumentProxy } from "unpdf";
import type { PageText } from "./types";

const MAX_PAGES = 80;

export class PdfExtractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfExtractError";
  }
}

export function assertPdfBytes(bytes: Uint8Array): void {
  if (bytes.byteLength < 5) {
    throw new PdfExtractError("The file is too small to be a PDF.");
  }
  const header = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (header !== "%PDF") {
    throw new PdfExtractError("Upload a PDF file. Other file types are not accepted.");
  }
}

export async function extractPdfPages(bytes: Uint8Array, fileName?: string): Promise<PageText[]> {
  const copy = bytes.slice();
  assertPdfBytes(copy);
  const pdf = await getDocumentProxy(copy);
  if (pdf.numPages > MAX_PAGES) {
    throw new PdfExtractError(
      `This PDF has ${pdf.numPages} pages. BidCheck AU analyses documents up to ${MAX_PAGES} pages.`,
    );
  }
  const extracted = await extractText(pdf, { mergePages: false });
  const pages = Array.from({ length: pdf.numPages }, (_, index) => ({
    page: index + 1,
    text: normalisePageText(extracted.text[index] ?? ""),
    fileName,
  }));
  return pages.map((page) => ({
    ...page,
    readMethod: page.text.replace(/[^A-Za-z]/g, "").length >= 12 ? "text" : "unread",
  }));
}

export function usableTextLength(pages: PageText[]): number {
  return pages.reduce((sum, page) => sum + page.text.replace(/\s+/g, "").length, 0);
}

export function normalisePageText(text: string): string {
  return text
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function flattenPages(pages: PageText[]): string {
  return pages.map((page) => `--- Page ${page.page} ---\n${page.text}`).join("\n\n");
}
