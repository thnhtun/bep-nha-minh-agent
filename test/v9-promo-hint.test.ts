/** Test phần gợi ý mã của v9 bằng dữ liệu thật của quán, không gọi model. */
import assert from "node:assert/strict";
import test from "node:test";
import { promoHint } from "../agents/v9";
import { loadRestaurantData } from "../src/runner/scenario-loader";
import type { Quote } from "../src/backend/restaurant-types";

const { promotions } = await loadRestaurantData();
const quote = (subtotal: number, fulfillment: "delivery" | "pickup", extra: Partial<Quote> = {}): Quote => ({
  lines: [], subtotal, discount: 0, deliveryFee: fulfillment === "delivery" ? 15000 : 0, total: 0, fulfillment, ...extra,
});

test("đơn nhỏ, xa ngưỡng: không gợi ý gì", () => {
  assert.equal(promoHint(promotions, quote(100_000, "pickup")), undefined);
});

test("thiếu ít tiền: nhắc thêm bao nhiêu thì dùng được GIAM10", () => {
  const h = promoHint(promotions, quote(165_000, "delivery"));
  assert.equal(h?.best, undefined);
  assert.deepEqual(h?.almost?.map((a) => [a.code, a.addMore]), [["GIAM10", 35_000]]);
});

test("đủ 200k: gợi ý GIAM10 với số tiền giảm đúng", () => {
  assert.deepEqual(promoHint(promotions, quote(250_000, "pickup"))?.best?.code, "GIAM10");
  assert.equal(promoHint(promotions, quote(250_000, "pickup"))?.best?.saves, 25_000);
});

test("FREESHIP chỉ cho giao hàng; tự lấy thì không nhắc FREESHIP", () => {
  const h = promoHint(promotions, quote(280_000, "pickup"));
  assert.ok(!h?.almost?.some((a) => a.code === "FREESHIP"));
});

test("đang áp GIAM10 mà mã khác không lợi hơn: không gợi ý đổi", () => {
  const h = promoHint(promotions, quote(320_000, "delivery", { promoCode: "GIAM10", discount: 32_000 }));
  assert.equal(h?.best, undefined);
});

test("giảm tối đa 50k: đơn 600k giao hàng, GIAM10 vẫn lợi hơn FREESHIP", () => {
  assert.deepEqual(promoHint(promotions, quote(600_000, "delivery"))?.best, { code: "GIAM10", saves: 50_000, fix: promoHint(promotions, quote(600_000, "delivery"))!.best!.fix });
});
