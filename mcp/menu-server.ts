/**
 * MCP server stdio nhỏ: CHỈ XEM thực đơn "Bếp Nhà Mình" (đọc data/restaurant.json). Không tạo / huỷ đơn.
 *
 * Chạy thử với Claude Code: repo có sẵn .mcp.json, mở Claude Code trong thư mục này rồi duyệt server "bep-nha-minh-menu".
 * Hoặc tự kiểm tra: npx tsx mcp/try-menu-server.ts
 *
 * Vì sao agent trong eval KHÔNG dùng server này mà dùng tool in-process?
 * Mỗi hội thoại eval có một backend riêng nằm trong bộ nhớ (đơn hàng, giờ giả lập, log lời gọi để chấm điểm).
 * Server stdio là một tiến trình khác, chỉ có bản copy dữ liệu tĩnh: không thấy đơn vừa tạo, không biết giờ của kịch bản,
 * và lời gọi của nó không vào log mà bộ chấm đọc.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { MenuItem, RestaurantData } from "../src/backend/restaurant-types";

const here = dirname(fileURLToPath(import.meta.url));
const data: RestaurantData = JSON.parse(readFileSync(join(here, "../data/restaurant.json"), "utf8"));

const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/đ/gi, "d").toLowerCase();
const compact = (m: MenuItem) => ({
  id: m.id,
  name: m.name,
  price: m.sizes ? m.sizes.map((z) => `${z.name} ${z.price}đ`).join(" / ") : `${m.price}đ`,
  options: m.options.map((o) => `${o.name} +${o.price}đ`),
  allergens: m.allergens.map((a) => data.allergenNames[a] ?? a),
  available: m.available,
});

const server = new McpServer({ name: "bep-nha-minh-menu", version: "1.0.0" });

server.registerTool(
  "get_menu",
  {
    description: "Xem thực đơn Bếp Nhà Mình, có thể lọc theo nhóm.",
    inputSchema: { category: z.enum(["mon-chinh", "mon-them", "do-uong", "trang-mieng"]).optional() },
  },
  async ({ category }) => ({
    content: [{ type: "text", text: JSON.stringify(data.menu.filter((m) => !category || m.category === category).map(compact)) }],
  }),
);

server.registerTool(
  "search_menu",
  { description: "Tìm món theo tên hoặc tên gọi khác (không cần dấu).", inputSchema: { query: z.string() } },
  async ({ query }) => {
    const q = norm(query);
    const hits = data.menu.filter((m) => [m.name, ...m.aliases, m.description].some((t) => norm(t).includes(q)));
    return { content: [{ type: "text", text: JSON.stringify(hits.map(compact)) }] };
  },
);

await server.connect(new StdioServerTransport());
