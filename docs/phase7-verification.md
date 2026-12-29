# Phase 7 — kiểm thử và tình trạng phát hành

Kiểm tra ngày 2026-12-30 (giờ Việt Nam). **Phần code/test production local đã qua; chưa hoàn tất deploy.** Chủ dự án xác nhận chưa có repo GitHub hoặc project Vercel. Workspace chưa có remote, chưa có `.vercel/project.json`, chưa có Redis production. Chưa có URL hoặc kết quả smoke test production để báo cáo.

## Kết quả tự động

| Kiểm tra | Kết quả |
| --- | --- |
| `npm run check:release` | Thành công |
| ESLint / TypeScript | Không có lỗi hoặc lint warning |
| Unit/integration | 111/111 test qua |
| Chromium E2E | 11/11 test qua trên `next start` production build |
| Production build | Thành công |
| Client secret scan | Qua, 15 file JavaScript/source-map trong `.next/static` |
| `npm audit --audit-level=high` | 0 vulnerability được npm báo tại thời điểm kiểm tra |
| `check:deployment` trên `http://127.0.0.1:3100` | Trang chủ/health và security header đều qua |

Node/Playwright có thông báo màu terminal `NO_COLOR`/`FORCE_COLOR` trong môi trường Windows hiện tại; không có test fail. Đây không phải lint/build warning. CI GitHub đã cấu hình nhưng chưa có remote để chạy thực tế trên GitHub/Linux; local pass không thay thế CI run thật.

Các test browser dùng mock network provider và IndexedDB/UI thật. Production security test gọi API thật của bản build local (không mock route) để xác minh 403/422/413/405, header và lỗi đóng khi thiếu Redis. Server test chạy riêng cổng 3100, chủ động xóa provider/Redis credentials để không gọi dịch vụ thật hoặc tiêu quota.

## Các luồng đã kiểm tra

| Trường hợp | Bằng chứng và giới hạn |
| --- | --- |
| Luồng chính | E2E upload WAV → nhận diện → dịch → phát audio → xuất SRT song ngữ → refresh mở lại lịch sử, không gửi lại các lệnh AI |
| File rỗng/sai bytes | Browser từ chối trước request ký; unit test thêm MIME, extension, size, thời lượng >600 giây |
| Upload mất mạng | E2E giữ capability/trạng thái chưa xác minh, kiểm tra lại thành công |
| Quota nhận diện/dịch | E2E không tự retry quota, giữ transcript và cho tiếp tục tường minh; unit/integration bao phủ quota/rate limit/configuration/timeout |
| Output model sai | E2E không nhận response sai schema làm checkpoint; unit test từ chối thiếu timestamp |
| Audio im lặng | E2E kết quả rỗng vẫn hoàn tất và không mở chức năng dịch; server unit test PCM data toàn 0 không gọi Whisper, sample khác 0 vẫn gọi model |
| Audio nhiều chunk | E2E WAV 30 giây/two-chunk tạm dừng ở 1/2, refresh rồi chỉ gửi chunk còn thiếu; Phase 3 đã kiểm tra API thật MP3 66,47 giây/3 chunk |
| Xóa asset | E2E chỉ xóa sau xác nhận, dọn lịch sử; unit/integration kiểm tra capability và marker asset không khớp bị từ chối |
| Timestamp/export | Unit test offset, overlap, sắp thứ tự, timestamp hữu hạn/start < end đến mili giây, SRT/VTT/TXT/JSON, ngôn ngữ, cue rỗng và escape VTT |
| API production | Cả sáu mutating endpoint từ chối origin ngoài, URL tùy ý, JSON sai/quá 32 KiB và HTTP method sai |
| Thiếu shared limiter | Production sign API trả `503 RATE_LIMIT_UNAVAILABLE`; trang chủ/health vẫn 200 và không có login |

Không thêm stress test 25 MiB/10 phút gọi model thật vào CI. Browser mock không chứng minh chất lượng transcript; bài kiểm tra chất lượng hội thoại nói chồng/ồn tự nhiên chưa được thực hiện. Website không có phân biệt người nói.

## API thật trong Phase 7

Đã tạo hai mẫu kiểm soát bằng công cụ local, không lấy âm thanh bên ngoài, và gọi Whisper thật đúng hai lần:

