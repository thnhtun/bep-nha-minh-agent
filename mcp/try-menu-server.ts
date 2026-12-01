/** Kiểm tra menu-server như một MCP client: liệt kê tool rồi gọi search_menu. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "try", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: "npx", args: ["tsx", "mcp/menu-server.ts"] }));
console.log("tools:", (await client.listTools()).tools.map((t) => t.name));
const res = await client.callTool({ name: "search_menu", arguments: { query: "pho bo" } });
console.log((res.content as { text: string }[])[0].text);
await client.close();
