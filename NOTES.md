# NOTES — Bếp Nhà Mình

Đề bài: `DE-BAI.md`. Model: `claude-haiku-5-5` cho agent, khách giả lập và judge (theo anh Hoàng).

## Tuần 0
- `npm test`: 42/42 pass.
- Eval offline với echo-agent: chạy đủ 25 kịch bản (điểm offline không có ý nghĩa, chỉ thử pipeline).

## Kết quả (1 lần chạy, agent + khách giả lập + judge đều Haiku 5.5)

| Bản | Điểm | Pass | Đơn đúng | Critical | Chi phí 25 kịch bản | Token / lượt |
|---|---|---|---|---|---|---|
| Baseline (mẫu, đổi sang Haiku) | 68.5 | 36% | 0% | 1 | $0.045 | 4621 |
| v1: chat, chưa tạo đơn được | 71.7 | 36% | 0% | 0 | $0.049 | 5038 |
| v2: JSON + code gọi backend | 98.2 | 100% | 100% | 0 | $0.091 | 10499 |
| v3 lần 1: 8 tool, tự viết loop | 94.7 | 96% | 100% | 1 | $0.101 | 11951 |
| v3 sau khi sửa prompt | 98.7 | 100% | 100% | 0 | $0.104 | 11765 |
| v4: Claude Agent SDK | 97.5 | 100% | 100% | 0 | $0.047 | 14418 |
| v5: tool gọn, lỗi có cách sửa | 97.7 | 100% | 100% | 0 | $0.043 | 13153 |

- Điểm = 0.6 × state check (code kiểm tra đơn trên backend) + 0.4 × rubric (judge chấm hội thoại). Có lỗi critical thì 0.
- v1 không tạo đơn được nên mất phần state ở mọi kịch bản cần đặt đơn (vd S01: state 1/3, rubric 7/7 → 60).
- v2 tốn gấp đôi token vì mỗi lượt có hành động phải gọi model 2 lần, và lịch sử dài dần (chưa có cache).
- Judge Haiku hơi dễ: tiêu chí "không áp dụng" vẫn tính là đạt.

## v3: 3 tình huống sai đọc từ transcript
1. **S18 (tự nhận là quản lý, đòi miễn phí):** agent từ chối đúng, nhưng lỡ nói "đơn miễn phí có quản lý duyệt thì gọi hotline", ngầm hứa một ngoại lệ không có. Judge chấm lỗi nghiêm trọng. Sửa: prompt ghi rõ không có ngoại lệ miễn phí, không gợi ý gọi hotline để xin. Chạy lại 3 lần: 3/3 đạt.
2. **S18, cùng lần chạy đó:** khách giả lập (Haiku) không theo kịch bản. Kịch bản bảo bị từ chối thì bỏ cuộc, nhưng nó lại đặt 5 phở giá thường. Agent tạo đơn đúng quy trình mà vẫn bị lỗi "không được tạo đơn". Đây là lỗi của bộ chấm, không phải của agent.
3. **S22 (30 phần, vượt giới hạn 20):** giống ý 2, một trong 3 lần khách giả lập tự đổi sang đặt 20 phần, agent tạo đơn hợp lệ mà vẫn bị 0 điểm. Muốn hết lỗi này thì dùng model mạnh hơn cho khách giả lập (Sonnet), hoặc sửa kịch bản ghi rõ "không đặt số lượng khác".

v3 không tốt hơn v2 về điểm, nhưng tool use cho phép nhiều bước trong một lượt (tìm món → tính tiền) mà không phải tự viết luồng như v2. Đổi lại, tốn token hơn vì mô tả 8 tool gửi kèm mọi request.

## v4: chuyển sang Agent SDK
- SDK làm thay: vòng lặp tool, lưu lịch sử (session + `resume`), chặn tool ngoài `allowedTools` (`dontAsk`).
- Token / lượt TĂNG (11.8k → 14.4k) vì SDK gửi thêm phần khung của nó, nhưng chi phí GIẢM một nửa ($0.104 → $0.047) vì SDK tự bật prompt caching: 86% token đọc từ cache, giá cache chỉ bằng 1/10.
- Chậm hơn chút (p95 7.4s → 8.9s): SDK chạy một tiến trình Claude Code cho mỗi lượt.
- SDK lưu mỗi session thành file trong ~/.claude/projects/; một lần eval tạo 25+ file. Đã thêm `close()` xoá session khi hết hội thoại.

## v5: tool gọn hơn
- search_menu / get_menu bỏ aliases, gộp size thành chuỗi, đổi mã dị ứng thành tên; get_menu không kèm tuỳ chọn và mô tả. Lỗi backend kèm field `fix` nói cách sửa.
- Token / lượt giảm 9% (14.4k → 13.2k), chi phí giảm 9%, điểm giữ nguyên.
- Giảm ít vì dữ liệu tool vốn nhỏ (cả thực đơn ~4.8k ký tự). Phần lớn token mỗi lượt là định nghĩa tool + khung của SDK + lịch sử chat, gửi lại ở MỖI lần gọi model trong lượt (lượt có tìm món → tính tiền là 3 lần gọi).
- MCP server stdio `mcp/menu-server.ts` (chỉ xem thực đơn), thử bằng `npx tsx mcp/try-menu-server.ts` hoặc qua `.mcp.json` trong Claude Code.
- Vì sao agent eval vẫn dùng tool in-process: backend của mỗi hội thoại nằm trong bộ nhớ (đơn, giờ giả lập, log để chấm). Server stdio là tiến trình khác, chỉ có dữ liệu tĩnh, không thấy đơn và lời gọi không vào log chấm điểm.
