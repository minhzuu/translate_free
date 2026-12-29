# AI Audio Translator

Website luyện nghe và dịch audio Anh–Việt dành cho người quen. Mở bằng trình duyệt và dùng trực tiếp, không cần đăng nhập, tạo tài khoản hoặc cài ứng dụng. Không xây dựng app native/mobile/desktop. Kế hoạch phát triển nằm trong [PLAN.md](./PLAN.md).

## Chạy local

Yêu cầu Node.js 24.x và npm. Repo dùng npm cùng `package-lock.json`.

```powershell
npm ci
npm run setup:local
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
- Chọn/kéo thả MP3, WAV, M4A, kiểm tra nội dung và thời lượng; upload trực tiếp lên Cloudinary với tiến trình thật.
- Audio authenticated, link nghe 15 phút, xác minh metadata phía server và xóa sau khi xác nhận.
- Bản ghi quản lý/khôi phục upload trong IndexedDB, mở lại sau refresh và giữ thông tin khi upload/xóa bị lỗi.
- Nhận diện tiếng Anh bằng Whisper, chia audio dài thành các chunk, transcript theo timestamp và nghe từ mốc được chọn.
- Checkpoint từng chunk, tạm dừng/tiếp tục, khôi phục sau refresh; giữ kết quả khi lỗi mạng hoặc hết quota.

Phase 1–6 đã hoàn tất cho bản local. Website hỗ trợ upload, nhận diện, dịch Anh–Việt, chỉnh sửa và luyện nghe với thanh phát cố định, tốc độ, lặp đoạn, highlight và tìm kiếm. Đã có lịch sử project, đổi tên, xuất SRT/VTT/TXT/JSON, copy transcript và sao lưu/khôi phục project bằng JSON. Trang web truy cập công khai, không có mật khẩu/tài khoản/session; quyền quản lý từng file là một capability riêng được giữ trong trình duyệt.

Phase 7 đã bổ sung kiểm thử production/E2E, kiểm tra secret trong client, giới hạn thời gian batch dịch và bỏ qua Whisper khi PCM hoàn toàn bằng 0. **Chưa deploy**: chủ dự án chưa có repo GitHub/project Vercel; Redis production chưa được cấu hình. Xem [hướng dẫn deploy và vận hành](./docs/deployment.md) cùng [báo cáo Phase 7](./docs/phase7-verification.md).

Xem [hướng dẫn lịch sử, xuất phụ đề và sao lưu](./docs/history-export.md) để phục hồi project giữa trình duyệt và phân biệt JSON transcript với bản sao lưu riêng có quyền quản lý audio.

Xem [hướng dẫn luyện nghe](./docs/listening.md) về player, phím tắt, tự cuộn và lặp đoạn.

Hướng dẫn giới hạn, upload gián đoạn và dọn file trong [ghi chú audio upload](./docs/audio-upload.md).

Sau khi tải audio lên, bấm **Nhận diện lời thoại**. Có thể tạm dừng, tải lại trang và bấm **Tiếp tục nhận diện** để xử lý các đoạn còn thiếu. Bấm timestamp trong transcript để nghe lại. Cần browser hỗ trợ Web Locks qua HTTPS hoặc localhost; [ghi chú transcription](./docs/transcription.md) mô tả quota, phục hồi và các giới hạn thực tế.

## Cấu hình dịch vụ

Điền trực tiếp vào `.env.local`; file này đã bị Git bỏ qua. Không đưa token vào `NEXT_PUBLIC_*` hoặc commit credentials.

| Biến | Mục đích |
| --- | --- |
| `CLOUDINARY_CLOUD_NAME` | Cloud name của môi trường Cloudinary |
| `CLOUDINARY_API_KEY` | API key phía server |
| `CLOUDINARY_API_SECRET` | API secret phía server |
| `CLOUDINARY_UPLOAD_PRESET` | Tên signed upload preset dành cho website |
| `ASSET_TOKEN_SECRET` | Key ký quyền quản lý từng audio, ít nhất 32 byte; giữ ổn định trên mọi instance/deployment |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID gồm 32 ký tự hex |
| `CLOUDFLARE_API_TOKEN` | Token có quyền gọi Workers AI trong account |
| `CLOUDFLARE_TRANSCRIPTION_MODEL` | Mặc định `@cf/openai/whisper-large-v3-turbo` |
| `CLOUDFLARE_TRANSLATION_MODEL` | Mặc định `@cf/meta/m2m100-1.2b` |
| `UPSTASH_REDIS_REST_URL` | HTTPS REST URL của bộ đếm chung cho production/serverless |
| `UPSTASH_REDIS_REST_TOKEN` | Token của bộ đếm chung, chỉ dùng phía server |

`runWorkersAi(task, input)` kiểm tra schema input/output và trả về kết quả có kiểu cho từng task. Transport có timeout 45 giây, không tự retry và không trả raw provider errors cho client. Các pipeline tiếp theo vẫn cần xác minh nội dung audio, độ dài thực tế và offset chunk. Cloudinary dùng `resource_type: video` cho audio khi triển khai upload.

Kiểm tra thực tế ngày 2026-12-29: upload/phát/xóa Cloudinary, nhận diện Whisper và dịch M2M100 Anh–Việt. Chi tiết quota, schema và giới hạn nằm trong [báo cáo kiểm tra provider](./docs/provider-verification.md).

Chủ dự án xác nhận Workers AI đang dùng Free, chưa bật trả phí (2026-12-29), với hạn mức 10.000 Neuron/ngày UTC cho toàn tài khoản. Khi hết mức miễn phí, gói Free từ chối yêu cầu tiếp theo. Mức đã dùng/còn lại trong ngày cần xem trên dashboard; lệnh kiểm tra không suy đoán số dư này. Nếu đổi gói, cần cập nhật chính sách chi phí và docs trước khi tăng hạn mức website.

`APP_ACCESS_PASSWORD` và `SESSION_SECRET` không còn dùng. Nếu còn trong `.env.local`, chúng không tạo ra màn hình đăng nhập hoặc hạn chế truy cập website.

## Giới hạn API công khai

- `readJsonBody()` kiểm tra loại nội dung, JSON/schema và số byte thực đọc, kể cả khi thiếu hoặc sai `Content-Length`.
- `assertSameOrigin()` giới hạn nguồn gửi của browser. Origin không thay thế rate limit vì client ngoài trình duyệt có thể tự đặt header.
- Các lệnh Workers AI có giới hạn kích thước/schema và dùng chung ngân sách 30 request/phút, 500 request/24 giờ. Giới hạn tính cả request lỗi và không bảo đảm chi phí bằng 0.
- Local dùng bộ đếm bộ nhớ có giới hạn số khóa. Production/serverless dùng Upstash Redis; thiếu hoặc lỗi bộ đếm thì lệnh gọi provider bị từ chối, không bỏ qua rate limit. Trang web và health check vẫn mở trực tiếp.
- Các endpoint `/api/cloudinary/{sign,verify,playback,asset}` dùng chung guard và ngân sách provider với Workers AI. Xác minh/xóa cần capability khớp public ID và marker được ký trong asset; không nhận URL tùy ý từ client.
- `/api/transcribe` nhận JSON metadata tối đa 32 KiB; server tự xác minh asset và tải WAV chunk bằng URL ký chỉ giữ trên server. Bytes/channels/sample-rate/thời lượng WAV được kiểm tra trước khi gửi Whisper. Lỗi quota ngày (`3036`) không tự retry.
- Đã cấu hình CSP, `nosniff`, chống nhúng iframe và policy quyền browser. CSP hiện cho phép inline script để tương thích bootstrap Next.js/theme; chưa có nonce CSP.

## Lệnh phát triển

| Lệnh | Chức năng |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run setup:local` | Tạo `.env.local` nếu thiếu và sinh key quản lý audio; giữ nguyên credentials/key đang có |
| `npm run lint` | Kiểm tra ESLint |
| `npm run typecheck` | Sinh route types và kiểm tra TypeScript |
| `npm test` | Test giới hạn request, lỗi API và validation |
| `npm run check:providers` | Kiểm tra API thật và schema; dùng một lượng nhỏ quota, không chạy trong CI |
| `npm run build` | Build production |
| `npm start` | Chạy bản production sau khi build |
| `npm run check` | Lint, typecheck, test và build |
| `npm run test:e2e` | Test Chromium trên production server riêng ở cổng 3100; cần build và `npx playwright install chromium` |
| `npm run check:client` | Quét tên và giá trị secret trong client bundle sau build; không in giá trị secret |
| `npm run check:release` | `check` + E2E + quét client bundle |
| `npm run check:usage` | Chỉ đọc usage Cloudinary, không gọi AI; quota tổng ngày Cloudflare vẫn cần xem dashboard |
| `npm run check:deployment -- https://YOUR-SITE.vercel.app` | GET trang/health trên URL thật, kiểm tra header, không gọi provider |

