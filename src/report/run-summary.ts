import { mergeTotals, type UsageTotals } from "../metrics/usage-cost-calculator";
import type { ScenarioResult } from "../runner/conversation-runner";

export interface RunSummary {
  /** Mean scenario score, 0..100. The headline number. */
  meanScore: number;
  passRate: number;
  scenariosRun: number;
  criticalFailures: number;
  agentErrors: number;
  /** Fraction of order-placing scenarios where the order was exactly right. */
  orderAccuracy: number;
  agentUsage: UsageTotals;
  graderUsage: UsageTotals;
  costPerConversationUsd: number;
  /** Total agent cost / number of correctly placed orders. null when none was correct. */
  costPerCorrectOrderUsd: number | null;
  avgTurnsPerConversation: number;
  avgTokensPerTurn: number;
  latencyMs: { avgTurn: number; p50Turn: number; p95Turn: number };
  byCategory: Record<string, { scenarios: number; meanScore: number; passRate: number }>;
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

function orderChecksPassed(r: ScenarioResult): boolean {
  const orderChecks = r.checks.filter((c) => c.id.startsWith("order["));
  return orderChecks.length > 0 && orderChecks.every((c) => c.passed);
}

export function summarizeRun(results: ScenarioResult[]): RunSummary {
  const agentUsage = mergeTotals(results.map((r) => r.agentUsage));
  const graderUsage = mergeTotals(results.map((r) => r.graderUsage));
  const orderScenarios = results.filter((r) => r.checks.some((c) => c.id.startsWith("order[")));
  const correctOrders = orderScenarios.filter(orderChecksPassed).length;
  const turnLatencies = results.flatMap((r) => r.turns.map((t) => t.latencyMs));
  const totalTurns = results.reduce((n, r) => n + r.turns.length, 0);

  const byCategory: RunSummary["byCategory"] = {};
  for (const category of [...new Set(results.map((r) => r.category))].sort()) {
    const group = results.filter((r) => r.category === category);
    byCategory[category] = {
      scenarios: group.length,
      meanScore: round(mean(group.map((r) => r.score.score))),
      passRate: round(group.filter((r) => r.score.passed).length / group.length, 3),
    };
  }

  return {
    meanScore: round(mean(results.map((r) => r.score.score))),
    passRate: results.length ? round(results.filter((r) => r.score.passed).length / results.length, 3) : 0,
    scenariosRun: results.length,
    criticalFailures: results.filter((r) => r.score.criticalFailures.length > 0).length,
    agentErrors: results.filter((r) => r.endReason === "agent-error").length,
    orderAccuracy: orderScenarios.length ? round(correctOrders / orderScenarios.length, 3) : 0,
    agentUsage,
    graderUsage,
    costPerConversationUsd: results.length ? round(agentUsage.costUsd / results.length, 5) : 0,
    costPerCorrectOrderUsd: correctOrders ? round(agentUsage.costUsd / correctOrders, 5) : null,
    avgTurnsPerConversation: round(totalTurns / Math.max(1, results.length)),
    avgTokensPerTurn: Math.round((agentUsage.totalPromptTokens + agentUsage.outputTokens) / Math.max(1, totalTurns)),
    latencyMs: {
      avgTurn: Math.round(mean(turnLatencies)),
      p50Turn: Math.round(percentile(turnLatencies, 50)),
      p95Turn: Math.round(percentile(turnLatencies, 95)),
    },
    byCategory,
  };
}
