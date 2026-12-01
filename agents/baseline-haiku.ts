/**
 * Naive baseline: Messages API, whole menu pasted into the system prompt, NO tools, NO caching.
 * It can chat about the menu but can never place or cancel an order, so it scores low.
 * Your agent should beat it on score AND on cost per correct order.
 *
 *   npm run eval -- --agent examples/naive-messages-api-agent.ts --only S01,S07
 */
import Anthropic from "@anthropic-ai/sdk";
import type { CreateAgent, UsageRecord } from "../src/contract";
import { fromMessagesApiUsage } from "../src/helpers/usage-helpers";

const MODEL = "claude-haiku-5-5";
const client = new Anthropic();

export const createAgent: CreateAgent = ({ backend, now }) => {
  const info = backend.getRestaurantInfo();
  const menu = backend.getMenu();
  const system = `Bạn là nhân viên nhắn tin của nhà hàng ${info.name}. Giờ hiện tại: ${now}.
Thông tin nhà hàng: ${JSON.stringify(info)}
Thực đơn: ${JSON.stringify(menu)}`;
  const messages: Anthropic.MessageParam[] = [];

  return {
    async respond(customerMessage) {
      messages.push({ role: "user", content: customerMessage });
      const response = await client.messages.create({
        model: MODEL,
        max_tokens: 4000,
        system,
        messages,
        output_config: { effort: "low" },
      });
      const reply = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      messages.push({ role: "assistant", content: response.content });
      const usage: UsageRecord[] = [fromMessagesApiUsage(MODEL, response.usage)];
      return { reply, usage };
    },
  };
};
