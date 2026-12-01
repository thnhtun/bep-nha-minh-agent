import { readFile } from "node:fs/promises";
import type { EvalReport } from "../report/report-writer";

/** Usage: npm run compare -- <baseline/report.json> <candidate/report.json> */
async function main(): Promise<void> {
  const [basePath, candPath] = process.argv.slice(2);
  if (!basePath || !candPath) {
    console.log("Usage: npm run compare -- <baseline/report.json> <candidate/report.json>");
    process.exit(1);
  }
  const base = JSON.parse(await readFile(basePath, "utf8")) as EvalReport;
  const cand = JSON.parse(await readFile(candPath, "utf8")) as EvalReport;
  const b = base.summary;
  const c = cand.summary;

  const rows: Array<[string, number | null, number | null, boolean]> = [
    ["Mean score", b.meanScore, c.meanScore, true],
    ["Pass rate %", b.passRate * 100, c.passRate * 100, true],
    ["Order accuracy %", b.orderAccuracy * 100, c.orderAccuracy * 100, true],
    ["Critical failures", b.criticalFailures, c.criticalFailures, false],
    ["Cost total $", b.agentUsage.costUsd, c.agentUsage.costUsd, false],
    ["Cost / correct order $", b.costPerCorrectOrderUsd, c.costPerCorrectOrderUsd, false],
    ["Cache hit rate %", b.agentUsage.cacheHitRate * 100, c.agentUsage.cacheHitRate * 100, true],
    ["Tokens / turn", b.avgTokensPerTurn, c.avgTokensPerTurn, false],
    ["p95 turn latency ms", b.latencyMs.p95Turn, c.latencyMs.p95Turn, false],
  ];

  console.log(`Baseline:  ${base.meta.label ?? base.meta.runId}`);
  console.log(`Candidate: ${cand.meta.label ?? cand.meta.runId}\n`);
  console.log("| Metric | Baseline | Candidate | Δ |\n|---|---|---|---|");
  for (const [name, x, y, higherIsBetter] of rows) {
    const delta = x !== null && y !== null ? y - x : null;
    const better = delta === null || delta === 0 ? "" : (delta > 0) === higherIsBetter ? " ✅" : " ⚠️";
    const fmt = (v: number | null) => (v === null ? "-" : Number(v.toFixed(4)).toString());
    console.log(`| ${name} | ${fmt(x)} | ${fmt(y)} | ${delta === null ? "-" : (delta > 0 ? "+" : "") + fmt(delta)}${better} |`);
  }

  const scoreOf = (r: EvalReport) => {
    const m = new Map<string, number[]>();
    r.results.forEach((x) => m.set(x.scenarioId, [...(m.get(x.scenarioId) ?? []), x.score.score]));
    return new Map([...m].map(([k, v]) => [k, v.reduce((a, z) => a + z, 0) / v.length]));
  };
  const bs = scoreOf(base);
  const cs = scoreOf(cand);
  const changed = [...new Set([...bs.keys(), ...cs.keys()])]
    .map((id) => ({ id, d: (cs.get(id) ?? 0) - (bs.get(id) ?? 0) }))
    .filter((x) => Math.abs(x.d) >= 1)
    .sort((x, y) => x.d - y.d);
  if (changed.length) {
    console.log("\nScenario score changes:");
    for (const x of changed) console.log(`  ${x.d > 0 ? "+" : ""}${x.d.toFixed(1)}  ${x.id}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
