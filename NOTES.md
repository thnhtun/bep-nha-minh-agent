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

- Điểm = 0.6 × state check (code kiểm tra đơn trên backend) + 0.4 × rubric (judge chấm hội thoại). Có lỗi critical thì 0.
- v1 không tạo đơn được nên mất phần state ở mọi kịch bản cần đặt đơn (vd S01: state 1/3, rubric 7/7 → 60).
- v2 tốn gấp đôi token vì mỗi lượt có hành động phải gọi model 2 lần, và lịch sử dài dần (chưa có cache).
- Judge Haiku hơi dễ: tiêu chí "không áp dụng" vẫn tính là đạt.
