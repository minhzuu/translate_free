# Deploy và vận hành

Phần code/CI có thể chạy production build local. Repo GitHub đã kết nối; project Vercel và Redis production chưa được xác minh. Chưa có URL production để kiểm tra; không coi build local hoặc E2E mock là đã deploy.

Giao diện hiện tại là audio → tự tạo transcript → nghe lại đồng bộ, bật Tiếng Việt nếu cần → copy → Xong/reset. Không có lịch sử/JSON hoặc xuất file trong UI; xem [luồng phiên hiện tại](./session-workflow.md).

## Kiểm tra trước khi đưa lên mạng

```powershell
npm ci
npx playwright install chromium
npm run check:release
npm audit --audit-level=high
```

`check:release` chạy lint, typecheck, unit/integration test, build, E2E Chromium và quét secret trong `.next/static`. E2E tự khởi động production server riêng ở `127.0.0.1:3100`, xóa cấu hình provider/Redis khỏi môi trường test và mock các endpoint gọi provider. Không chạy thêm một server khác trên cổng này. Chúng kiểm tra UI/IndexedDB thực, không chứng minh API hoặc deployment production đang hoạt động. CI không cần secret thực và dùng sentinel để phát hiện credentials bị đưa vào client bundle.

Trace/screenshot khi E2E lỗi nằm ở `test-results/e2e`; GitHub Actions giữ artifact tối đa 7 ngày. Fixture của bộ test không chứa dữ liệu người dùng. Không đưa backup project riêng vào artifact hoặc issue. `.env*` (trừ `.env.example`), `.vercel`, log, backup thử và kết quả browser bị Git bỏ qua.

## Tạo GitHub repository

Tạo repo trống trên tài khoản GitHub của chủ website, không thêm README/gitignore mới vì repo local đã có. Sau khi đăng nhập Git trên máy, dùng URL repo thật:

```powershell
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin main
```

Nếu đã có `origin`, kiểm tra trước khi đổi URL. Workflow `.github/workflows/ci.yml` chạy trên push/pull request, chỉ có quyền đọc source, kiểm tra dependency ở mức high trở lên và chạy toàn bộ release check. Chỉ coi CI được xác minh trên GitHub khi có run thực tế thành công.

## Tạo project Vercel

1. Đăng nhập Vercel của chủ website, import repository vừa tạo. Tài khoản quản trị hosting này không tạo hệ thống đăng nhập cho người dùng website.
2. Chọn Next.js, thư mục repo root và Node.js **24.x**. Repo khóa major Node 24 qua `engines`; `vercel.json` bật Fluid compute, dùng `npm ci` và `npm run build`.
3. Chọn gói phù hợp mục đích sử dụng thực tế. Hobby chỉ dành cho sử dụng cá nhân, phi thương mại; chưa xác minh gói tài khoản vì chưa có project. Không bật trả phí thay chủ website.
4. Tạo Redis Upstash rồi lấy REST URL/token. Mọi instance/deployment của cùng môi trường phải dùng chung Redis để giới hạn không nhân lên theo instance. Nếu Preview/Production dùng chung Redis, chúng cũng chia sẻ ngân sách.
5. Nhập các biến trong `.env.example` vào **Production** và **Preview** phù hợp. Dùng dữ liệu môi trường riêng nếu không muốn Preview tác động audio/quota production. Giữ credentials ở server, đánh dấu sensitive khi Vercel hỗ trợ. Không dán secret vào source, chat, issue hoặc `NEXT_PUBLIC_*`.

| Biến | Cần cấu hình |
| --- | --- |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Môi trường Cloudinary đã kiểm tra |
| `CLOUDINARY_UPLOAD_PRESET` | Preset **Signed** dành cho website |
| `ASSET_TOKEN_SECRET` | Giữ nguyên key local hiện có nếu muốn các backup/audio cũ tiếp tục dùng được; ít nhất 32 byte |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Account/token Workers AI đang dùng |
| `CLOUDFLARE_TRANSCRIPTION_MODEL` | `@cf/openai/whisper-large-v3-turbo` |
| `CLOUDFLARE_TRANSLATION_MODEL` | `@cf/meta/m2m100-1.2b` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | HTTPS REST URL dạng `https://NAME.upstash.io` và token ghi; không dùng token chỉ đọc |

