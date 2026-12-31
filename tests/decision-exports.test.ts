import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { analyseChallengePack, CHALLENGE_PRESETS } from "../src/lib/challenge-packs";
import { buildDecisionBrief } from "../src/lib/decision-brief";
import {
  actionChecklistRows,
  buildHandoffPdf,
  commercialRiskRows,
  handoffCalendar,
  matrixXlsx,
  prioritisedMatrixRows,
  rowsToCsv,
} from "../src/lib/handoff-exports";
import { DEFAULT_PROFILE, FICTIONAL_SAMPLE_LABEL } from "../src/lib/types";

describe("Decision-ready result and exports", () => {
  it("separates mandatory, pre-award, missing and commercial sections", async () => {
    const report = await analyseChallengePack("industrial-maintenance", DEFAULT_PROFILE);
    const brief = buildDecisionBrief(report);
    assert.ok(brief.mandatory.length > 0);
    assert.ok(brief.preAward.length > 0);
    assert.ok(brief.missing.some((item) => /Attachment C/i.test(item.detail)));
    assert.ok(brief.commercial.length > 0);
    assert.notEqual(brief.verdict, "GO");
    assert.match(brief.confidence.ocr, /never scored as a pass/);
    assert.ok(brief.confidence.portalChecks.length > 0);
  });

  it("never lets missing information produce a clean GO", async () => {
    const covered = CHALLENGE_PRESETS.find((item) => item.id === "covered")!.profile;
    const report = await analyseChallengePack("industrial-maintenance", covered);
    const brief = buildDecisionBrief(report);
    assert.notEqual(report.verdict, "GO");
    assert.notEqual(brief.verdict, "GO");
    assert.ok(brief.missing.length > 0);
  });

  it("builds labelled challenge exports an estimator can hand on", async () => {
    const report = await analyseChallengePack("civil-infrastructure", DEFAULT_PROFILE);
    const csv = rowsToCsv(prioritisedMatrixRows(report));
    const actions = rowsToCsv(actionChecklistRows(report));
    const risks = rowsToCsv(commercialRiskRows(report));
    const xlsx = matrixXlsx(report);
    const pdf = await buildHandoffPdf(report);
    const ics = handoffCalendar(report);
    assert.match(csv, /Mandatory Submission Requirements|Requirement/);
    assert.match(csv, /FICTIONAL SAMPLE/);
    assert.match(actions, /Owner/);
    assert.match(actions, /Due date/);
    assert.match(risks, /Liquidated damages/);
    assert.equal(String.fromCharCode(xlsx[0], xlsx[1]), "PK");
    assert.equal(String.fromCharCode(pdf[0], pdf[1], pdf[2], pdf[3]), "%PDF");
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, new RegExp(FICTIONAL_SAMPLE_LABEL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  });
});
