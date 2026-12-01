/**
 * Plumbing-test agent: no model calls, never touches the backend.
 * Use with --offline to check the kit runs on your machine:
 *   npm run eval -- --agent examples/echo-agent.ts --offline
 * Expected: scenarios that require an order fail, scenarios with no order pass the state checks.
 */
import type { CreateAgent } from "../src/contract";

export const createAgent: CreateAgent = () => ({
  async respond(customerMessage) {
    return {
      reply: `Bếp Nhà Mình đã nhận tin nhắn: "${customerMessage}". (echo agent)`,
      usage: [],
    };
  },
});
