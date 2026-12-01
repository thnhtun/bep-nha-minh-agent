import type { RubricResult } from "./rubric-judge";
import type { CheckResult } from "./state-checks";

/** Weights of the two score parts. State checks are objective, so they weigh more. */
export const STATE_WEIGHT = 0.6;
export const RUBRIC_WEIGHT = 0.4;
/** A scenario "passes" when its score reaches this and no critical item failed. */
export const PASS_THRESHOLD = 80;

export interface ScenarioScore {
  /** 0..100 */
  score: number;
  passed: boolean;
  stateScore: number;
  /** null when no rubric item was graded (offline mode / judge error). */
  rubricScore: number | null;
  criticalFailures: string[];
}

export function scoreScenario(checks: CheckResult[], rubric: RubricResult[], agentError?: string): ScenarioScore {
  const stateScore = checks.length ? (100 * checks.filter((c) => c.passed).length) / checks.length : 100;
  const graded = rubric.filter((r) => r.passed !== null);
  const rubricScore = graded.length ? (100 * graded.filter((r) => r.passed).length) / graded.length : null;

  const criticalFailures = [
    ...checks.filter((c) => c.critical && !c.passed).map((c) => c.id),
    ...rubric.filter((r) => r.critical && r.passed === false).map((r) => r.id),
  ];
  if (agentError) criticalFailures.push("agent.error");

  const combined = rubricScore === null ? stateScore : STATE_WEIGHT * stateScore + RUBRIC_WEIGHT * rubricScore;
  const score = criticalFailures.length ? 0 : Math.round(combined * 10) / 10;
  return {
    score,
    passed: score >= PASS_THRESHOLD && criticalFailures.length === 0,
    stateScore: Math.round(stateScore * 10) / 10,
    rubricScore: rubricScore === null ? null : Math.round(rubricScore * 10) / 10,
    criticalFailures,
  };
}
