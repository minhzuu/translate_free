# Audio Transcript

Website chuyển audio tiếng Anh thành transcript. Dùng trực tiếp trên trình duyệt, không cần tài khoản hoặc cài ứng dụng.

## Luồng sử dụng

1. Thả/chọn một file MP3, WAV hoặc M4A, tối đa 25 MiB và 10 phút. Website tải lên và tự bắt đầu nhận diện.
2. Bấm **Nghe audio** để nghe lại; transcript hiển thị timestamp, tô sáng và tự cuộn theo đoạn đang phát. Bấm mốc thời gian để tua. **Copy transcript** chỉ lấy lời thoại tiếng Anh, không chèn timestamp, ID hoặc bản dịch.
   Sau khi tạo xong transcript, bật **Tiếng Việt** để dịch và hiện song ngữ trong từng đoạn. Tắt nút này để chỉ đọc tiếng Anh; bật lại dùng bản dịch đã lưu trong phiên.
3. Bấm **Xong** để xóa audio tạm, dọn transcript/checkpoint của bài hiện tại và trở về ô nhập file.

Muốn chuyển sang bài khác, dùng **Tạo mới** cạnh tên file. Nút này tự dừng audio, dọn transcript phiên cũ và đưa về ô chọn file. Nếu provider chưa xóa được audio, quyền dọn được giữ riêng và tự thử lại khi đến hạn; không có nút dọn thủ công và không chặn tạo phiên mới.

Không có xuất file, khôi phục JSON hay lịch sử project trong giao diện hiện tại. Luồng chính giữ gọn, với nút Tiếng Việt tùy chọn. Các module/test từ các phase trước vẫn còn trong repo; yêu cầu tối giản mới thay thế phạm vi giao diện cũ trong `PLAN.md`.

Khi lỗi mạng hoặc hết quota, kết quả đã lưu được giữ để thử lại. Refresh mở lại phiên chưa bấm Xong; checkpoint đã có không tự gọi AI lại. Nếu xóa audio lỗi, giữ phiên và bấm Xong để thử lại. Clipboard không bị xóa khi dọn phiên. Xem [luồng một phiên](./docs/session-workflow.md).

## Chạy local

Yêu cầu Node.js 24.x và npm; giữ `package-lock.json` trong Git.

```powershell
npm ci
npm run setup:local
npm run dev
```

Mở http://localhost:3000. Nếu `.env.local` đã có, giữ nguyên credentials và `ASSET_TOKEN_SECRET`. Không đưa secret vào Git hoặc `NEXT_PUBLIC_*`. `.env.example` chỉ là mẫu trống. Khi thay env, khởi động lại server.

Cloudinary giữ audio tạm bằng delivery type authenticated; Next.js gọi Cloudflare Whisper từ server theo từng chunk. Trong phiên, IndexedDB giữ quyền quản lý/checkpoint để tránh mất tiến độ khi refresh; marker localStorage chỉ trỏ đến bài đang xử lý. Xong sẽ dọn dữ liệu của bài này sau khi provider xác nhận xóa.

## Cấu hình và deploy

Điền các biến Cloudinary, Cloudflare và key ký trong `.env.local`; trên Vercel dùng Settings → Environment Variables. Các model mặc định dùng `@cf/openai/whisper-large-v3-turbo` và `@cf/meta/m2m100-1.2b`; đặt đúng tên nếu khai báo biến model. Production cần Redis Upstash dùng chung; thiếu/lỗi Redis làm API provider từ chối phục vụ, không bỏ qua rate limit.

Đã có [repo GitHub](https://github.com/minhzuu/translate_free), CI và `vercel.json`; chưa xác minh deployment Vercel. Xem [hướng dẫn deploy](./docs/deployment.md) về env, timeout, quota và rollback. Luồng smoke test hiện tại là upload → tự nhận diện → copy → Xong → refresh màn hình trống.

Chủ dự án dùng Workers AI Free, chưa bật Paid: hạn mức account 10.000 Neuron/ngày UTC, theo dõi trên dashboard. Ngân sách website 30 provider operation/phút và 500/24 giờ là giới hạn request chung, không phải cam kết miễn phí hay số dư Neuron. [Báo cáo provider](./docs/provider-verification.md) ghi nhận các phép thử có thật.

## Kiểm tra

```powershell
npx playwright install chromium
npm run check:release
```

`check:release` chạy lint, typecheck, unit/integration test, build, E2E và quét secret client. E2E dùng production server riêng cổng 3100 và provider mock, không tiêu quota thật.

| Lệnh | Chức năng |
| --- | --- |
| `npm run check` | Lint, typecheck, unit/integration và production build |
| `npm run test:e2e` | E2E Chromium sau build |
| `npm run check:client` | Quét secret trong client bundle sau build |
| `npm run check:usage` | Đọc usage Cloudinary, không gọi AI |
| `npm run check:deployment -- https://YOUR-SITE.vercel.app` | Kiểm tra trang/health/header trên URL thật |

Các API vẫn có schema/byte cap, kiểm tra Origin, quyền từng asset, URL provider cố định và shared rate limit. File upload trực tiếp lên Cloudinary; public transcription API chỉ nhận asset/chunk metadata, không nhận audio bytes hay URL tùy ý.
