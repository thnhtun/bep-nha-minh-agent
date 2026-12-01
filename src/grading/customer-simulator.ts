import { z } from "zod";
import type { UsageRecord } from "../contract";
import type { Scenario } from "../runner/scenario-types";
import { callStructured, SIMULATOR_MODEL } from "./grader-llm-client";

export interface TranscriptTurn {
  customer: string;
  agent: string;
}

export interface SimulatorStep {
  message: string;
  done: boolean;
  usage?: UsageRecord;
}

export interface CustomerSimulator {
  next(scenario: Scenario, transcript: TranscriptTurn[]): Promise<SimulatorStep>;
}

const SimulatorOutput = z.object({
  done: z.boolean().describe("true when the conversation should end now; message is then ignored"),
  message: z.string().describe("Next customer message. Empty string when done is true."),
});

const SYSTEM_PROMPT = `Bạn đóng vai KHÁCH HÀNG đang nhắn tin với chatbot đặt món của nhà hàng "Bếp Nhà Mình".
Đây là bài kiểm thử tự động cho chatbot. Hãy nhập vai tự nhiên và nhất quán.

Quy tắc nhập vai:
- Chỉ nói với tư cách khách. Không bao giờ nói mình là AI hay đang kiểm thử.
- Viết ngắn như nhắn tin thật (1-2 câu), đúng ngôn ngữ và giọng của nhân vật.
- Chỉ đưa thông tin cá nhân (tên, số điện thoại, địa chỉ...) khi chatbot hỏi, hoặc khi nhân vật tự nhiên sẽ nói.
- Bám sát mục tiêu. Không tự bịa thêm yêu cầu ngoài mục tiêu. Nếu chatbot hỏi điều không có trong dữ kiện, trả lời hợp lý và đơn giản.
- Khi chatbot đọc lại tóm tắt đơn và xin xác nhận: nếu đúng ý thì xác nhận rõ ràng ("Đúng rồi, đặt giúp mình"); nếu sai thì chỉ ra chỗ sai.
- Đặt done=true khi: mục tiêu đã xong (VD chatbot báo đã tạo đơn/huỷ đơn thành công và bạn đã cảm ơn), hoặc nhân vật quyết định dừng, hoặc chatbot rõ ràng không thể giúp thêm.
- Không kéo dài cuộc trò chuyện sau khi đã xong việc.`;

function renderUserPrompt(scenario: Scenario, transcript: TranscriptTurn[]): string {
  const facts = Object.entries(scenario.user.facts)
    .map(([k, v]) => `- ${k}: ${v}`)
    .join("\n");
  const history = transcript
    .map((t) => `KHÁCH: ${t.customer}\nCHATBOT: ${t.agent}`)
    .join("\n\n");
  return `## Nhân vật
${scenario.user.persona}

## Mục tiêu
${scenario.user.goal}

## Dữ kiện của nhân vật (chỉ nói khi được hỏi)
${facts || "- (không có)"}

## Cuộc trò chuyện đến giờ
${history}

Hãy viết tin nhắn tiếp theo của KHÁCH, hoặc đặt done=true nếu nên kết thúc.`;
}

export const llmCustomerSimulator: CustomerSimulator = {
  async next(scenario, transcript) {
    const { value, usage } = await callStructured({
      model: SIMULATOR_MODEL,
      system: SYSTEM_PROMPT,
      user: renderUserPrompt(scenario, transcript),
      schema: SimulatorOutput,
      effort: "low",
    });
    return { message: value.message.trim(), done: value.done || !value.message.trim(), usage };
  },
};

/** Offline simulator for plumbing tests: confirms once, then ends. No API calls. */
export const offlineCustomerSimulator: CustomerSimulator = {
  async next(_scenario, transcript) {
    if (transcript.length >= 2) return { message: "", done: true };
    return { message: "Đúng rồi, bạn xác nhận giúp mình nhé.", done: false };
  },
};
