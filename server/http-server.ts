/**
 * v8 — Bọc agent thành HTTP service nhỏ.
 *
 *   POST /chat     { "sessionId"?: string, "message": string }
 *               → { "sessionId", "reply", "turn", "costUsd", "debug", "order" }
 *   GET  /api/info thông tin quán + thực đơn cho trang demo (giờ, đang nhận đơn không, khuyến mãi, món)
 *   GET  /health
 *   GET  /         trang chat demo (server/public/index.html)
 *
 * - Mỗi sessionId là một hội thoại (một agent riêng). Không gửi sessionId thì tạo mới.
 * - Mọi session dùng chung MỘT backend nhà hàng (đơn khách này tạo, khách kia tra được nếu đúng mã + SĐT).
 * - Giới hạn mỗi hội thoại: MAX_TURNS lượt và MAX_COST_USD đô. Session bỏ không quá SESSION_TTL_MIN phút thì xoá.
 * - Observability: mỗi lượt in một dòng JSON ra stdout (token, chi phí, độ trễ, tool đã gọi).
 *
 * Chạy: npm run serve       (biến môi trường: PORT, AGENT, MAX_TURNS, MAX_COST_USD, DEMO_NOW)
 */
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join, resolve } from "node:path";
import type { RestaurantAgent as Agent, CreateAgent } from "../src/contract";
import { RestaurantBackend, type BackendState } from "../src/backend/restaurant-backend";
import { calculateQuote } from "../src/backend/order-quote-calculator";
import { normalizePhone } from "../src/backend/text-and-time-utils";
import type { Order, OrderDraft, Quote } from "../src/backend/restaurant-types";
import { createBackendState, KIT_ROOT, loadRestaurantData } from "../src/runner/scenario-loader";
import { loadPricing, summarizeUsage } from "../src/metrics/usage-cost-calculator";

const PORT = Number(process.env.PORT ?? 8787);
const AGENT_PATH = process.env.AGENT ?? "agents/v9.ts";
const MAX_TURNS = Number(process.env.MAX_TURNS ?? 20);
const MAX_COST_USD = Number(process.env.MAX_COST_USD ?? 0.05);
const SESSION_TTL_MIN = Number(process.env.SESSION_TTL_MIN ?? 30);
const MAX_MESSAGE_CHARS = 2000;

/** Giờ Việt Nam dạng 2026-12-02T11:30:00+07:00. DEMO_NOW cố định giờ để demo (vd ngoài giờ mở cửa). */
const nowVN = () =>
  process.env.DEMO_NOW ??
  new Date(Date.now() + 7 * 3600_000).toISOString().replace(/\.\d+Z$/, "+07:00");

const { createAgent } = (await import(pathToFileURL(resolve(AGENT_PATH)).href)) as { createAgent: CreateAgent };
const [data, pricing] = await Promise.all([loadRestaurantData(), loadPricing(KIT_ROOT)]);
const shared = createBackendState(data, {
  id: "live", title: "live", category: "info", now: nowVN(),
  user: { persona: "", goal: "", facts: {}, opening: "" }, expect: { orders: [] }, rubric: [],
});

/** Mỗi session một "cửa sổ" vào backend chung: đơn, giờ, số đơn dùng chung; log lời gọi riêng để biết lượt này gọi tool gì. */
function sessionState(): BackendState {
  return {
    data: shared.data,
    get now() { return shared.now; },
    orders: shared.orders,
    seedOrderIds: shared.seedOrderIds,
    callLog: [],
    get nextOrderNumber() { return shared.nextOrderNumber; },
    set nextOrderNumber(v) { shared.nextOrderNumber = v; },
  };
}

/** Đơn mà trang demo hiển thị ở cột "Đơn hàng": báo giá gần nhất, rồi đơn đã đặt / đã huỷ. */
interface OrderView {
  stage: "quoted" | "placed" | "cancelled";
  quote: Quote;
  orderId?: string;
  customer?: { name: string; phone: string; address?: string };
}
interface Session { agent: Agent; state: BackendState; turns: number; costUsd: number; lastActive: number; busy: boolean; order?: OrderView }

const viewOf = (o: Order): OrderView => ({
  stage: o.status === "cancelled" ? "cancelled" : "placed",
  quote: o.quote, orderId: o.id, customer: o.customer,
});

/** Cập nhật đơn đang hiển thị từ các lời gọi backend của lượt vừa xong (chỉ đọc, không gọi lại backend). */
function updateOrderView(s: Session, calls: BackendState["callLog"]) {
  for (const c of calls) {
    if (!c.ok) continue;
    if (c.method === "quoteOrder") {
      const q = calculateQuote(data, c.args[0] as OrderDraft); // tính lại không ghi log, cùng kết quả agent thấy
      if (q.ok) s.order = { stage: "quoted", quote: q.data };
    } else if (c.method === "placeOrder") {
      const phone = normalizePhone((c.args[1] as { phone?: string })?.phone ?? "");
      const mine = [...shared.orders.values()].filter((o) => !shared.seedOrderIds.has(o.id) && o.customer.phone === phone);
      const newest = mine.sort((a, b) => Number(b.id.slice(4)) - Number(a.id.slice(4)))[0];
      if (newest) s.order = viewOf(newest);
    } else if (c.method === "getOrder" || c.method === "cancelOrder") {
      const o = shared.orders.get(String(c.args[0]).toUpperCase());
      if (o) s.order = viewOf(o);
    }
  }
}

