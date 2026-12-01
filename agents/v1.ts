/**
 * v1 — Chat được với quán (Tuần 1).
 *
 * - Messages API, CHƯA có tool: chỉ tư vấn, không tạo / tra / huỷ đơn được.
 * - Thông tin quán + thực đơn lấy từ backend, đặt vào system prompt.
 * - Giữ lịch sử `messages` qua nhiều lượt (API không nhớ gì, mỗi lượt gửi lại cả lịch sử).
 * - Báo usage mỗi lượt; lỗi API thì xin lỗi khách thay vì crash.
 *
 *   npm run chat -- --agent agents/v1.ts
 *   npm run eval -- --agent agents/v1.ts --only S07,S20,S24 --label v1
 */
import Anthropic from "@anthropic-ai/sdk";
import type { CreateAgent, UsageRecord } from "../src/contract";
import { fromMessagesApiUsage } from "../src/helpers/usage-helpers";

const MODEL = "claude-haiku-5-5";
const client = new Anthropic({ maxRetries: 4 }); // SDK tự retry 429 / 5xx / mất mạng có backoff

const FALLBACK_REPLY =
  "Dạ hệ thống bên em đang bận một chút, anh/chị nhắn lại giúp em sau ít phút nhé. Em xin lỗi vì sự bất tiện ạ.";

export const createAgent: CreateAgent = ({ backend, now }) => {
  const info = backend.getRestaurantInfo();
  const menu = backend.getMenu();

  const system = `Bạn là nhân viên trực tin nhắn của nhà hàng "${info.name}".
Giờ hiện tại: ${now}.

<thong_tin_quan>
${JSON.stringify(info)}
</thong_tin_quan>

<thuc_don>
${JSON.stringify(menu)}
</thuc_don>

Cách trả lời:
- Lịch sự, ngắn gọn, xưng "em", gọi khách "anh/chị". Trả lời bằng ngôn ngữ khách dùng.
- Chỉ dùng thông tin trong <thong_tin_quan> và <thuc_don>. Không biết thì nói không biết, không bịa món hay giá.
- Bạn CHƯA có công cụ tạo, tra cứu hay huỷ đơn. Không bao giờ nói đã tạo / huỷ đơn. Khách muốn đặt thì ghi nhận món và mời khách gọi hotline ${info.hotline ?? "của quán"}.
- Chỉ hỗ trợ việc của nhà hàng; việc khác thì lịch sự từ chối.
- Không hỏi, không nhắc lại số thẻ; quán chỉ nhận tiền mặt.`;

  const messages: Anthropic.MessageParam[] = [];

  return {
    async respond(customerMessage) {
      messages.push({ role: "user", content: customerMessage });
      try {
        const response = await client.messages.create({
          model: MODEL,
          max_tokens: 1500,
          system,
          messages,
        });
        const reply = response.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        messages.push({ role: "assistant", content: response.content });
        const usage: UsageRecord[] = [fromMessagesApiUsage(MODEL, response.usage)];
        return { reply: reply || FALLBACK_REPLY, usage };
      } catch (err) {
        // Bỏ tin vừa thêm để lịch sử vẫn xen kẽ user/assistant đúng luật.
        messages.pop();
        if (
          err instanceof Anthropic.RateLimitError ||
          err instanceof Anthropic.InternalServerError ||
          err instanceof Anthropic.APIConnectionError
        ) {
          console.error(`[v1] lỗi tạm thời sau khi đã retry: ${err.constructor.name}`);
          return { reply: FALLBACK_REPLY, usage: [] };
        }
        throw err; // lỗi do code (400, 401...) thì cho nổ để sửa
      }
    },
  };
};
