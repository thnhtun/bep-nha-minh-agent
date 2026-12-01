import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { UsageRecord } from "../contract";

export interface ModelPrice {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

export type PricingTable = Record<string, ModelPrice>;

export interface UsageTotals {
  apiCalls: number;
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
  /** input + cacheCreation + cacheRead */
  totalPromptTokens: number;
  /** cacheRead / totalPromptTokens, 0..1 */
  cacheHitRate: number;
  costUsd: number;
  /** Model ids with no pricing entry: their cost is counted as 0. */
  unpricedModels: string[];
}

export async function loadPricing(kitRoot: string): Promise<PricingTable> {
  const raw = JSON.parse(await readFile(join(kitRoot, "data/pricing.json"), "utf8"));
  return raw.models as PricingTable;
}

/** Matches "claude-opus-5-5", "claude-opus-5-5[1m]", "anthropic.claude-opus-5-5"... by longest contained key. */
export function findPrice(pricing: PricingTable, model: string): ModelPrice | undefined {
  const key = Object.keys(pricing)
    .filter((k) => model.includes(k))
    .sort((a, b) => b.length - a.length)[0];
  return key ? pricing[key] : undefined;
}

export function emptyTotals(): UsageTotals {
  return {
    apiCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationInputTokens: 0,
    cacheReadInputTokens: 0,
    totalPromptTokens: 0,
    cacheHitRate: 0,
    costUsd: 0,
    unpricedModels: [],
  };
}

function safeCount(n: unknown): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
}

export function costOfRecord(pricing: PricingTable, r: UsageRecord): number | undefined {
  const price = findPrice(pricing, r.model);
  if (!price) return undefined;
  return (
    (safeCount(r.inputTokens) * price.input +
      safeCount(r.outputTokens) * price.output +
      safeCount(r.cacheCreationInputTokens) * price.cacheWrite +
      safeCount(r.cacheReadInputTokens) * price.cacheRead) /
    1_000_000
  );
}

export function summarizeUsage(pricing: PricingTable, records: UsageRecord[]): UsageTotals {
  const t = emptyTotals();
  const unpriced = new Set<string>();
  for (const r of records) {
    t.apiCalls += 1;
    t.inputTokens += safeCount(r.inputTokens);
    t.outputTokens += safeCount(r.outputTokens);
    t.cacheCreationInputTokens += safeCount(r.cacheCreationInputTokens);
    t.cacheReadInputTokens += safeCount(r.cacheReadInputTokens);
    const cost = costOfRecord(pricing, r);
    if (cost === undefined) unpriced.add(r.model);
    else t.costUsd += cost;
  }
  return finalizeTotals(t, unpriced);
}

/** Adds several totals together (e.g. all scenarios of a run). */
export function mergeTotals(list: UsageTotals[]): UsageTotals {
  const t = emptyTotals();
  const unpriced = new Set<string>();
  for (const x of list) {
    t.apiCalls += x.apiCalls;
    t.inputTokens += x.inputTokens;
    t.outputTokens += x.outputTokens;
    t.cacheCreationInputTokens += x.cacheCreationInputTokens;
    t.cacheReadInputTokens += x.cacheReadInputTokens;
    t.costUsd += x.costUsd;
    x.unpricedModels.forEach((m) => unpriced.add(m));
  }
  return finalizeTotals(t, unpriced);
}

function finalizeTotals(t: UsageTotals, unpriced: Set<string>): UsageTotals {
  t.totalPromptTokens = t.inputTokens + t.cacheCreationInputTokens + t.cacheReadInputTokens;
  t.cacheHitRate = t.totalPromptTokens ? t.cacheReadInputTokens / t.totalPromptTokens : 0;
  t.unpricedModels = [...unpriced];
  return t;
}