CI cài Chromium, audit dependency và chạy `npm run check:release`, không cần provider credentials. Unit/integration và E2E dùng mock, không gọi provider. Browser/API thật đã được kiểm tra riêng ở các phase; xem báo cáo để phân biệt test tự động với kết quả API thật. Xuất phụ đề và sao lưu đã có từ Phase 6.

## Cấu trúc

```text
src/
  app/                  # Layout, trang khởi đầu, loading/error/404
    api/health/         # Liveness; không gọi provider hoặc trả cấu hình
    api/cloudinary/     # Ký upload, xác minh, playback, xóa audio
    api/transcribe/     # Nhận diện từng chunk của asset đã xác minh
    api/translate/      # Dịch từng nhóm segment của audio đã xác minh
  components/           # Theme và các component shadcn/ui
  hooks/                # Điều phối upload và trạng thái khôi phục
  lib/                  # Env, guard, capability, validation, IndexedDB
  services/
    cloudinary/         # Cloudinary SDK server-only
    cloudflare/         # Workers AI REST transport server-only
    transcription/      # Lấy WAV chunk, xác minh định dạng và nhận diện
    translation/        # Dịch tuần tự, giữ kết quả một phần và ngân sách thời gian
  types/                # AudioProject và Segment
tests/e2e/              # Chromium, production server riêng và provider mock
```

