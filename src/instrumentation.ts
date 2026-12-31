export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { tesseractStatus } = await import("./lib/ocr");
  const status = await tesseractStatus();
  console.info(`OCR tesseract ${status.available ? `available ${status.version ?? ""}`.trim() : "missing"}`);
}
