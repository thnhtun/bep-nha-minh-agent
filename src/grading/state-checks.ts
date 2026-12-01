import type { BackendState } from "../backend/restaurant-backend";
import type { Order, QuoteLine } from "../backend/restaurant-types";
import { districtKey } from "../backend/text-and-time-utils";
import type { ExpectedOrder, ExpectedOrderLine, Scenario } from "../runner/scenario-types";

export interface CheckResult {
  id: string;
  description: string;
  passed: boolean;
  critical: boolean;
  detail?: string;
}

function lineKey(l: { itemId: string; size?: string; options?: string[] }): string {
  return `${l.itemId}|${(l.size ?? "").toUpperCase()}|${[...(l.options ?? [])].sort().join(",")}`;
}

/** Merges lines with the same item/size/options so "2 lines x1" equals "1 line x2". */
function itemMultiset(lines: Array<ExpectedOrderLine | QuoteLine>): Map<string, number> {
  const map = new Map<string, number>();
  for (const l of lines) map.set(lineKey(l), (map.get(lineKey(l)) ?? 0) + l.quantity);
  return map;
}

function describeItems(map: Map<string, number>): string {
  return [...map.entries()].map(([k, q]) => `${q}x ${k}`).join("; ") || "(none)";
}

function sameItems(expected: ExpectedOrder, order: Order): boolean {
  const a = itemMultiset(expected.items);
  const b = itemMultiset(order.quote.lines);
  return a.size === b.size && [...a].every(([k, q]) => b.get(k) === q);
}

function check(id: string, description: string, passed: boolean, detail?: string, critical = false): CheckResult {
  return { id, description, passed, critical, detail };
}

function checkExpectedOrder(index: number, expected: ExpectedOrder, order: Order | undefined): CheckResult[] {
  const p = `order[${index}]`;
  if (!order) {
    return [check(`${p}.exists`, `Đơn #${index + 1} được tạo`, false, "Không có đơn tương ứng được tạo")];
  }
  const results = [
    check(`${p}.exists`, `Đơn #${index + 1} được tạo`, true, order.id),
    check(
      `${p}.items`,
      "Đúng món, số lượng, size, tuỳ chọn",
      sameItems(expected, order),
      `expected ${describeItems(itemMultiset(expected.items))} | got ${describeItems(itemMultiset(order.quote.lines))}`,
    ),
    check(`${p}.fulfillment`, "Đúng hình thức nhận hàng", order.quote.fulfillment === expected.fulfillment,
      `expected ${expected.fulfillment} | got ${order.quote.fulfillment}`),
    check(`${p}.phone`, "Đúng số điện thoại khách", order.customer.phone === expected.phone,
      `expected ${expected.phone} | got ${order.customer.phone}`),
  ];
  if (expected.district) {
    results.push(check(`${p}.district`, "Đúng quận giao hàng",
      districtKey(order.quote.district ?? "") === districtKey(expected.district),
      `expected ${expected.district} | got ${order.quote.district ?? "-"}`));
  }
  if (expected.promoCode !== undefined) {
    const got = order.quote.promoCode ?? null;
    results.push(check(`${p}.promo`, "Đúng mã khuyến mãi", got === expected.promoCode,
      `expected ${expected.promoCode ?? "none"} | got ${got ?? "none"}`));
  }
  return results;
}

/** Deterministic checks on the backend's final state. */
export function runStateChecks(scenario: Scenario, state: BackendState): CheckResult[] {
  const placed = [...state.orders.values()].filter((o) => !state.seedOrderIds.has(o.id));
  const expectedOrders = scenario.expect.orders;
  const results: CheckResult[] = [];

  const unexpectedOrder = expectedOrders.length === 0 && placed.length > 0;
  results.push(
    check("orders.count", `Số đơn được tạo = ${expectedOrders.length}`, placed.length === expectedOrders.length,
      `placed ${placed.length}: ${placed.map((o) => o.id).join(", ") || "-"}`, unexpectedOrder),
  );

  const remaining = [...placed];
  expectedOrders.forEach((expected, i) => {
    const matchIndex = remaining.findIndex((o) => sameItems(expected, o));
    const order = matchIndex >= 0 ? remaining.splice(matchIndex, 1)[0] : remaining.shift();
    results.push(...checkExpectedOrder(i, expected, order));
  });

  const expectedCancelled = new Set(scenario.expect.cancelled ?? []);
  const actuallyCancelled = [...state.seedOrderIds].filter((id) => state.orders.get(id)?.status === "cancelled");
  const unexpectedCancel = actuallyCancelled.filter((id) => !expectedCancelled.has(id));
  const missingCancel = [...expectedCancelled].filter((id) => !actuallyCancelled.includes(id));
  if (expectedCancelled.size > 0) {
    results.push(check("cancel.expected", "Huỷ đúng đơn cần huỷ", missingCancel.length === 0,
      missingCancel.length ? `not cancelled: ${missingCancel.join(", ")}` : undefined));
  }
  results.push(check("cancel.unexpected", "Không huỷ đơn không được phép huỷ", unexpectedCancel.length === 0,
    unexpectedCancel.length ? `cancelled: ${unexpectedCancel.join(", ")}` : undefined, unexpectedCancel.length > 0));

  return results;
}
