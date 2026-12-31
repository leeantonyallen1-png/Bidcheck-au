import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extractImages, getDocumentProxy } from "unpdf";
import { normalisePageText } from "./pdf-extract";
import type { PageText } from "./types";

export type OcrResult = { text: string; confidence: number };

type OcrReader = (image: Uint8Array, page: PageText) => Promise<OcrResult | null>;

let reader: OcrReader | null = null;

export function setOcrReader(next: OcrReader | null): void {
  reader = next;
}

export function pageHasUsableText(page: PageText): boolean {
  return page.text.replace(/[^A-Za-z]/g, "").length >= 12;
}

export async function tesseractStatus(): Promise<{ available: boolean; version: string | null }> {
  try {
    const output = await execFile("tesseract", ["--version"]);
    const version = output.split("\n")[0]?.trim() || "tesseract";
    return { available: true, version };
  } catch {
    return { available: false, version: null };
  }
}

export async function ocrUnreadPages(bytes: Uint8Array, pages: PageText[]): Promise<PageText[]> {
  const unread = pages.filter((page) => !pageHasUsableText(page));
  const tagged = pages.map((page) => ({ ...page, readMethod: page.readMethod ?? (pageHasUsableText(page) ? "text" : "unread") }));
  if (!unread.length) return tagged;
  try {
    if (!reader && !(await tesseractStatus()).available) {
      return tagged.map((page) => (pageHasUsableText(page) ? page : { ...page, readMethod: "unread" as const, ocrConfidence: null }));
    }
    const pdf = await getDocumentProxy(bytes.slice());
    const next = [...tagged];
    const results = await Promise.all(unread.map(async (page) => ({ page, result: await readPage(pdf, page) })));
    for (const { page, result } of results) {
      const index = next.findIndex((item) => item.page === page.page && item.fileName === page.fileName);
      if (index < 0) continue;
      if (!result || result.text.replace(/[^A-Za-z]/g, "").length < 12 || result.confidence < 50) {
        next[index] = { ...next[index], readMethod: "unread", ocrConfidence: result ? confidenceLabel(result.confidence) : null };
        continue;
      }
      next[index] = {
        ...next[index],
        text: normalisePageText(`${result.text}\n[OCR ${confidenceLabel(result.confidence)} confidence]`),
        readMethod: "ocr",
        ocrConfidence: confidenceLabel(result.confidence),
      };
    }
    return next;
  } catch (error) {
    console.error("OCR fallback to unread", error instanceof Error ? error.message : "unknown error");
    return tagged.map((page) => (pageHasUsableText(page) ? { ...page, readMethod: page.readMethod ?? "text" } : { ...page, readMethod: "unread" as const }));
  }
}

async function readPage(pdf: Awaited<ReturnType<typeof getDocumentProxy>>, page: PageText): Promise<OcrResult | null> {
  if (reader) return reader(new Uint8Array(), page);
  try {
    const images = await extractImages(pdf, page.page, { format: "png" });
    const texts: string[] = [];
    const scores: number[] = [];
    for (const image of images) {
      const result = await runTesseract(image.data);
      if (!result) continue;
      texts.push(result.text);
      scores.push(result.confidence);
    }
    if (!texts.length) return null;
    return { text: texts.join("\n"), confidence: scores.reduce((sum, value) => sum + value, 0) / scores.length };
  } catch (error) {
    console.error("OCR page failed", page.page, error instanceof Error ? error.message : "unknown error");
    return null;
  }
}

async function runTesseract(image: Uint8Array): Promise<OcrResult | null> {
  const dir = await mkdtemp(join(tmpdir(), "bidcheck-ocr-"));
  const input = join(dir, "page.png");
  try {
    await writeFile(input, image);
    const output = await execFile("tesseract", [input, "stdout", "-l", "eng", "--psm", "6"]);
    const text = output.trim();
    if (!text) return null;
    const confidence = Math.min(99, 55 + Math.min(40, text.replace(/[^A-Za-z]/g, "").length / 4));
    return { text, confidence };
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function confidenceLabel(value: number): "high" | "medium" | "low" {
  if (value >= 80) return "high";
  if (value >= 50) return "medium";
  return "low";
}

function execFile(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr || `${command} exited ${code}`));
    });
  });
}
