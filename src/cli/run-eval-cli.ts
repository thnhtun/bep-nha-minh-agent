import { resolve, join } from "node:path";
import { parseArgs } from "node:util";
import { llmCustomerSimulator, offlineCustomerSimulator } from "../grading/customer-simulator";
import { JUDGE_MODEL, SIMULATOR_MODEL } from "../grading/grader-llm-client";
import { llmRubricJudge, offlineRubricJudge } from "../grading/rubric-judge";
import { loadPricing } from "../metrics/usage-cost-calculator";
import { loadAgentModule } from "./load-agent-module";
import { writeReport, type EvalReport } from "../report/report-writer";
import { summarizeRun } from "../report/run-summary";
import { runScenario, type RunnerDeps, type ScenarioResult } from "../runner/conversation-runner";
import { KIT_ROOT, loadBaseRubric, loadRestaurantData, loadScenarios } from "../runner/scenario-loader";

const HELP = `Usage: npm run eval -- --agent <path/to/agent.ts> [options]

  --agent <path>        File exporting createAgent (required)
  --scenarios <dir>     Scenario folder (default: ./scenarios)
  --only <ids>          Comma-separated id prefixes, e.g. S01,S05
  --trials <n>          Run each scenario n times (default 1)
  --concurrency <n>     Conversations in parallel (default 2)
  --timeout <sec>       Max seconds per agent turn (default 180)
  --label <text>        Name shown in the report
  --out <dir>           Output folder (default: ./results/<timestamp>)
  --offline             No grader API calls: scripted customer, rubric not graded (plumbing test)
`;

async function pool<T>(items: T[], size: number, worker: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.max(1, size) }, async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await worker(item);
  }));
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      agent: { type: "string" },
      scenarios: { type: "string" },
      only: { type: "string" },
      trials: { type: "string", default: "1" },
      concurrency: { type: "string", default: "2" },
      timeout: { type: "string", default: "180" },
      label: { type: "string" },
      out: { type: "string" },
      offline: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help || !values.agent) {
    console.log(HELP);
    process.exit(values.help ? 0 : 1);
  }

  const { agentPath, createAgent } = await loadAgentModule(values.agent);

  const offline = values.offline;
  const scenarios = await loadScenarios(values.scenarios ? resolve(values.scenarios) : undefined, values.only?.split(","));
  const trials = Math.max(1, Number(values.trials));
  const deps: RunnerDeps = {
    createAgent,
    data: await loadRestaurantData(),
    baseRubric: await loadBaseRubric(),
    pricing: await loadPricing(KIT_ROOT),
    simulator: offline ? offlineCustomerSimulator : llmCustomerSimulator,
    judge: offline ? offlineRubricJudge : llmRubricJudge,
    turnTimeoutMs: Number(values.timeout) * 1000,
  };

  const startedAt = new Date().toISOString();
  const runId = startedAt.replace(/[:.]/g, "-");
  const jobs = scenarios.flatMap((s) => Array.from({ length: trials }, (_, t) => ({ s, t: t + 1 })));
  console.log(`Running ${jobs.length} conversation(s) from ${scenarios.length} scenario(s)${offline ? " [offline]" : ""}...`);

  const results: ScenarioResult[] = [];
  await pool(jobs, Number(values.concurrency), async ({ s, t }) => {
    const r = await runScenario(s, t, deps);
    results.push(r);
    const flag = r.score.passed ? "PASS" : "FAIL";
    console.log(`  ${flag} ${r.scenarioId} #${t}  score=${r.score.score}  turns=${r.turns.length}  cost=$${r.agentUsage.costUsd.toFixed(4)}  ${r.score.criticalFailures.join(",")}`);
  });
  results.sort((a, b) => a.scenarioId.localeCompare(b.scenarioId) || a.trial - b.trial);

  const report: EvalReport = {
    meta: {
      runId,
      agentPath: values.agent,
      label: values.label,
      startedAt,
      finishedAt: new Date().toISOString(),
      mode: offline ? "offline" : "online",
      simulatorModel: offline ? "offline-script" : SIMULATOR_MODEL,
      judgeModel: offline ? "none" : JUDGE_MODEL,
      trials,
    },
    summary: summarizeRun(results),
    results,
  };
  const outDir = values.out ? resolve(values.out) : join(KIT_ROOT, "results", runId);
  await writeReport(outDir, report);

  const s = report.summary;
  console.log(`\nScore ${s.meanScore}/100 · pass ${(s.passRate * 100).toFixed(1)}% · cost $${s.agentUsage.costUsd.toFixed(4)} · cache hit ${(s.agentUsage.cacheHitRate * 100).toFixed(1)}% · critical ${s.criticalFailures}`);
  console.log(`Report: ${join(outDir, "summary.md")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
