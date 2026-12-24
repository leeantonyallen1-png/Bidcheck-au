import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { SAMPLE_PAGES, type SampleBlock } from "./sample-rft";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 52;

export async function buildSamplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.TimesRoman);
  const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await doc.embedFont(StandardFonts.Helvetica);

  SAMPLE_PAGES.forEach((pageDef, index) => {
    const page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    page.drawRectangle({
      x: 0,
      y: PAGE_HEIGHT - 36,
      width: PAGE_WIDTH,
      height: 36,
      color: rgb(0.11, 0.14, 0.18),
    });
    page.drawText("CITY OF WATTLEBANK  ·  REQUEST FOR TENDER  ·  RFT 2026/14", {
      x: MARGIN,
      y: PAGE_HEIGHT - 23,
      size: 8,
      font: sans,
      color: rgb(0.93, 0.86, 0.7),
    });

    let y = PAGE_HEIGHT - 64;
    for (const block of pageDef.blocks) {
      y = drawBlock(page, block, y, regular, bold);
      if (y < 72) break;
    }

    page.drawText(`Sample training RFT  ·  Page ${index + 1} of ${SAMPLE_PAGES.length}  ·  Not a live tender`, {
      x: MARGIN,
      y: 32,
      size: 8,
      font: sans,
      color: rgb(0.35, 0.38, 0.42),
    });
  });

  return doc.save();
}

function drawBlock(
  page: ReturnType<PDFDocument["addPage"]>,
  block: SampleBlock,
  y: number,
  regular: Awaited<ReturnType<PDFDocument["embedFont"]>>,
  bold: Awaited<ReturnType<PDFDocument["embedFont"]>>,
): number {
  const maxWidth = PAGE_WIDTH - MARGIN * 2;
  if (block.kind === "kicker") {
    page.drawText(block.text, { x: MARGIN, y, size: 9, font: bold, color: rgb(0.55, 0.38, 0.12) });
    return y - 22;
  }
  if (block.kind === "title") {
    const lines = wrap(block.text, bold, 16, maxWidth);
    for (const line of lines) {
      page.drawText(line, { x: MARGIN, y, size: 16, font: bold, color: rgb(0.1, 0.12, 0.16) });
      y -= 20;
    }
    return y - 8;
  }
  if (block.kind === "heading") {
    page.drawText(block.text, { x: MARGIN, y, size: 13, font: bold, color: rgb(0.12, 0.16, 0.22) });
    return y - 22;
  }
  if (block.kind === "meta") {
    const lines = wrap(block.text, regular, 10, maxWidth);
    for (const line of lines) {
      page.drawText(line, { x: MARGIN, y, size: 10, font: regular, color: rgb(0.25, 0.28, 0.32) });
      y -= 14;
    }
    return y - 8;
  }
  const prefix = block.kind === "bullet" ? "•  " : "";
  const font = regular;
  const size = 11;
  const lines = wrap(prefix + block.text, font, size, maxWidth);
  for (const line of lines) {
    page.drawText(line, { x: MARGIN, y, size, font, color: rgb(0.12, 0.13, 0.15) });
    y -= 15;
  }
  return y - (block.kind === "bullet" ? 4 : 10);
}

function wrap(
  text: string,
  font: Awaited<ReturnType<PDFDocument["embedFont"]>>,
  size: number,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}
