# AI Audio Translator — Development Plan

## 1. Mục tiêu
Xây dựng web app luyện nghe tiếng Anh: tải audio lên, nhận diện lời thoại, dịch Anh–Việt theo timestamp, phát đồng bộ phụ đề, chỉnh sửa và xuất kết quả. Ưu tiên chi phí thấp và khả năng khôi phục khi xử lý lỗi.

## 2. Technology stack

| Thành phần | Công nghệ |
|---|---|
| Frontend / Backend | Next.js App Router, TypeScript, Route Handlers |
| UI | Tailwind CSS, shadcn/ui |
| Audio storage | Cloudinary (resource_type: video đối với audio) |
| Speech-to-Text | Cloudflare Workers AI REST API — @cf/openai/whisper-large-v3-turbo |
| Translation | Cloudflare Workers AI REST API — @cf/meta/m2m100-1.2b |
| Audio player | HTML5 Audio API |
| Metadata, transcript, lịch sử | IndexedDB (MVP, theo trình duyệt) |
| Deploy | Vercel |
| Source control | GitHub |

Cloudinary lưu audio gốc; IndexedDB lưu metadata, timestamp và bản dịch. Chưa cần database server hay Cloudflare Worker riêng. Next.js gọi Workers AI REST API từ server. Lịch sử không tự đồng bộ giữa thiết bị trong MVP.

## 3. Kiến trúc và luồng dữ liệu

```mermaid
flowchart TD
    A[Next.js Client] --> B[API ký upload]
    B --> A
    A -->|Signed direct upload| C[Cloudinary]
    A -->|Asset ID / chunk| D[Next.js API trên Vercel]
    D -->|Đọc audio đã xác thực| C
    D --> E[Cloudflare Whisper]
    E --> D
    D --> A
    A -->|Các nhóm segment| F[API Translate]
    F --> G[Cloudflare M2M100]
    G --> F
    F --> A
    A --> H[IndexedDB]
    C -->|Audio playback| A
```

Upload trực tiếp từ browser lên Cloudinary để tránh giới hạn request body của Vercel. Với audio dài, ưu tiên lấy từng đoạn audio từ Cloudinary bằng transformation phù hợp nếu đã kiểm chứng; phương án dự phòng là chia audio tại client bằng Web Audio API, gửi từng chunk nhỏ qua API. Không gửi URL tùy ý cho server tải xuống: chỉ sử dụng asset thuộc ứng dụng đã xác thực.

## Phase 1 — Khởi tạo dự án và cấu hình
- [x] Khởi tạo Next.js, TypeScript, Tailwind CSS, shadcn/ui, ESLint.
- [x] Tạo layout responsive, dark mode, trang chính và các trạng thái loading/error.
- [x] Tạo service Cloudinary và Cloudflare Workers AI; chuẩn hóa lỗi API.
- [x] Cấu hình biến môi trường, `.env.example`, `.gitignore`.
- [ ] Kiểm tra quyền API, model còn khả dụng, schema input/output, timestamp, giới hạn kích thước/thời lượng và quota thực tế.
- [ ] Thiết lập bảo vệ truy cập cá nhân (mật khẩu/session phía server) và giới hạn request trước khi mở endpoint ra Internet.

**Điều kiện hoàn thành:** chạy local, gọi thử thành công hai model và Cloudinary; không lộ secret trong client bundle.

**Trạng thái setup:** đã có khung dự án và transport service phía server. Kiểm tra API thật ngày 2026-12-29: Cloudinary ping thành công, preset tồn tại và ở chế độ Signed; M2M100 dịch Anh–Việt thành công; Whisper nhận diện đúng câu nói thử và trả segment có timestamp. Chưa xác minh quota, giới hạn file/thời lượng hoặc độ đồng bộ trên audio dài; chưa triển khai authentication, rate limit hoặc các endpoint xử lý audio. Phase 1 chưa hoàn thành toàn bộ.

## Phase 2 — Upload và quản lý audio trên Cloudinary
- [ ] Hỗ trợ MP3, WAV, M4A; kéo thả, kiểm tra MIME, dung lượng, thời lượng.
- [ ] API cấp chữ ký upload có thời hạn; khóa folder/preset và tham số được phép.
- [ ] Browser upload trực tiếp lên Cloudinary, hiển thị tiến trình upload thực tế.
- [ ] Lưu asset ID, public ID, version, resource type, format, duration, bytes và thông tin playback.
- [ ] Ưu tiên asset có kiểm soát truy cập; cấp URL playback có thời hạn nếu cấu hình Cloudinary hỗ trợ.
- [ ] Xác minh asset phía server trước khi transcription hoặc xóa; không tin metadata client.
- [ ] Xóa audio trên Cloudinary khi người dùng xác nhận xóa dự án; xử lý lỗi xóa và asset mồ côi.

