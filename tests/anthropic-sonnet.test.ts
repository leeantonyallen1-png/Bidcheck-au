import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildAnthropicRequest,
  extractAnthropicText,
  stripJsonFences,
} from "../src/lib/llm";

describe("Claude Sonnet 5.6 Anthropic request", () => {
  it("builds a Sonnet 5.6 payload without sampling, prefill, or legacy thinking params", () => {
    const previous = process.env.ANTHROPIC_MODEL;
    delete process.env.ANTHROPIC_MODEL;
    const payload = buildAnthropicRequest("Return JSON only.");
    if (previous === undefined) delete process.env.ANTHROPIC_MODEL;
    else process.env.ANTHROPIC_MODEL = previous;

    const encoded = JSON.stringify(payload);
    assert.equal(payload.model, "claude-sonnet-5-6");
    assert.ok(payload.max_tokens >= 4096);
    assert.equal(payload.messages.length, 1);
    assert.equal(payload.messages[0]?.role, "user");
    assert.equal("temperature" in payload, false);
    assert.equal("top_p" in payload, false);
    assert.equal("top_k" in payload, false);
    assert.equal("thinking" in payload, false);
    assert.equal(encoded.includes("temperature"), false);
    assert.equal(encoded.includes("top_p"), false);
    assert.equal(encoded.includes("top_k"), false);
    assert.equal(encoded.includes("budget_tokens"), false);
    assert.equal(encoded.includes("assistant"), false);
  });

  it("extracts JSON from a response that starts with a thinking block", () => {
    const text = extractAnthropicText([
      { type: "thinking", thinking: "Check the closing date before writing the brief." },
      {
        type: "text",
        text: "```json\n{\"summary\":\"CONDITIONAL pending insurance checks.\",\"clarificationQuestions\":[\"Q1\"],\"takeaways\":[\"T1\"]}\n```",
      },
    ]);
    const parsed = JSON.parse(stripJsonFences(text)) as { summary: string };
    assert.equal(parsed.summary, "CONDITIONAL pending insurance checks.");
  });
});
