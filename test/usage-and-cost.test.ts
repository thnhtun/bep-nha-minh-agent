import assert from "node:assert/strict";
import { test } from "node:test";
import { AgentSdkUsageTracker } from "../src/helpers/usage-helpers";
import { findPrice, loadPricing, mergeTotals, summarizeUsage } from "../src/metrics/usage-cost-calculator";
import { KIT_ROOT } from "../src/runner/scenario-loader";

const pricing = await loadPricing(KIT_ROOT);

test("cost uses input, output, cache write and cache read prices", () => {
  const p = findPrice(pricing, "claude-opus-5-5")!;
  const t = summarizeUsage(pricing, [
    { model: "claude-opus-5-5", inputTokens: 1000, outputTokens: 200, cacheCreationInputTokens: 3000, cacheReadInputTokens: 6000 },
  ]);
  const expected = (1000 * p.input + 200 * p.output + 3000 * p.cacheWrite + 6000 * p.cacheRead) / 1e6;
  assert.ok(Math.abs(t.costUsd - expected) < 1e-12);
  assert.equal(t.totalPromptTokens, 10000);
  assert.equal(t.cacheHitRate, 0.6);
});

test("model ids with suffixes or prefixes still find a price; unknown models are reported", () => {
  assert.ok(findPrice(pricing, "claude-sonnet-5-5[1m]"));
  assert.ok(findPrice(pricing, "anthropic.claude-haiku-5-5"));
  const t = summarizeUsage(pricing, [{ model: "gpt-x", inputTokens: 10, outputTokens: 10 }]);
  assert.deepEqual(t.unpricedModels, ["gpt-x"]);
  assert.equal(t.costUsd, 0);
});

test("mergeTotals recomputes the cache hit rate from token sums", () => {
  const a = summarizeUsage(pricing, [{ model: "claude-opus-5-5", inputTokens: 100, outputTokens: 0, cacheReadInputTokens: 0 }]);
  const b = summarizeUsage(pricing, [{ model: "claude-opus-5-5", inputTokens: 100, outputTokens: 0, cacheReadInputTokens: 800 }]);
  const m = mergeTotals([a, b]);
  assert.equal(m.apiCalls, 2);
  assert.equal(m.cacheHitRate, 0.8);
});

test("AgentSdkUsageTracker turns cumulative session totals into per-turn usage", () => {
  const tracker = new AgentSdkUsageTracker();
  const turn1 = { inputTokens: 100, outputTokens: 50, cacheReadInputTokens: 0, cacheCreationInputTokens: 2000 };
  const turn2 = { inputTokens: 150, outputTokens: 90, cacheReadInputTokens: 2000, cacheCreationInputTokens: 2300 };
  assert.deepEqual(tracker.delta({ "claude-opus-5-5": turn1 }), [{ model: "claude-opus-5-5", ...turn1 }]);
  assert.deepEqual(tracker.delta({ "claude-opus-5-5": turn2 }), [
    { model: "claude-opus-5-5", inputTokens: 50, outputTokens: 40, cacheReadInputTokens: 2000, cacheCreationInputTokens: 300 },
  ]);
  assert.deepEqual(tracker.delta({ "claude-opus-5-5": turn2 }), []);
});