**Điều kiện hoàn thành:** upload, phát và xóa được file thử nghiệm; file vượt giới hạn bị từ chối rõ ràng.

## Phase 3 — Speech-to-Text và timestamp
- [ ] Tích hợp Whisper Large V3 Turbo qua REST API phía server.
- [ ] Chọn ngôn ngữ English hoặc auto nếu model hỗ trợ.
- [ ] Chuẩn hóa output thực tế thành danh sách segment có start/end theo giây.
- [ ] Với file dài, chia chunk theo giới hạn đã xác minh; dùng overlap nhỏ và offset tuyệt đối.
- [ ] Ghép segment, loại trùng vùng overlap, giữ thứ tự và kiểm tra timestamp không vượt thời lượng audio.
- [ ] Xử lý tuần tự hoặc concurrency giới hạn; retry có backoff với lỗi tạm thời, không retry vô hạn khi hết quota.
- [ ] Lưu checkpoint từng chunk để tiếp tục khi refresh; không gọi lại chunk đã thành công.
- [ ] Hiển thị tiến trình theo số chunk hoàn thành; cho phép hủy các request chưa chạy.

**Điều kiện hoàn thành:** file MP3 ngắn và file nhiều chunk trả transcript đúng thứ tự, timestamp đồng bộ; lỗi giữa chừng không làm mất kết quả đã có.

## Phase 4 — Dịch song ngữ
- [ ] Tích hợp M2M100 1.2B; kiểm chứng mã ngôn ngữ theo schema model.
- [ ] Dịch Anh–Việt theo segment, giữ nguyên ID và timestamp.
- [ ] Thử nhóm câu để tăng ngữ cảnh chỉ khi có cơ chế ánh xạ kết quả tin cậy; fallback dịch riêng segment.
- [ ] Giới hạn concurrency, retry từng đoạn lỗi và cho phép dịch lại đoạn được chọn.
- [ ] Cho phép chỉnh sửa cả câu tiếng Anh và tiếng Việt; không ghi đè nội dung chỉnh sửa ngoài ý muốn.
- [ ] Hiển thị trạng thái chưa dịch, đang dịch, hoàn thành, lỗi.

**Điều kiện hoàn thành:** bản dịch khớp segment gốc, có thể sửa hoặc dịch lại mà không thay đổi timestamp.

## Phase 5 — Giao diện luyện nghe
- [ ] Một workspace chính: khu vực upload, thông tin audio, transcript song ngữ và thanh phát cố định.
- [ ] Play/pause, seek, volume, tốc độ 0.5x–2x, tua trước/sau.
- [ ] Click timestamp để phát từ đầu đoạn; highlight đoạn đang phát và tự cuộn (có thể tắt).
- [ ] Lặp đoạn hiện tại, chuyển đoạn trước/sau.
- [ ] Chế độ English / Vietnamese / song ngữ; ẩn bản dịch để luyện nghe.
- [ ] Tìm kiếm nội dung, chỉnh sửa inline, responsive và hỗ trợ bàn phím.
- [ ] Hiển thị riêng tiến trình upload, transcription, translation; giữ kết quả một phần khi lỗi.

**Điều kiện hoàn thành:** nghe và đối chiếu bản dịch trực tiếp, tua và lặp đoạn chính xác.

## Phase 6 — Lịch sử và xuất dữ liệu
- [ ] Lưu project, metadata Cloudinary, transcript, bản dịch và checkpoint vào IndexedDB.
- [ ] Mở lại project, đổi tên, xóa, khôi phục tiến trình và cấp lại URL playback khi cần.
- [ ] Xuất SRT tiếng Anh, tiếng Việt, song ngữ; VTT, TXT, JSON.
- [ ] SRT dùng timestamp HH:MM:SS,mmm; VTT dùng HH:MM:SS.mmm; kiểm tra start < end.
- [ ] Copy transcript, import lại JSON để sao lưu và phục hồi giữa trình duyệt.
- [ ] Thông báo rõ rằng xóa dữ liệu trình duyệt có thể mất lịch sử nhưng không tự xóa audio Cloudinary.

**Điều kiện hoàn thành:** refresh không mất kết quả, mở lại audio từ Cloudinary và xuất phụ đề hợp lệ.

