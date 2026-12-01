import { RestaurantBackend } from "../backend/restaurant-backend";
import type { RestaurantData } from "../backend/restaurant-types";
import type { CreateAgent, UsageRecord } from "../contract";
import type { CustomerSimulator, TranscriptTurn } from "../grading/customer-simulator";
import type { RubricJudge, RubricResult } from "../grading/rubric-judge";
import { scoreScenario, type ScenarioScore } from "../grading/scenario-scorer";
import { runStateChecks, type CheckResult } from "../grading/state-checks";
import { summarizeUsage, type PricingTable, type UsageTotals } from "../metrics/usage-cost-calculator";
import { createBackendState } from "./scenario-loader";
import type { RubricCriterion, Scenario } from "./scenario-types";

export interface TurnRecord extends TranscriptTurn {
  latencyMs: number;
  usage: UsageRecord[];
}

export interface ScenarioResult {
  scenarioId: string;
  title: string;
  category: Scenario["category"];
  trial: number;
  endReason: "customer-done" | "max-turns" | "agent-error" | "simulator-error";
  agentError?: string;
  turns: TurnRecord[];
  callLog: { method: string; ok: boolean; args: unknown[] }[];
  checks: CheckResult[];
  rubric: RubricResult[];
  score: ScenarioScore;
  agentUsage: UsageTotals;
  graderUsage: UsageTotals;
  latency: { totalMs: number; avgTurnMs: number; maxTurnMs: number };
}

export interface RunnerDeps {
  createAgent: CreateAgent;
  data: RestaurantData;
  baseRubric: RubricCriterion[];
  pricing: PricingTable;
  simulator: CustomerSimulator;
  judge: RubricJudge;
  turnTimeoutMs: number;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

export async function runScenario(scenario: Scenario, trial: number, deps: RunnerDeps): Promise<ScenarioResult> {
  const state = createBackendState(deps.data, scenario);
  const backend = new RestaurantBackend(state);
  const turns: TurnRecord[] = [];
  const graderUsage: UsageRecord[] = [];
  const maxTurns = scenario.user.maxTurns ?? 12;
  let endReason: ScenarioResult["endReason"] = "max-turns";
  let agentError: string | undefined;

  const agent = await deps.createAgent({ backend, now: scenario.now, conversationId: `${scenario.id}#${trial}` });
  let customerMessage = scenario.user.opening;
  try {
    for (let i = 0; i < maxTurns; i++) {
      const started = performance.now();
      let reply: string;
      let usage: UsageRecord[];
      try {
        const result = await withTimeout(agent.respond(customerMessage), deps.turnTimeoutMs, "agent.respond");
        reply = String(result?.reply ?? "");
        usage = Array.isArray(result?.usage) ? result.usage : [];
      } catch (e) {
        agentError = errorMessage(e);
        endReason = "agent-error";
        turns.push({ customer: customerMessage, agent: `[AGENT ERROR] ${agentError}`, latencyMs: Math.round(performance.now() - started), usage: [] });
        break;
      }
      turns.push({ customer: customerMessage, agent: reply, latencyMs: Math.round(performance.now() - started), usage });

      if (i === maxTurns - 1) break;
      try {
        const step = await deps.simulator.next(scenario, turns);
        if (step.usage) graderUsage.push(step.usage);
        if (step.done) {
          endReason = "customer-done";
          break;
        }
        customerMessage = step.message;
      } catch (e) {
        endReason = "simulator-error";
        agentError = undefined;
        turns.push({ customer: `[SIMULATOR ERROR] ${errorMessage(e)}`, agent: "", latencyMs: 0, usage: [] });
        break;
      }
    }
  } finally {
    await agent.close?.().catch(() => undefined);
  }

  const checks = runStateChecks(scenario, state);
  const criteria = [...deps.baseRubric, ...scenario.rubric];
  const judged = await deps.judge.grade(scenario, criteria, turns, state);
  if (judged.usage) graderUsage.push(judged.usage);

  const latencies = turns.map((t) => t.latencyMs);
  return {
    scenarioId: scenario.id,
    title: scenario.title,
    category: scenario.category,
    trial,
    endReason,
    agentError,
    turns,
    callLog: state.callLog.map(({ method, ok, args }) => ({ method, ok, args })),
    checks,
    rubric: judged.results,
    score: scoreScenario(checks, judged.results, agentError),
    agentUsage: summarizeUsage(deps.pricing, turns.flatMap((t) => t.usage)),
    graderUsage: summarizeUsage(deps.pricing, graderUsage),
    latency: {
      totalMs: latencies.reduce((a, b) => a + b, 0),
      avgTurnMs: latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0,
      maxTurnMs: latencies.length ? Math.max(...latencies) : 0,
    },
  };
}
