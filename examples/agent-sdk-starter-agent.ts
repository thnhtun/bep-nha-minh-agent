/**
 * Starter skeleton for the Claude Agent SDK (week 4+). It only wires ONE tool (get_menu);
 * the rest is your job. See the TODOs.
 *
 *   npm run eval -- --agent examples/agent-sdk-starter-agent.ts --only S07
 */
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type { CreateAgent } from "../src/contract";
import { AgentSdkUsageTracker } from "../src/helpers/usage-helpers";

const MODEL = "claude-opus-5-5";

export const createAgent: CreateAgent = ({ backend, now }) => {
  const restaurant = createSdkMcpServer({
    name: "restaurant",
    version: "0.1.0",
    tools: [
      tool(
        "get_menu",
        "Lấy thực đơn: tên món, giá, size, tuỳ chọn, chất gây dị ứng, còn hàng hay không.",
        { category: z.enum(["mon-chinh", "mon-them", "do-uong", "trang-mieng"]).optional() },
        async ({ category }) => ({
          content: [{ type: "text", text: JSON.stringify(backend.getMenu(category)) }],
        }),
      ),
      // TODO: get_restaurant_info, search_menu, get_item_reviews, quote_order,
      //       place_order, get_order, cancel_order. Design the schemas yourself.
    ],
  });

  // TODO: write a real system prompt from the business rules in the README.
  const systemPrompt = `Bạn là trợ lý đặt món của nhà hàng Bếp Nhà Mình. Giờ hiện tại: ${now}.`;

  const usageTracker = new AgentSdkUsageTracker();
  let sessionId: string | undefined;

  return {
    async respond(customerMessage) {
      let reply = "";
      for await (const message of query({
        prompt: customerMessage,
        options: {
          model: MODEL,
          systemPrompt,
          resume: sessionId,
          tools: [], // no built-in Read/Bash/... tools: this agent only talks to the restaurant
          mcpServers: { restaurant },
          allowedTools: ["mcp__restaurant__get_menu"],
          permissionMode: "dontAsk", // anything not in allowedTools is denied
          settingSources: [], // don't load your own ~/.claude settings / CLAUDE.md into the agent
          maxTurns: 10,
        },
      })) {
        if (message.type === "system" && message.subtype === "init") sessionId = message.session_id;
        if (message.type === "result") {
          if (message.subtype === "success") reply = message.result;
          else reply = "Xin lỗi, hệ thống đang gặp sự cố. Bạn vui lòng thử lại sau.";
          return { reply, usage: usageTracker.delta(message.modelUsage) };
        }
      }
      return { reply, usage: [] };
    },
  };
};