## Phase 7 — Testing, bảo mật và deploy Vercel
- [ ] Unit test timestamp, offset, merge overlap, export SRT/VTT và validation.
- [ ] Integration test upload, transcription, translation, retry, hết quota, xóa asset.
- [ ] E2E test luồng upload → transcript → dịch → phát → export → mở lại lịch sử.
- [ ] Kiểm tra file rỗng, sai định dạng, audio im lặng, nhiều người nói, file dài và mạng gián đoạn.
- [ ] Kiểm tra quyền truy cập mọi endpoint, chống spam, SSRF, giới hạn payload, không log secret hay nội dung nhạy cảm.
- [ ] Cấu hình GitHub và Vercel, environment variables, build/lint/typecheck.
- [ ] Kiểm tra timeout và payload của Vercel theo gói thực tế; giới hạn từng request và không phụ thuộc background job sau khi response kết thúc.
- [ ] Theo dõi quota Cloudinary (storage, bandwidth, transformations) và Cloudflare Workers AI; cấu hình cảnh báo/giới hạn chi phí nếu dịch vụ hỗ trợ.
- [ ] Viết README hướng dẫn local setup, deploy, cấu hình và xử lý lỗi.

**Điều kiện hoàn thành:** deploy thành công, luồng chính chạy trên production và không có secret phía client.

## 4. API dự kiến

| Method | Endpoint | Nhiệm vụ |
|---|---|---|
| POST | /api/auth/login | Xác thực truy cập cá nhân |
| POST | /api/cloudinary/sign | Ký upload trực tiếp |
| POST | /api/cloudinary/verify | Xác minh asset đã upload |
| POST | /api/cloudinary/playback | Cấp URL playback nếu cần |
| DELETE | /api/cloudinary/asset | Xóa asset đã xác thực |
| POST | /api/transcribe | Nhận asset/chunk hợp lệ và trả segments |
| POST | /api/translate | Dịch một nhóm segment có giới hạn |
| GET | /api/health | Kiểm tra trạng thái ứng dụng, không lộ secret |

Dịch lại sử dụng `/api/translate` với một segment. Export, chỉnh sửa và thao tác player chạy ở client.

## 5. Data model

```ts
interface Segment {
  id: string;
  start: number; // seconds, absolute offset
  end: number;
  originalText: string;
  translatedText: string;
  status: 'pending' | 'processing' | 'completed' | 'error';
}
interface AudioProject {
  id: string;
  name: string;
  asset: {
    assetId: string;
    publicId: string;
    version: number;
    resourceType: 'video';
    format: string;
    duration: number;
    bytes: number;
  };
  sourceLanguage: string;
  targetLanguage: string;
  segments: Segment[];
  completedChunkIds: string[];
  status: 'uploaded' | 'transcribing' | 'translating' | 'completed' | 'partial' | 'error';
  createdAt: string;
  updatedAt: string;
}
```

## 6. Cấu trúc source code

```text
audio-translator/
  src/
    app/
      api/{auth,cloudinary,transcribe,translate,health}/
      page.tsx
      layout.tsx
      globals.css
    components/{upload,audio,transcript,history,ui}/
    services/{cloudinary,cloudflare,transcription,translation}/
    hooks/
    lib/{audio,timestamp,export,indexeddb,validation,auth}/
    types/
  tests/
  public/
  .env.example
  README.md
```

## 7. Environment variables

```env
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=
CLOUDINARY_UPLOAD_PRESET=
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
CLOUDFLARE_TRANSCRIPTION_MODEL=@cf/openai/whisper-large-v3-turbo
CLOUDFLARE_TRANSLATION_MODEL=@cf/meta/m2m100-1.2b
APP_ACCESS_PASSWORD=
SESSION_SECRET=
```

Không đưa API secret/token hoặc mật khẩu vào biến `NEXT_PUBLIC_*`. Chỉ trả về các tham số upload công khai và chữ ký ngắn hạn cần thiết.

## 8. Phạm vi MVP và quyết định kỹ thuật

- Cloudinary là nơi lưu audio; không lưu file audio trong filesystem Vercel.
- IndexedDB lưu transcript và lịch sử cục bộ; chưa có đồng bộ đa thiết bị, database server hoặc quản lý nhiều người dùng.
- Chưa triển khai thanh toán, upload video, tải YouTube, phân biệt người nói hoặc background queue riêng.
- Mục tiêu vận hành trong hạn mức miễn phí; không cam kết 0 đồng nếu vượt quota. Vercel Hobby chỉ phù hợp mục đích cá nhân, phi thương mại theo điều khoản áp dụng.
- Các model, quota, transformation Cloudinary, quyền playback và giới hạn Vercel cần xác minh bằng tài liệu hiện hành và thử nghiệm Phase 1. Plan chưa phải source code đã kiểm thử.
- Không đặt thời gian cho các phase; chỉ chuyển phase khi đạt điều kiện hoàn thành.
