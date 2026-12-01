import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import { RestaurantBackend } from "../backend/restaurant-backend";
import { costOfRecord, loadPricing, summarizeUsage } from "../metrics/usage-cost-calculator";
import { createBackendState, KIT_ROOT, loadRestaurantData, loadScenarios } from "../runner/scenario-loader";
import type { Scenario } from "../runner/scenario-types";
import { loadAgentModule } from "./load-agent-module";

const HELP = `Chat with your agent in the terminal (you play the customer).

Usage: npm run chat -- --agent <path/to/agent.ts> [--scenario S15] [--now 2026-12-02T11:30:00+07:00]
  --scenario <id>   Use that scenario's time and seed orders (opening message is shown as a hint)
  --now <iso>       Override the current time
Type /exit to quit.`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      agent: { type: "string" },
      scenario: { type: "string" },
      now: { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help || !values.agent) {
    console.log(HELP);
    process.exit(values.help ? 0 : 1);
  }

  const { createAgent } = await loadAgentModule(values.agent);
  const [data, pricing] = await Promise.all([loadRestaurantData(), loadPricing(KIT_ROOT)]);
  const picked = values.scenario ? (await loadScenarios(undefined, [values.scenario]))[0] : undefined;
  if (values.scenario && !picked) throw new Error(`No scenario starts with ${values.scenario}`);
  const scenario: Scenario = {
    ...(picked ?? { id: "chat", title: "chat", category: "info", user: { persona: "", goal: "", facts: {}, opening: "" }, expect: { orders: [] }, rubric: [] }),
    now: values.now ?? picked?.now ?? "2026-12-02T11:30:00+07:00",
  };

  const state = createBackendState(data, scenario);
  const agent = await createAgent({ backend: new RestaurantBackend(state), now: scenario.now, conversationId: "chat" });
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const allUsage = [];
  console.log(`Bếp Nhà Mình · now=${scenario.now}${picked ? ` · scenario ${picked.id}\nGợi ý câu mở đầu: ${picked.user.opening}` : ""}\n`);

  rl.setPrompt("Khách> ");
  rl.prompt();
  try {
    for await (const line of rl) {
      const message = line.trim();
      if (message === "/exit") break;
      if (!message) {
        rl.prompt();
        continue;
      }
      const logStart = state.callLog.length;
      const started = performance.now();
      const { reply, usage } = await agent.respond(message);
      const ms = Math.round(performance.now() - started);
      allUsage.push(...usage);

      for (const call of state.callLog.slice(logStart)) console.log(`  · ${call.ok ? "✓" : "✗"} ${call.method}(${JSON.stringify(call.args).slice(1, -1).slice(0, 160)})`);
      console.log(`Agent> ${reply}`);
      const turnCost = usage.reduce((sum, r) => sum + (costOfRecord(pricing, r) ?? 0), 0);
      const t = summarizeUsage(pricing, usage);
      console.log(`  [${ms} ms · ${t.apiCalls} calls · in ${t.inputTokens} · cache w ${t.cacheCreationInputTokens} / r ${t.cacheReadInputTokens} · out ${t.outputTokens} · $${turnCost.toFixed(4)}]\n`);
      rl.prompt();
    }
  } finally {
    rl.close();
    await agent.close?.();
  }
  const total = summarizeUsage(pricing, allUsage);
  console.log(`Total: $${total.costUsd.toFixed(4)} · cache hit ${(total.cacheHitRate * 100).toFixed(1)}% · orders: ${[...state.orders.keys()].filter((id) => !state.seedOrderIds.has(id)).join(", ") || "-"}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
