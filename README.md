# AI Audio Translator

Web app luyện nghe và dịch audio Anh–Việt. Kế hoạch phát triển nằm trong [PLAN.md](./PLAN.md).

## Chạy local

Yêu cầu Node.js 24.x và npm. Repo dùng npm cùng `package-lock.json`.

```powershell
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Nếu đã có `.env.local`, giữ nguyên file đó. Mở http://localhost:3000. Trang khởi đầu và health check chạy được khi chưa có API key. Khi đổi biến môi trường, khởi động lại dev server.

## Những gì đã có

- Next.js App Router, TypeScript strict, Tailwind CSS, shadcn/ui (Base UI).
- Trang khởi đầu tiếng Việt, responsive, theme theo hệ thống và nút đổi sáng/tối.
- Loading, error boundary, trang 404 và `GET /api/health`.
- Cấu hình provider được kiểm tra khi gọi service; thiếu key không làm hỏng build.
- Cloudinary SDK và Cloudflare Workers AI REST transport chỉ được import phía server.
- Kiểu dữ liệu project/segment, lỗi API chuẩn hóa, ESLint và CI GitHub Actions.

Đây là nền dự án. Upload, transcription, translation, player, IndexedDB và export chưa được triển khai. Chưa có authentication/session hoặc rate limit. Chỉ endpoint health được mở; cần hoàn thiện bảo vệ truy cập trước khi thêm endpoint gọi provider.

## Cấu hình dịch vụ

Điền trực tiếp vào `.env.local`; file này đã bị Git bỏ qua. Không đưa token vào `NEXT_PUBLIC_*` hoặc commit credentials.

| Biến | Mục đích |
| --- | --- |
| `CLOUDINARY_CLOUD_NAME` | Cloud name của môi trường Cloudinary |
| `CLOUDINARY_API_KEY` | API key phía server |
| `CLOUDINARY_API_SECRET` | API secret phía server |
| `CLOUDINARY_UPLOAD_PRESET` | Tên signed upload preset dành cho ứng dụng |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID gồm 32 ký tự hex |
| `CLOUDFLARE_API_TOKEN` | Token có quyền gọi Workers AI trong account |
| `CLOUDFLARE_TRANSCRIPTION_MODEL` | Mặc định `@cf/openai/whisper-large-v3-turbo` |
| `CLOUDFLARE_TRANSLATION_MODEL` | Mặc định `@cf/meta/m2m100-1.2b` |
| `APP_ACCESS_PASSWORD` | Dự trù cho tính năng bảo vệ truy cập; chưa sử dụng |
| `SESSION_SECRET` | Dự trù cho session; chưa sử dụng |

`runWorkersAi(task, input)` trả về `unknown`; mỗi pipeline cần kiểm tra input/output thực tế trước khi dùng. Transport có timeout 45 giây, không tự retry và không trả raw provider errors cho client. Cloudinary dùng `resource_type: video` cho audio khi triển khai upload.

Kiểm tra kết nối thực tế ngày 2026-12-29: Cloudinary ping và đọc signed preset thành công; M2M100 dịch Anh–Việt thành công; Whisper nhận diện câu nói thử và trả segment có timestamp. Đây là kiểm tra kết nối trực tiếp với provider; luồng xử lý audio trong ứng dụng chưa triển khai. Quota, giới hạn audio và độ đồng bộ trên file dài chưa được xác minh. Các biến mật khẩu/session hiện chưa tạo cơ chế bảo vệ truy cập.

## Lệnh phát triển

| Lệnh | Chức năng |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run lint` | Kiểm tra ESLint |
| `npm run typecheck` | Sinh route types và kiểm tra TypeScript |
| `npm run build` | Build production |
| `npm start` | Chạy bản production sau khi build |
| `npm run check` | Lint, typecheck và build |

CI chạy `npm ci` và `npm run check`, không cần provider credentials. Chưa có bộ test cho pipeline audio vì các pipeline chưa được triển khai.

## Cấu trúc

```text
src/
  app/                  # Layout, trang khởi đầu, loading/error/404
    api/health/         # Liveness; không gọi provider hoặc trả cấu hình
  components/           # Theme và các component shadcn/ui
  lib/                  # Env, lỗi API, tiện ích giao diện
  services/
    cloudinary/         # Cloudinary SDK server-only
    cloudflare/         # Workers AI REST transport server-only
  types/                # AudioProject và Segment
```

## Git và triển khai

Repo local đã được khởi tạo Git. Chưa cấu hình remote GitHub hoặc triển khai Vercel. Có thể import repo vào Vercel với preset Next.js, Node.js 24 và build command `npm run build`; nhập biến môi trường qua phần Settings của dự án khi tích hợp provider.

Trước khi triển khai xử lý audio, hoàn thiện các mục bảo vệ truy cập và kiểm thử provider còn mở trong Phase 1 của `PLAN.md`.

## Tài liệu tham khảo

- [Next.js installation](https://nextjs.org/docs/app/getting-started/installation)
- [shadcn/ui](https://ui.shadcn.com/docs/installation/next)
- [Cloudinary Node.js SDK](https://cloudinary.com/documentation/node_integration)
- [Cloudflare Whisper](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/)
- [Cloudflare M2M100](https://developers.cloudflare.com/workers-ai/models/m2m100-1.2b/)
