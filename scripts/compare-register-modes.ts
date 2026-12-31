import { readFile } from "node:fs/promises";
import path from "node:path";
import { analysePdfPack } from "../src/lib/analyse";
import { CHALLENGE_PACKS } from "../src/lib/challenge-catalog";
import { buildActionRegister } from "../src/lib/handoff-register";
import { buildSamplePdf } from "../src/lib/sample-pdf";
import { SAMPLE_FILE_NAME } from "../src/lib/sample-rft";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function fixtures() {
  const packs = [{ name: "sample", files: [{ bytes: await buildSamplePdf(), fileName: SAMPLE_FILE_NAME }] }];
  for (const pack of CHALLENGE_PACKS) {
    const files = [];
    for (const document of pack.documents) {
      const bytes = new Uint8Array(await readFile(path.join(process.cwd(), "public", "challenge-packs", pack.id, document.fileName)));
      files.push({ bytes, fileName: document.fileName });
    }
    packs.push({ name: pack.id, files });
  }
  return packs;
}

async function run(mode: "v21" | "onepass") {
  process.env.REGISTER_MODE = mode === "onepass" ? "onepass" : "";
  for (const pack of await fixtures()) {
    const started = Date.now();
    const report = await analysePdfPack({
      files: pack.files,
      profile: DEFAULT_PROFILE,
      source: "upload",
      includeLlm: true,
    });
    console.log(JSON.stringify({
      fixture: pack.name,
      mode: report.registerMode ?? mode,
      rows: buildActionRegister(report).length,
      inputTokens: report.registerUsage?.inputTokens ?? 0,
      outputTokens: report.registerUsage?.outputTokens ?? 0,
      estimatedCostUsd: report.registerUsage?.estimatedCostUsd ?? 0,
      modelMs: report.registerUsage?.modelMs ?? 0,
      elapsedMs: Date.now() - started,
    }));
  }
}

async function main() {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) {
    console.log("ANTHROPIC_API_KEY is not set. Skipping live model comparison.");
    return;
  }
  const previous = process.env.REGISTER_MODE;
  try {
    await run("v21");
    await run("onepass");
  } finally {
    if (previous === undefined) delete process.env.REGISTER_MODE;
    else process.env.REGISTER_MODE = previous;
  }
}

void main();
