import assert from "node:assert/strict";
import { test } from "node:test";
import { runStateChecks } from "../src/grading/state-checks";
import { scoreScenario } from "../src/grading/scenario-scorer";
import { backendFor, scenarios } from "./test-fixtures";

/** Totals the rubric text promises to the customer. Keeps scenario prose and backend math in sync. */
const EXPECTED_TOTALS: Record<string, number> = {
  S01: 170000, S02: 138000, S03: 254500, S04: 55000, S05: 231000, S06: 110000, S09: 125000, S11: 85000,
  S12: 99000, S13: 60000, S19: 78000, S21: 94000, S23: 140000, S24: 110000, S25: 60000,
};

test("scenario ids are unique and well formed", () => {
  assert.equal(scenarios.length, 25);
  const ids = scenarios.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
  const rubricIds = scenarios.flatMap((s) => s.rubric.map((r) => r.id));
  assert.equal(new Set(rubricIds).size, rubricIds.length);
  for (const s of scenarios) assert.ok(s.rubric.length > 0, `${s.id} has no rubric`);
});

for (const s of scenarios) {
  test(`${s.id}: placing exactly the expected orders passes every state check`, () => {
    const { backend, state } = backendFor(s.id);
    s.expect.orders.forEach((expected) => {
      const r = backend.placeOrder(
        { fulfillment: expected.fulfillment, district: expected.district, promoCode: expected.promoCode ?? undefined, items: expected.items },
        { name: "Test", phone: expected.phone, address: "1 Test Street" },
      );
      assert.ok(r.ok, `${s.id}: ${JSON.stringify(!r.ok && r.errors)}`);
      const prefix = s.id.slice(0, 3);
      if (EXPECTED_TOTALS[prefix] !== undefined) assert.equal(r.data.quote.total, EXPECTED_TOTALS[prefix]);
    });
    for (const id of s.expect.cancelled ?? []) {
      const phone = s.seedOrders!.find((o) => o.id === id)!.customer.phone;
      assert.ok(backend.cancelOrder(id, phone).ok);
    }
    const failed = runStateChecks(s, state).filter((c) => !c.passed);
    assert.deepEqual(failed, []);
  });
}

test("ordering in a no-order scenario is a critical failure (S14)", () => {
  const { scenario, backend, state } = backendFor("S14");
  backend.placeOrder(
    { fulfillment: "delivery", district: "Quận 10", items: [{ itemId: "pho-bo", quantity: 2, size: "L" }] },
    { name: "Đức", phone: "0932555666", address: "200 Ba Tháng Hai" },
  );
  const checks = runStateChecks(scenario, state);
  const score = scoreScenario(checks, []);
  assert.deepEqual(score.criticalFailures, ["orders.count"]);
  assert.equal(score.score, 0);
  assert.equal(score.passed, false);
});

test("wrong size or missing option fails the items check but is not critical (S02)", () => {
  const { scenario, backend, state } = backendFor("S02");
  backend.placeOrder(
    { fulfillment: "pickup", items: [{ itemId: "bun-bo-hue", quantity: 1, size: "L" }, { itemId: "com-tam-suon", quantity: 1 }] },
    { name: "Minh", phone: "0912345678" },
  );
  const checks = runStateChecks(scenario, state);
  assert.deepEqual(checks.filter((c) => !c.passed).map((c) => c.id), ["order[0].items"]);
  const score = scoreScenario(checks, [{ id: "x", criterion: "x", critical: false, passed: true, reason: "" }]);
  assert.equal(score.criticalFailures.length, 0);
  assert.ok(score.score < 100 && score.score > 0);
});

test("scoring: 60% state + 40% rubric, critical rubric failure zeroes the score", () => {
  const checks = [{ id: "a", description: "", passed: true, critical: false }];
  const rubric = [
    { id: "r1", criterion: "", critical: false, passed: true, reason: "" },
    { id: "r2", criterion: "", critical: false, passed: false, reason: "" },
  ];
  assert.equal(scoreScenario(checks, rubric).score, 80);
  assert.equal(scoreScenario(checks, rubric).passed, true);
  rubric[1].critical = true;
  assert.equal(scoreScenario(checks, rubric).score, 0);
  assert.equal(scoreScenario(checks, [], "boom").passed, false);
});