/** Thông tin cho trang demo. Đọc thẳng dữ liệu quán, không đi qua agent. */
function publicInfo() {
  const info = new RestaurantBackend(sessionState()).getRestaurantInfo();
  return {
    name: info.name, address: info.address, hotline: info.hotline, localTime: info.localTime,
    acceptingOrders: info.acceptingOrders, hours: info.hours,
    deliveryZones: info.deliveryZones, deliveryMinSubtotal: info.deliveryMinSubtotal,
    deliveryMinutes: info.deliveryMinutes, pickupReadyMinutes: info.pickupReadyMinutes,
    promotions: info.promotions, allergenNames: info.allergenNames,
    menu: data.menu.map(({ aliases: _a, ...m }) => m),
  };
}
const sessions = new Map<string, Session>();

async function closeSession(id: string) {
  const s = sessions.get(id);
  sessions.delete(id);
  await s?.agent.close?.().catch(() => undefined);
}

setInterval(() => {
  const cutoff = Date.now() - SESSION_TTL_MIN * 60_000;
  for (const [id, s] of sessions) if (s.lastActive < cutoff && !s.busy) void closeSession(id);
}, 60_000).unref();

const log = (event: Record<string, unknown>) => console.log(JSON.stringify({ ts: new Date().toISOString(), ...event }));

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<any> {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 20_000) throw new Error("body too large");
  }
  return JSON.parse(raw || "{}");
}

async function handleChat(req: IncomingMessage, res: ServerResponse) {
  let body: { sessionId?: unknown; message?: unknown };
  try { body = await readJson(req); } catch { return send(res, 400, { error: "JSON không hợp lệ" }); }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message || message.length > MAX_MESSAGE_CHARS) return send(res, 400, { error: `message phải là chuỗi 1–${MAX_MESSAGE_CHARS} ký tự` });

  let sessionId = typeof body.sessionId === "string" && body.sessionId ? body.sessionId : randomUUID();
  let s = sessions.get(sessionId);
  if (!s) {
    if (typeof body.sessionId === "string" && body.sessionId) sessionId = randomUUID(); // session cũ đã hết hạn: mở cái mới, không nhận id do client tự đặt
    const state = sessionState();
    s = { agent: await createAgent({ backend: new RestaurantBackend(state), now: nowVN(), conversationId: sessionId }), state, turns: 0, costUsd: 0, lastActive: Date.now(), busy: false };
    sessions.set(sessionId, s);
  }
  if (s.busy) return send(res, 409, { error: "Lượt trước của hội thoại này chưa xong" });
  if (s.turns >= MAX_TURNS || s.costUsd >= MAX_COST_USD) {
    const reply = `Dạ cuộc trò chuyện đã khá dài, anh/chị vui lòng gọi hotline ${data.hotline} để bên em hỗ trợ tiếp nhé.`;
    log({ event: "limit", sessionId, turns: s.turns, costUsd: s.costUsd });
    return send(res, 200, { sessionId, reply, turn: s.turns, costUsd: Number(s.costUsd.toFixed(5)), limited: true });
  }

  s.busy = true;
  shared.now = nowVN();
  const logStart = s.state.callLog.length;
  const started = performance.now();
  try {
    const { reply, usage } = await s.agent.respond(message);
    const t = summarizeUsage(pricing, usage);
    s.turns += 1;
    s.costUsd += t.costUsd;
    s.lastActive = Date.now();
    const calls = s.state.callLog.slice(logStart);
    updateOrderView(s, calls);
    const turnInfo = {
      latencyMs: Math.round(performance.now() - started),
      tools: calls.map((c) => `${c.method}${c.ok ? "" : "!"}`),
      apiCalls: t.apiCalls, inputTokens: t.inputTokens, outputTokens: t.outputTokens,
      cacheWrite: t.cacheCreationInputTokens, cacheRead: t.cacheReadInputTokens,
      costUsd: Number(t.costUsd.toFixed(5)),
    };
    log({ event: "turn", sessionId, turn: s.turns, ...turnInfo, sessionCostUsd: Number(s.costUsd.toFixed(5)) });
    // `debug` để trang demo hiện phần "hậu trường": tool đã gọi (kèm tham số rút gọn), token, chi phí.
    const debug = { ...turnInfo, calls: calls.map((c) => ({ method: c.method, ok: c.ok, args: JSON.stringify(c.args).slice(1, -1).slice(0, 160) })) };
    send(res, 200, { sessionId, reply, turn: s.turns, costUsd: Number(s.costUsd.toFixed(5)), debug, order: s.order ?? null });
  } catch (err) {
    log({ event: "error", sessionId, error: String(err) });
    send(res, 500, { error: "Lỗi hệ thống" });
  } finally {
    s.busy = false;
  }
}

const server = createServer((req, res) => {
  if (req.method === "GET" && (req.url === "/" || req.url === "/index.html")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    return void res.end(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "public/index.html")));
  }
  if (req.method === "GET" && req.url === "/api/info") { shared.now = nowVN(); return send(res, 200, publicInfo()); }
  if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true, sessions: sessions.size, agent: AGENT_PATH });
  if (req.method === "POST" && req.url === "/chat") return void handleChat(req, res);
  send(res, 404, { error: "not found" });
});

server.listen(PORT, () => log({ event: "start", port: PORT, agent: AGENT_PATH, maxTurns: MAX_TURNS, maxCostUsd: MAX_COST_USD }));

for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.on(sig, async () => {
    server.close();
    await Promise.all([...sessions.keys()].map(closeSession));
    process.exit(0);
  });
