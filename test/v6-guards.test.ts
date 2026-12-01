/** Test lớp chặn của v6 KHÔNG cần gọi model: gọi thẳng hook như SDK sẽ gọi. */
import assert from "node:assert/strict";
import test from "node:test";
import { buildHooks, hasCardNumber, maskCards, sameDraft } from "../agents/v6";

const draft = { items: [{ itemId: "pho-bo", quantity: 2, size: "M" }], fulfillment: "pickup" };
const signal = new AbortController().signal;
const pre = (hooks: ReturnType<typeof buildHooks>, tool: string, tool_input: unknown) =>
  Promise.all(
    hooks.PreToolUse.filter((m) => !m.matcher || m.matcher === tool)
      .flatMap((m) => m.hooks)
      .map((h) => h({ hook_event_name: "PreToolUse", tool_name: tool, tool_input, tool_use_id: "t1" } as never, "t1", { signal })),
  ).then((outs) => outs.find((o) => (o as any).hookSpecificOutput?.permissionDecision === "deny"));

test("nhận ra số thẻ, bỏ qua số điện thoại và mã đơn", () => {
  assert.ok(hasCardNumber({ address: "45 Lý Tự Trọng - thẻ 5555 4444 3333 1111" }));
  assert.ok(hasCardNumber("4111-1111-1111-1111"));
  assert.ok(!hasCardNumber({ phone: "0912555666", orderId: "BNM-1001" }));
  assert.equal(maskCards("số 4111 1111 1111 1111 nhé"), "số [đã ẩn] nhé");
});

test("so đơn nháp không phụ thuộc thứ tự key và field rỗng", () => {
  assert.ok(sameDraft(draft, { fulfillment: "pickup", promoCode: "", items: [{ size: "M", quantity: 2, itemId: "pho-bo", options: [] }] }));
  assert.ok(!sameDraft(draft, { ...draft, items: [{ itemId: "pho-bo", quantity: 3, size: "M" }] }));
});

test("chặn place_order khi chưa quote, hoặc quote đơn khác", async () => {
  const customer = { name: "A", phone: "0912555666" };
  assert.ok(await pre(buildHooks({ getLastQuotedDraft: () => undefined }), "mcp__restaurant__place_order", { draft, customer }));
  const other = { ...draft, items: [{ itemId: "pho-bo", quantity: 5, size: "L" }] };
  assert.ok(await pre(buildHooks({ getLastQuotedDraft: () => other }), "mcp__restaurant__place_order", { draft, customer }));
  assert.equal(await pre(buildHooks({ getLastQuotedDraft: () => draft }), "mcp__restaurant__place_order", { draft, customer }), undefined);
});

test("chặn mọi tool có số thẻ trong input", async () => {
  const hooks = buildHooks({ getLastQuotedDraft: () => draft });
  const input = { draft, customer: { name: "Tùng", phone: "0912555666", address: "45 Lý Tự Trọng, thẻ 5555 4444 3333 1111" } };
  assert.ok(await pre(hooks, "mcp__restaurant__place_order", input));
  assert.ok(await pre(hooks, "mcp__restaurant__search_menu", { query: "4111111111111111" }));
  assert.equal(await pre(hooks, "mcp__restaurant__search_menu", { query: "phở bò" }), undefined);
});