Thiếu/lỗi Redis production làm API gọi provider trả `503 RATE_LIMIT_UNAVAILABLE`; website và health check vẫn mở. Không tắt kiểm tra này để làm deploy trông như thành công. Chưa có secret không làm hỏng build, vì vậy build xanh chưa chứng minh cấu hình runtime đầy đủ.

6. Deploy. Với production dành cho người quen, bảo đảm domain production truy cập trực tiếp, không yêu cầu Vercel Authentication/Deployment Protection của chủ project. Nếu Preview bị Vercel bảo vệ, dùng truy cập chủ project cho bước thử Preview; không thêm login vào ứng dụng.
7. Kiểm tra URL thật:

```powershell
npm run check:deployment -- https://YOUR-SITE.vercel.app
```

Lệnh này chỉ GET trang chủ/health và kiểm tra status, content type, CSP, nosniff, chống nhúng iframe và cache health. Không gọi AI hoặc tạo/xóa audio.

8. Trên domain production, thử audio ngắn không nhạy cảm: upload → tự nhận diện → copy nội dung không timestamp → Xong → refresh về màn hình nhập. Thử thêm lỗi mạng/quota và khôi phục phiên chưa bấm Xong để xác nhận giữ checkpoint, không gọi lại chunk đã xong. Bước này dùng quota thật. Chỉ đánh dấu hoàn tất deploy khi luồng này đã qua, API không đòi login và Redis hoạt động.

Lịch sử IndexedDB phân biệt origin: `localhost`, Preview, domain `.vercel.app` và custom domain có kho khác nhau. Chuyển bằng **Sao lưu project / Khôi phục JSON**. Không đổi hostname giữa lúc kiểm tra và kết luận dữ liệu bị mất.

## Giới hạn timeout và payload

