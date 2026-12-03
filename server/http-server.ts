/**
 * v8 — Bọc agent thành HTTP service nhỏ.
 *
 *   POST /chat   { "sessionId"?: string, "message": string }
 *             → { "sessionId", "reply", "turn", "costUsd" }
 *   GET  /health
 *   GET  /        trang chat demo (server/public/index.html)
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

interface Session { agent: Agent; state: BackendState; turns: number; costUsd: number; lastActive: number; busy: boolean }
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
    send(res, 200, { sessionId, reply, turn: s.turns, costUsd: Number(s.costUsd.toFixed(5)), debug });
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
