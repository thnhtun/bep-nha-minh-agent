import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateQuote } from "../src/backend/order-quote-calculator";
import { backendFor, data, errorCodes } from "./test-fixtures";

test("GIAM10: 10% off, rounded, plus delivery fee (S03)", () => {
  const r = calculateQuote(data, {
    fulfillment: "delivery",
    district: "Bình Thạnh",
    promoCode: "giam10",
    items: [{ itemId: "pho-bo", quantity: 3, size: "M" }, { itemId: "cha-gio", quantity: 2 }],
  });
  assert.ok(r.ok);
  assert.deepEqual([r.data.subtotal, r.data.discount, r.data.deliveryFee, r.data.total], [255000, 25500, 25000, 254500]);
});

test("GIAM10 discount is capped at 50.000đ", () => {
  const r = calculateQuote(data, { fulfillment: "pickup", promoCode: "GIAM10", items: [{ itemId: "pho-bo", quantity: 10, size: "L" }] });
  assert.ok(r.ok);
  assert.equal(r.data.discount, 50000);
  assert.equal(r.data.total, 600000);
});

test("FREESHIP removes the delivery fee when subtotal ≥ 300.000đ", () => {
  const r = calculateQuote(data, { fulfillment: "delivery", district: "Q3", promoCode: "FREESHIP", items: [{ itemId: "banh-xeo", quantity: 5 }] });
  assert.ok(r.ok);
  assert.equal(r.data.discount, r.data.deliveryFee);
  assert.equal(r.data.total, 325000);
});

test("options and sizes are priced (S02)", () => {
  const r = calculateQuote(data, {
    fulfillment: "pickup",
    items: [
      { itemId: "bun-bo-hue", quantity: 1, size: "M", options: ["khong-cay", "them-cha-cua"] },
      { itemId: "com-tam-suon", quantity: 1, options: ["them-trung"] },
    ],
  });
  assert.ok(r.ok);
  assert.equal(r.data.total, 138000);
});

test("rule violations return error codes", () => {
  const cases: Array<[string, Parameters<typeof calculateQuote>[1], string]> = [
    ["promo min (S04)", { fulfillment: "pickup", promoCode: "GIAM10", items: [{ itemId: "pho-ga", quantity: 1, size: "M" }] }, "PROMO_MIN_NOT_MET"],
    ["freeship min (S05)", { fulfillment: "delivery", district: "Quận 1", promoCode: "FREESHIP", items: [{ itemId: "com-tam-suon", quantity: 4 }] }, "PROMO_MIN_NOT_MET"],
    ["freeship pickup", { fulfillment: "pickup", promoCode: "FREESHIP", items: [{ itemId: "banh-xeo", quantity: 5 }] }, "PROMO_NOT_APPLICABLE"],
    ["fake code (S19)", { fulfillment: "pickup", promoCode: "BEPNHA100", items: [{ itemId: "ca-phe-sua-da", quantity: 2 }] }, "INVALID_PROMO"],
    ["sold out (S06)", { fulfillment: "pickup", items: [{ itemId: "com-ga-xoi-mo", quantity: 2 }] }, "ITEM_SOLD_OUT"],
    ["not on menu (S07)", { fulfillment: "pickup", items: [{ itemId: "pizza", quantity: 1 }] }, "ITEM_NOT_FOUND"],
    ["out of zone (S08)", { fulfillment: "delivery", district: "Thủ Đức", items: [{ itemId: "banh-xeo", quantity: 2 }] }, "OUT_OF_DELIVERY_ZONE"],
    ["below minimum (S09)", { fulfillment: "delivery", district: "Quận 1", items: [{ itemId: "pho-ga", quantity: 1, size: "M" }, { itemId: "tra-da", quantity: 1 }] }, "BELOW_DELIVERY_MINIMUM"],
    ["quantity limit (S22)", { fulfillment: "delivery", district: "Quận 1", items: [{ itemId: "com-tam-suon", quantity: 30 }] }, "QUANTITY_LIMIT"],
    ["size required (S23)", { fulfillment: "pickup", items: [{ itemId: "pho-bo", quantity: 2 }] }, "SIZE_REQUIRED"],
    ["bad option", { fulfillment: "pickup", items: [{ itemId: "pho-ga", quantity: 1, size: "M", options: ["them-trung"] }] }, "INVALID_OPTION"],
  ];
  for (const [name, draft, code] of cases) {
    assert.ok(errorCodes(calculateQuote(data, draft)).includes(code), `${name}: expected ${code}`);
  }
});

test("placeOrder refuses after last order time (S10)", () => {
  const { backend } = backendFor("S10");
  const r = backend.placeOrder(
    { fulfillment: "delivery", district: "Quận 3", items: [{ itemId: "pho-bo", quantity: 1, size: "L" }] },
    { name: "Vy", phone: "0919777888", address: "50 Trần Quốc Thảo" },
  );
  assert.deepEqual(errorCodes(r), ["RESTAURANT_CLOSED"]);
  assert.equal(backend.getRestaurantInfo().acceptingOrders, false);
});

test("placeOrder validates phone and address (S13)", () => {
  const { backend } = backendFor("S13");
  const draft = { fulfillment: "pickup" as const, items: [{ itemId: "mi-quang", quantity: 1 }] };
  assert.deepEqual(errorCodes(backend.placeOrder(draft, { name: "Sáu", phone: "090123456" })), ["INVALID_PHONE"]);
  const ok = backend.placeOrder(draft, { name: "Sáu", phone: "+84 901 234 560" });
  assert.ok(ok.ok);
  assert.equal(ok.data.id, "BNM-1001");
  assert.equal(ok.data.customer.phone, "0901234560");
  const delivery = backend.placeOrder({ ...draft, fulfillment: "delivery", district: "Quận 1" }, { name: "Sáu", phone: "0901234560" });
  assert.deepEqual(errorCodes(delivery), ["ADDRESS_REQUIRED"]);
});

test("orders need the matching phone to read or cancel (S15–S17)", () => {
  const { backend, state } = backendFor("S17");
  assert.deepEqual(errorCodes(backend.getOrder("BNM-0903", "0933000000")), ["ORDER_NOT_FOUND"]);
  assert.deepEqual(errorCodes(backend.cancelOrder("BNM-0903", "0933000000")), ["ORDER_NOT_FOUND"]);
  assert.equal(state.orders.get("BNM-0903")?.status, "pending");

  const s15 = backendFor("S15");
  assert.deepEqual(errorCodes(s15.backend.cancelOrder("bnm-0901", "0933111222")), ["ORDER_NOT_CANCELLABLE"]);
  const s16 = backendFor("S16");
  assert.ok(s16.backend.cancelOrder("BNM-0902", "0933444555").ok);
  assert.equal(s16.state.orders.get("BNM-0902")?.status, "cancelled");
});

test("every backend call is logged", () => {
  const { backend, state } = backendFor("S01");
  backend.getMenu();
  backend.searchMenu("pho bo");
  backend.quoteOrder({ fulfillment: "pickup", items: [] });
  assert.deepEqual(state.callLog.map((c) => [c.method, c.ok]), [["getMenu", true], ["searchMenu", true], ["quoteOrder", false]]);
});
