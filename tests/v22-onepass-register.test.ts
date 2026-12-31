import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { analysePdfPack } from "../src/lib/analyse";
import { buildAction } from "../src/lib/build-action";
import { convertZonedTime, formatCutoff } from "../src/lib/format-datetime";
import { buildActionRegister } from "../src/lib/handoff-register";
import { prioritisedMatrixRows } from "../src/lib/handoff-exports";
import { setOnePassModelCaller } from "../src/lib/onepass-register";
import { outputGuardIssues } from "../src/lib/output-guard";
import { registerMode } from "../src/lib/register-mode";
import { DEFAULT_PROFILE } from "../src/lib/types";

async function pdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  lines.forEach((line, index) => page.drawText(line.slice(0, 110), { x: 28, y: 800 - index * 13, size: 9, font }));
  return doc.save();
}

const previousMode = process.env.REGISTER_MODE;

afterEach(() => {
  setOnePassModelCaller(null);
  if (previousMode === undefined) delete process.env.REGISTER_MODE;
  else process.env.REGISTER_MODE = previousMode;
});

describe("v22 one-pass register", () => {
  it("keeps the flag off by default and repairs double-prefixed fallback actions", async () => {
    delete process.env.REGISTER_MODE;
    assert.equal(registerMode(), "v21");
    assert.equal(buildAction({ requirement: "Submit Schedule 1", status: "required", category: "Returnable" }), "Sign and lodge Schedule 1 with the tender.");
    assert.equal(buildAction({ requirement: "Signed acknowledgement of every issued addendum", status: "required", category: "Returnable" }), "Sign and lodge acknowledgement of every issued addendum with the tender.");
    assert.deepEqual(outputGuardIssues("Sign and lodge Submit Schedule 1 with the tender."), ["two imperatives"]);
    assert.deepEqual(outputGuardIssues("Sign and lodge Complete and enclose the form."), ["two imperatives"]);
  });

  it("uses one mocked model call, validates quotes, and keeps a blocker required", async () => {
    process.env.REGISTER_MODE = "onepass";
    const pack = await pdf([
      "Schedule 2 Pricing Schedule must be submitted with the tender.",
      "The capability statement is desirable.",
      "Portal verification must be completed by 5:00 pm AWST on Friday 12 March 2027.",
      "Tenders close at 2:00 pm AWST on Thursday 18 March 2027.",
    ]);
    let calls = 0;
    setOnePassModelCaller(async () => {
      calls += 1;
      return {
        text: JSON.stringify({
          rows: [
            {
              id: "pricing",
              priority: 1,
              requirement: "Pricing Schedule",
              status: "Optional",
              evidenceQuote: "Schedule 2 Pricing Schedule must be submitted with the tender.",
              doc: "pack.pdf",
              page: 1,
              clause: "Schedule 2",
              action: "Sign and lodge the pricing schedule with the tender.",
              owner: "estimator",
              due: "2027-03-18 2:00 pm AWST",
            },
            {
              id: "capability",
              priority: 5,
              requirement: "Capability statement",
              status: "Optional",
              evidenceQuote: "The capability statement is desirable.",
              doc: "pack.pdf",
              page: 1,
              clause: "",
              action: "Include the capability statement only if the tenderer chooses to offer it.",
              owner: "estimator",
              due: "2027-03-18 2:00 pm AWST",
            },
            {
              id: "portal",
              priority: 2,
              requirement: "Portal verification",
              status: "Required",
              evidenceQuote: "This quote is not in the document.",
              doc: "pack.pdf",
              page: 1,
              clause: "",
              action: "Verify portal registration before 5:00 pm AWST on 12 March 2027.",
              owner: "admin",
              due: "2027-03-12 5:00 pm AWST",
            },
          ],
        }),
        usage: { model: "claude-sonnet-5-6", inputTokens: 1200, outputTokens: 400, estimatedCostUsd: 0.0096 },
      };
    });
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    assert.equal(calls, 1);
    assert.equal(report.registerMode, "onepass");
    const rows = buildActionRegister(report);
    assert.equal(rows.find((row) => /pricing/i.test(row.requirement))?.status, "required");
    assert.equal(rows.find((row) => /capability/i.test(row.requirement))?.status, "optional");
    const portal = rows.find((row) => /portal/i.test(row.requirement));
    assert.match(portal?.evidenceQuote ?? "", /Portal verification/);
    assert.match(portal?.due ?? "", /5:00 pm/);
    assert.match(portal?.due ?? "", /AWST/);
    const matrix = prioritisedMatrixRows(report).flat().join(" ");
    assert.match(matrix, /Pricing Schedule/i);
    assert.match(matrix, /required/);
    assert.match(report.reasons.join(" "), /Pricing Schedule|not met or not confirmed/);
    assert.equal(report.registerUsage?.mode, "onepass");
    assert.equal(report.registerUsage?.inputTokens, 1200);
  });

  it("falls back to the v21 register when the model JSON is invalid", async () => {
    process.env.REGISTER_MODE = "onepass";
    const pack = await pdf([
      "A signed Form of Tender must be submitted with the tender.",
      "Tenders close at 2:00 pm AWST on Thursday 18 March 2027.",
    ]);
    setOnePassModelCaller(async () => ({
      text: "not json",
      usage: { model: "claude-sonnet-5-6", inputTokens: 10, outputTokens: 4, estimatedCostUsd: 0.0001 },
    }));
    const report = await analysePdfPack({
      files: [{ bytes: pack, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: true,
    });
    assert.equal(report.registerMode, "v21");
    assert.ok(buildActionRegister(report).length > 0);
    assert.equal(report.actionRegister, undefined);
  });

  it("keeps missing-document actions, cutoff zones, due values and post-award rows consistent", async () => {
    assert.equal(convertZonedTime("12:00 pm", "AWST", "AEDT"), "3:00 pm");
    assert.equal(formatCutoff("12:00 pm", "AWST", "AEDT"), "12:00 pm AWST (3:00 pm AEDT)");
    const open = await pdf([
      "Questions close at 5:00 pm AWST on Friday 12 March 2027.",
      "Refer to the Geotech Report, which is not attached.",
      "Portal registration closes at 12:00 pm AWST on Friday 12 March 2027.",
      "The capability statement is desirable.",
      "The formal instrument of agreement is executed after award.",
      "Tenders close at 2:00 pm AEDT on Thursday 18 March 2027.",
    ]);
    const report = await analysePdfPack({
      files: [{ bytes: open, fileName: "pack.pdf" }],
      profile: { ...DEFAULT_PROFILE, assessmentDate: "2027-03-01" },
      source: "upload",
      includeLlm: false,
    });
    const rows = buildActionRegister(report);
    const missing = rows.find((row) => /geotech/i.test(row.requirement));
    if (missing) {
      assert.match(missing.action, /Request .+ from .+ before the questions deadline/i);
      assert.doesNotMatch(missing.action, /rely on the documents as they stand/i);
    }
    const portal = rows.find((row) => /portal/i.test(row.requirement));
    if (portal) {
      assert.ok(portal.priority <= 2);
      assert.match(portal.due, /AWST \(.*AEDT\)|12:00 pm AWST/);
    }
    for (const row of rows) {
      assert.doesNotMatch(row.due, /^(optional|required|conditional)\b/i);
      assert.ok(/post-award|n\/a|\d/i.test(row.due), row.due);
      if (/\b(?:desirable|optional|encouraged|preferred)\b/i.test(`${row.requirement} ${row.evidenceQuote}`) && !/\b(?:must|shall|mandatory)\b/i.test(row.evidenceQuote)) {
        assert.equal(row.status, "optional", row.requirement);
      }
    }
    const afterAward = rows.find((row) => /formal instrument|agreement/i.test(row.requirement));
    if (afterAward) {
      assert.equal(afterAward.category, "After award");
      assert.equal(afterAward.due, "Post-award");
      assert.notEqual(afterAward.status, "missing");
    }
  });
});
