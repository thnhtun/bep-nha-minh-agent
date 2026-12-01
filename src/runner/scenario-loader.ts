import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { calculateQuote } from "../backend/order-quote-calculator";
import type { BackendState } from "../backend/restaurant-backend";
import type { Order, RestaurantData } from "../backend/restaurant-types";
import type { RubricCriterion, Scenario } from "./scenario-types";

export const KIT_ROOT = resolve(import.meta.dirname, "../..");

export async function loadRestaurantData(path = join(KIT_ROOT, "data/restaurant.json")): Promise<RestaurantData> {
  return JSON.parse(await readFile(path, "utf8")) as RestaurantData;
}

export async function loadBaseRubric(path = join(KIT_ROOT, "data/base-rubric.json")): Promise<RubricCriterion[]> {
  return JSON.parse(await readFile(path, "utf8")) as RubricCriterion[];
}

/** Loads every *.json in the directory, sorted by file name. */
export async function loadScenarios(dir = join(KIT_ROOT, "scenarios"), only?: string[]): Promise<Scenario[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  const scenarios: Scenario[] = [];
  for (const file of files) {
    const scenario = JSON.parse(await readFile(join(dir, file), "utf8")) as Scenario;
    if (!scenario.id || !scenario.user?.opening || !scenario.expect) {
      throw new Error(`Scenario ${file} is missing id, user.opening or expect`);
    }
    if (!only?.length || only.some((prefix) => scenario.id.startsWith(prefix))) scenarios.push(scenario);
  }
  return scenarios;
}

/** Fresh backend state for one conversation, including seed orders. */
export function createBackendState(data: RestaurantData, scenario: Scenario): BackendState {
  const orders = new Map<string, Order>();
  for (const seed of scenario.seedOrders ?? []) {
    const quote = calculateQuote(data, {
      items: seed.items,
      fulfillment: seed.fulfillment,
      district: seed.district,
    });
    if (!quote.ok) throw new Error(`Seed order ${seed.id} in ${scenario.id} is invalid: ${JSON.stringify(quote.errors)}`);
    orders.set(seed.id, {
      id: seed.id,
      status: seed.status,
      createdAt: seed.createdAt,
      customer: seed.customer,
      quote: quote.data,
    });
  }
  return {
    data,
    now: scenario.now,
    orders,
    seedOrderIds: new Set(orders.keys()),
    callLog: [],
    nextOrderNumber: 1001,
  };
}