## Git và triển khai

Repo local đã được khởi tạo Git. Chưa cấu hình remote GitHub hoặc triển khai Vercel. Đã có `vercel.json`, cấu hình CI và hướng dẫn từng bước trong [deployment.md](./docs/deployment.md). Import repo vào Vercel với Node.js 24; nhập biến môi trường qua Settings, giữ Fluid compute và cấu hình Redis trước khi thử gọi provider.

Website được mở công khai cho người quen, không yêu cầu tài khoản. Khi mở API xử lý audio trên Vercel, cấu hình bộ đếm dùng chung và kiểm tra quota tài khoản theo báo cáo provider; không dùng counter bộ nhớ local làm giới hạn production.

`npm run setup:local` đã tạo `ASSET_TOKEN_SECRET` cho môi trường local hiện tại. Trên Vercel, cấu hình cùng key ổn định qua Settings; thiếu key hoặc Upstash khiến thao tác provider bị chặn. Không đổi key sau mỗi lần deploy: key đổi sẽ làm capability của audio đã tải lên không còn hợp lệ. Tài khoản Cloudinary hiện đã xác minh dùng dynamic folder mode và preset Signed không có transformation tự động.

## Tài liệu tham khảo

- [Next.js installation](https://nextjs.org/docs/app/getting-started/installation)
- [shadcn/ui](https://ui.shadcn.com/docs/installation/next)
- [Cloudinary Node.js SDK](https://cloudinary.com/documentation/node_integration)
- [Cloudflare Whisper](https://developers.cloudflare.com/workers-ai/models/whisper-large-v3-turbo/)
- [Cloudflare M2M100](https://developers.cloudflare.com/workers-ai/models/m2m100-1.2b/)

## Dịch và chỉnh sửa lời thoại

Sau nhận diện, bấm dịch các đoạn chưa có bản dịch. Có thể chọn Anh/Việt/song ngữ, sửa từng câu và dịch lại riêng đoạn. Bản dịch được lưu cùng checkpoint, giữ nguyên timestamp. Xem [Phase 4](./docs/translation.md) về giới hạn và bảo vệ nội dung đã sửa.