- WAV PCM 16 kHz mono, 2 giây toàn số 0: API vẫn trả một segment có chữ. Đây là phát hiện hallucination, không được ghi nhận là nhận diện im lặng đúng.
- WAV khoảng 9,29 giây, hai giọng TTS David/Zira luân phiên đọc hội thoại ngắn tự viết: nhận hai segment, có nội dung cả hai lượt và timestamp hợp lệ trong thời lượng mẫu. Không kiểm tra diarization hoặc nói chồng.

Đã sửa pipeline website để nhận ra **im lặng số hoàn toàn** sau bước xác minh WAV/duration và trả chunk rỗng mà không gọi AI. Unit test xác nhận không gửi model, đồng thời sample chỉ có biên độ 1 vẫn đi qua model để tránh cắt nhầm audio nhỏ. Không dùng ngưỡng im lặng hoặc giả định mọi audio không có lời nói đều bằng 0. Nhiễu nền/nhạc/âm thanh khác 0 vẫn có thể làm model tạo chữ sai; người nghe có thể chỉnh sửa transcript.

Mẫu/log local nằm trong thư mục bỏ qua bởi Git; không commit audio hoặc transcript từ API. Không upload asset Cloudinary mới trong hai phép thử này. Các inference này có dùng quota Free thật và không được chạy tự động trong CI.

Lệnh read-only `npm run check:usage` trả Cloudinary **2,05/25 credits (8,2%)**, 258 transformations, 708.336.596 byte storage, 1.217.865.586 byte bandwidth. `last_updated` của provider là 2026-12-28; số liệu có độ trễ và bao gồm tài nguyên từ trước. Không suy ra đây là riêng website hoặc quota hiện tại chưa trừ các tác vụ mới. Tổng Neuron ngày Cloudflare vẫn chưa xác minh được bằng inference token; kiểm tra dashboard. Script usage không gọi AI.

## Sửa lỗi thời gian batch dịch

Năm call model tuần tự, timeout 45 giây/call cộng Redis và xác minh Cloudinary có thể vượt timeout browser 250 giây. Pipeline giờ tính ngân sách 190 giây từ trước xác minh asset và không bắt đầu call mới khi còn dưới 55 giây. Trả lại các kết quả đã xong; phần chưa gửi nhận `TRANSLATION_TIME_BUDGET`, browser lưu phần thành công rồi dừng job. Test clock giả xác minh không gọi model quá muộn và không bỏ kết quả thành công.

`maxDuration = 300` được khai báo ở hai AI routes theo tài liệu Next.js cài trong repo; `vercel.json` bật Fluid compute. Đã đối chiếu giới hạn công bố Vercel, nhưng chưa xác minh cấu hình/gói thực tế vì chưa có project.

## Rà soát bảo mật

Đã đọc route/service và các test: JSON strict/byte cap, nguồn gửi, capability từng asset + grant marker, URL provider cố định, không nhận URL tùy ý, redirect bị từ chối khi gọi provider, byte cap WAV, timeout và hạn mức dùng chung có Redis atomic. Không thêm account/login. Không thấy `console.log` nội dung người dùng/secret trong code ứng dụng. Quét client bundle không thấy tên/giá trị secrets đã cấu hình.

Các giới hạn còn lại đã ghi trong tài liệu: người ẩn danh có thể dùng hết ngân sách chung; trần request không phải trần tiền/Neuron; chữ ký upload không tự ràng buộc bytes và server phải xác minh/cleanup sau upload; capability trong file sao lưu riêng cấp quyền quản lý audio; CSP còn `unsafe-inline` cho bootstrap. Hạn mức 25 MiB/10 phút không được suy ra từ metadata browser đơn thuần.

## Còn lại để hoàn tất Phase 7

1. Tạo/kết nối repo GitHub của chủ website, push code và xác minh workflow thực tế thành công.
2. Tạo Redis chung và project Vercel, điền env phía server, giữ key ký hiện có, xác minh gói/runtime/timeout trên dashboard.
3. Xác nhận địa chỉ nhận cảnh báo quota Cloudinary, kiểm tra Neuron ngày Cloudflare và thiết lập thông báo/budget Vercel theo gói đủ điều kiện. Chưa có quyền dashboard để báo đã cấu hình.
4. Deploy và chạy smoke test provider thật trên domain production. Xác minh người quen mở trực tiếp được, không có login; chỉ sau đó đánh dấu Phase 7 hoàn tất.

Các bước cụ thể, deadline/payload, rollback và mã lỗi nằm trong [deployment.md](./deployment.md).