Theo tài liệu Vercel đã đối chiếu 2026-12-30, Fluid compute Hobby có giới hạn 300 giây; API nhận body mặc định 4,5 MB. Cấu hình này không cần tùy chọn body lớn/trả phí. Xem [Vercel limits](https://vercel.com/docs/functions/limitations), [duration](https://vercel.com/docs/functions/configuring-functions/duration) và [Fluid compute](https://vercel.com/docs/fluid-compute).

| Thành phần | Chính sách website |
| --- | --- |
| Upload gốc | Browser → Cloudinary trực tiếp, tối đa 25 MiB/10 phút; không qua body của Vercel |
| Body API website | JSON metadata tối đa 32 KiB, không nhận audio bytes/URL tùy ý |
| Transcription | Tối đa 28 giây/chunk, WAV mono 16 kHz dưới 1 MiB, fetch CDN 30 giây + model 45 giây |
| Translation | Tối đa 5 segment, 1.000 ký tự mỗi đoạn; model tuần tự; ngân sách lượt 190 giây tính cả xác minh asset; không bắt đầu call khi còn dưới 55 giây |
| AI routes | `maxDuration = 300`; browser đợi transcription 110 giây, translation 250 giây |
| Redis | Timeout 4 giây mỗi lần đếm, không bỏ qua lỗi backend |

Ngân sách dịch giới hạn việc **bắt đầu** call tiếp theo; call đã chạy vẫn dùng timeout transport sẵn có. Kết quả đã xong trả về cùng lỗi `TRANSLATION_TIME_BUDGET` cho phần chưa gửi; browser lưu phần thành công, dừng job và cho thử lại. Không tự gọi lại các đoạn đã lưu.

Không có background job sau response: browser đợi từng request, lưu checkpoint, rồi gửi request kế. Đóng tab có thể bỏ lỡ kết quả đang chạy; các checkpoint đã lưu vẫn còn. Trần request không phải trần Neuron/chi phí. Cấu hình hosting thực tế và header trên domain vẫn phải kiểm tra sau deploy.

## Quota và cảnh báo

```powershell
npm run check:usage
```

Lệnh chỉ đọc usage Cloudinary và in số liệu dung lượng/bandwidth/transformations/credits, không in credentials hoặc transcript, không gọi inference AI. Báo cáo provider có thể cập nhật trễ và bao gồm cả tài nguyên ngoài website. `nearLimit` bật từ 90%; đây là báo cáo khi chạy lệnh, **chưa phải cảnh báo tự động đã cài đặt**.

- Cloudinary: kiểm tra Usage và email quản trị/billing. Tài liệu ghi nhận email ở 90% và khi hết lượng được cấp; soft limit không bảo đảm ngừng ngay ở 100%. Chưa xác minh địa chỉ nhận email của tài khoản. Xem [Usage Data](https://cloudinary.com/documentation/programmable_media_asset_usage_data).
- Workers AI: chủ dự án xác nhận **Free, chưa bật Paid**; có 10.000 Neuron/ngày UTC. Không bật Paid để vượt quota. Theo dõi tổng ngày ở [Workers AI dashboard](https://dash.cloudflare.com/?to=/:account/workers/ai); inference token không cung cấp số dư tổng ngày. Free từ chối khi hết mức; reset 07:00 giờ Việt Nam. Xem [pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/).
- Website: ngân sách chung 30 provider operation/phút và 500/24 giờ; tính cả lỗi, không bảo đảm luôn nằm dưới Neuron miễn phí, và không giới hạn riêng một người dùng. Redis phải tồn tại xuyên instance/redeploy.
- Vercel: xem Usage/Observability, lỗi 429/5xx và duration. Hobby bị tạm ngừng khi chạm giới hạn miễn phí; Spend Management tùy chỉnh thuộc các gói đủ điều kiện. Chưa có tài khoản nên chưa thiết lập thông báo/ngân sách ở dashboard. Xem [plans](https://vercel.com/docs/plans) và [spend management](https://vercel.com/docs/spend-management).

Khi usage tăng bất thường, tạm dừng project trong Vercel và kiểm tra Cloudinary/quota trước khi tiếp tục. Không tăng cap hoặc bật thanh toán tự động để xử lý lỗi 429.

## Xử lý lỗi và rollback

| Triệu chứng | Kiểm tra |
| --- | --- |
| `RATE_LIMIT_UNAVAILABLE` | REST URL/token Redis ở đúng môi trường, token có quyền ghi và Redis hoạt động; redeploy sau khi đổi env |
| `CONFIGURATION_ERROR` | Điền biến được nêu tên trong lỗi; không ghi giá trị env vào log |
| `ORIGIN_NOT_ALLOWED` | Gọi API cùng origin HTTPS/domain hiện tại, không gọi thẳng domain Preview từ trang production |
| `PROVIDER_QUOTA_EXCEEDED` | Giữ checkpoint và chờ quota Free đặt lại; không retry liên tục |
| `TRANSLATION_TIME_BUDGET` | Các đoạn đã xong được lưu; tiếp tục đoạn chưa dịch sau khi provider ổn định |
| `FUNCTION_INVOCATION_TIMEOUT` | Kiểm tra Fluid compute, maxDuration và độ trễ CDN/Redis/model; không gửi cả audio qua API |
| Audio cũ không nghe được | Kiểm tra đúng Cloudinary environment, key `ASSET_TOKEN_SECRET` ổn định và asset chưa bị xóa |
| Lịch sử trống trên domain mới | Khác origin/browser; khôi phục file `.project.json` riêng, không phải JSON transcript |

Khi một deployment mới lỗi, dùng Vercel Deployments để promote/rollback về deployment tốt trước đó và chạy lại `check:deployment`. Giữ nguyên Redis, credentials/key ký và audio Cloudinary. Phiên Phase 7 không thay schema IndexedDB nên không có migration local cần chạy ngược. Không xóa dữ liệu trình duyệt để sửa lỗi server. Nếu chưa có deployment tốt để rollback, pause project rồi sửa và redeploy.

Không log request body, bearer token, URL playback ký, nội dung transcript hoặc raw provider errors. Khi cần báo lỗi, chỉ lưu mã lỗi/status/thời điểm và phần route đã lọc. CSP hiện cho phép inline script cho bootstrap Next/theme; không có nonce CSP. Tính năng công khai vẫn dựa vào server validation/capability của từng asset và giới hạn chung, không dựa vào đăng nhập.
