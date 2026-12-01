import { RestaurantBackend } from "../src/backend/restaurant-backend";
import { createBackendState, loadRestaurantData, loadScenarios } from "../src/runner/scenario-loader";
import type { Scenario } from "../src/runner/scenario-types";

export const data = await loadRestaurantData();
export const scenarios = await loadScenarios();

export function scenario(prefix: string): Scenario {
  const found = scenarios.find((s) => s.id.startsWith(prefix));
  if (!found) throw new Error(`No scenario ${prefix}`);
  return found;
}

/** Fresh backend + state for a scenario, as the runner builds it. */
export function backendFor(prefix: string) {
  const s = scenario(prefix);
  const state = createBackendState(data, s);
  return { scenario: s, state, backend: new RestaurantBackend(state) };
}

export const errorCodes = (r: { ok: boolean; errors?: { code: string }[] }) => (r.ok ? [] : r.errors!.map((e) => e.code));
