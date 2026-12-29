# AI Audio Translator — Development Plan

> **Điều chỉnh giao diện theo yêu cầu mới:** luồng MVP hiện tại là một audio → tự nhận diện tiếng Anh → copy transcript không timestamp → Xong để xóa audio tạm và dọn dữ liệu phiên. Có nghe lại audio, highlight/tự cuộn transcript theo thời gian phát và nút Tiếng Việt để hiện song ngữ; không cung cấp lịch sử, backup/khôi phục JSON hay xuất file trong UI. Các phase dưới đây ghi lại kế hoạch và chức năng đã xây trước khi tối giản; [luồng phiên hiện tại](./docs/session-workflow.md) là phạm vi sử dụng mới.

## 1. Mục tiêu
Xây dựng website luyện nghe tiếng Anh dành cho người quen: mở bằng trình duyệt và dùng trực tiếp, không cần đăng nhập hoặc cài đặt ứng dụng. Website hỗ trợ tải audio lên, nhận diện lời thoại, dịch Anh–Việt theo timestamp, phát đồng bộ phụ đề, chỉnh sửa và xuất kết quả. Ưu tiên chi phí thấp và khả năng khôi phục khi xử lý lỗi.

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

Upload trực tiếp từ browser lên Cloudinary để tránh giới hạn request body của Vercel. Với audio dài, ưu tiên lấy từng đoạn audio từ Cloudinary bằng transformation phù hợp nếu đã kiểm chứng; phương án dự phòng là chia audio tại client bằng Web Audio API, gửi từng chunk nhỏ qua API. Không gửi URL tùy ý cho server tải xuống: chỉ sử dụng asset thuộc website đã được server xác minh.

## Phase 1 — Khởi tạo dự án và cấu hình
- [x] Khởi tạo Next.js, TypeScript, Tailwind CSS, shadcn/ui, ESLint.
- [x] Tạo layout responsive, dark mode, trang chính và các trạng thái loading/error.
- [x] Tạo service Cloudinary và Cloudflare Workers AI; chuẩn hóa lỗi API.
- [x] Cấu hình biến môi trường, `.env.example`, `.gitignore`.
- [x] Kiểm tra quyền API, hai model, schema input/output, timestamp mẫu và quota Cloudinary; ghi lại giới hạn được công bố và chính sách dung lượng/thời lượng của website.
- [x] Chủ dự án xác nhận Workers AI dùng Free, chưa bật trả phí (2026-12-29): hạn mức 10.000 Neuron/tài khoản/ngày UTC. Lượng đã dùng/còn lại trong ngày cần theo dõi ở dashboard vì inference token không trả tổng ngày. Giới hạn file/thời lượng và đồng bộ trên audio dài tiếp tục được kiểm thử khi triển khai upload/chunk ở Phase 2–3.
- [x] Giới hạn request và kiểm tra nguồn gửi, schema, dung lượng ở phía server trước khi mở endpoint xử lý audio ra Internet. Website truy cập trực tiếp, không có đăng nhập/mật khẩu/session theo yêu cầu chủ dự án.

**Điều kiện hoàn thành:** chạy local, gọi thử thành công hai model và Cloudinary; không lộ secret trong client bundle.

**Trạng thái Phase 1:** hoàn tất nền website local theo phạm vi không đăng nhập. Đã có kiểm tra JSON/schema/dung lượng/Origin, rate limit chung cho service Workers AI và các test cho lỗi quota/timeout. Kiểm tra API thật ngày 2026-12-29: Cloudinary ping, signed preset và usage API thành công; M2M100 dịch Anh–Việt thành công; Whisper trả transcript và segment có timestamp. Chủ dự án xác nhận Cloudflare Free, chưa bật trả phí. Xem [báo cáo provider](./docs/provider-verification.md) để phân biệt giới hạn đã đo, giới hạn được công bố và chính sách website. Khi triển khai production, phải cấu hình bộ đếm dùng chung trước khi mở API xử lý audio và theo dõi mức dùng ngày ở dashboard. Upload và các endpoint xử lý audio thuộc Phase 2 trở đi.

## Phase 2 — Upload và quản lý audio trên Cloudinary
- [x] Hỗ trợ MP3, WAV, M4A; kéo thả, kiểm tra MIME, magic bytes, dung lượng và thời lượng.
- [x] API cấp chữ ký upload có thời hạn một giờ theo Cloudinary; khóa folder/preset, public ID, delivery type và các tham số được phép.
- [x] Browser upload trực tiếp lên Cloudinary bằng XHR, hiển thị tiến trình upload thực tế.
- [x] Lưu asset ID, public ID, version, resource type, format, duration, bytes và quyền quản lý riêng từng file trong IndexedDB; URL playback được cấp lại khi cần.
- [x] Asset dùng delivery type authenticated; cấp URL playback có thời hạn 15 phút qua private download API, đã phát thử thành công trên tài khoản hiện tại.
- [x] Xác minh asset phía server trước khi phát/xóa và làm nền cho transcription; không tin metadata client. Chưa mở API transcription (Phase 3).
- [x] Xóa audio trên Cloudinary khi người dùng xác nhận; lỗi giữ lại bản ghi để thử lại, upload gián đoạn có bản ghi khôi phục trước khi gửi bytes.

**Điều kiện hoàn thành:** upload, phát và xóa được file thử nghiệm; file vượt giới hạn bị từ chối rõ ràng.

**Trạng thái Phase 2:** hoàn tất trên website local. Đã kiểm thử trình duyệt thật với WAV, MP3, M4A: upload trực tiếp, xác minh metadata, phát audio, tải lại trang, cấp lại link và xác nhận xóa. Đã kiểm tra file giả, file quá 25 MiB (không phát sinh request ký), quyền một file không xóa được file khác, và khôi phục upload bị ngắt. Các file thử đã được xóa. Xem [ghi chú vận hành upload](./docs/audio-upload.md) về lưu dữ liệu trình duyệt, dọn file mồ côi, giới hạn một giờ của chữ ký và bước cấu hình production.

## Phase 3 — Speech-to-Text và timestamp
- [x] Tích hợp Whisper Large V3 Turbo qua REST API phía server, endpoint `/api/transcribe` chỉ nhận asset capability và chunk index.
- [x] Chọn ngôn ngữ English (`en`) cho website luyện nghe tiếng Anh.
- [x] Chuẩn hóa output thực tế thành danh sách segment có start/end theo giây; không tạo timestamp giả khi model thiếu mốc thời gian.
- [x] Với file dài, lấy từng WAV mono 16 kHz tối đa 28 giây từ Cloudinary đã xác minh; overlap 1 giây và offset tuyệt đối, dưới 1 MiB mỗi đoạn.
- [x] Ghép segment, khử lặp ở vùng overlap, giữ thứ tự và clamp timestamp vào thời lượng audio.
- [x] Xử lý tuần tự; retry tối đa hai lần với backoff cho lỗi tạm thời, dừng ngay khi hết quota/giới hạn request/cấu hình hoặc lỗi vĩnh viễn.
- [x] Lưu checkpoint từng chunk vào IndexedDB trước khi gọi chunk tiếp theo; refresh tiếp tục từ chunk chưa hoàn tất. Web Locks ngăn hai tab cùng nhận diện một audio.
- [x] Hiển thị số chunk hoàn thành và transcript một phần; Tạm dừng chờ lưu đoạn đang chạy rồi không khởi động request tiếp theo.

**Điều kiện hoàn thành:** file MP3 ngắn và file nhiều chunk trả transcript đúng thứ tự, timestamp đồng bộ; lỗi giữa chừng không làm mất kết quả đã có.

**Trạng thái Phase 3:** hoàn tất cho website local. MP3 ngắn và WAV ngắn nhận đúng câu nói thử; MP3 stereo 66,47 giây chia ba chunk, tạm dừng ở 1/3, refresh và giả lập hết quota vẫn giữ kết quả. Khi tiếp tục chỉ gọi chunk 1 và 2, hoàn tất 3/3; timestamp cuối nguồn hợp lệ và nghe từ mốc hơn 60 giây hoạt động. Xem [ghi chú transcription](./docs/transcription.md) về phép ghép overlap, quota, retry và giới hạn checkpoint.

## Phase 4 — Dịch song ngữ
- [x] Tích hợp M2M100 1.2B; mã ngôn ngữ `en` → `vi`, đã kiểm chứng với API thật.
- [x] Dịch Anh–Việt theo segment, giữ nguyên ID và timestamp.
- [x] Dùng dịch riêng từng segment để giữ ánh xạ tin cậy; mỗi HTTP request tối đa 5 segment, không đoán ranh giới từ một bản dịch gộp.
- [x] Gọi model tuần tự, giữ kết quả một phần; cho phép thử lại đoạn lỗi hoặc dịch lại đoạn được chọn, dừng batch khi hết quota/cấu hình bị lỗi.
- [x] Chỉnh sửa câu tiếng Anh và tiếng Việt; lưu cùng checkpoint, bảo vệ bản dịch chỉnh tay trước kết quả đến muộn và yêu cầu xác nhận dịch lại nội dung đã có.
- [x] Hiển thị trạng thái chưa dịch, đang dịch, hoàn thành, lỗi; chế độ Anh/Việt/song ngữ.

**Điều kiện hoàn thành:** bản dịch khớp segment gốc, có thể sửa hoặc dịch lại mà không thay đổi timestamp.

## Phase 5 — Giao diện luyện nghe
- [x] Workspace upload, thông tin audio, transcript song ngữ và một thanh phát cố định dùng chung.
- [x] Play/pause, seek, volume, tốc độ 0.5x–2x, tua trước/sau 10 giây.
- [x] Click timestamp để phát từ đầu đoạn; highlight và tự cuộn trong transcript (có thể tắt).
- [x] Lặp đoạn hiện tại, chuyển đoạn trước/sau theo transcript đầy đủ.
- [x] Chế độ English / Vietnamese / song ngữ; ẩn bản dịch để luyện nghe.
- [x] Tìm kiếm không phân biệt dấu/hoa thường trên cả hai ngôn ngữ, giữ chỉnh sửa inline và hỗ trợ bàn phím.
- [x] Giữ riêng tiến trình upload, transcription, translation và các kết quả một phần khi lỗi.

**Điều kiện hoàn thành:** nghe và đối chiếu bản dịch trực tiếp, tua và lặp đoạn chính xác.

## Phase 6 — Lịch sử và xuất dữ liệu
- [x] Lưu project, metadata Cloudinary, transcript, bản dịch và checkpoint vào IndexedDB.
- [x] Mở lại project, đổi tên, xóa, khôi phục tiến trình và cấp lại URL playback khi cần.
- [x] Xuất SRT tiếng Anh, tiếng Việt, song ngữ; VTT, TXT, JSON.
- [x] SRT dùng timestamp HH:MM:SS,mmm; VTT dùng HH:MM:SS.mmm; kiểm tra start < end.
- [x] Copy transcript, import lại JSON để sao lưu và phục hồi giữa trình duyệt.
- [x] Thông báo rõ rằng xóa dữ liệu trình duyệt có thể mất lịch sử nhưng không tự xóa audio Cloudinary.

**Điều kiện hoàn thành:** refresh không mất kết quả, mở lại audio từ Cloudinary và xuất phụ đề hợp lệ.

## Phase 7 — Testing, bảo mật và deploy Vercel
- [x] Unit test timestamp, offset, merge overlap, export SRT/VTT và validation.
- [x] Integration test upload, transcription, translation, retry, hết quota, xóa asset.
- [x] E2E test luồng upload → transcript → dịch → phát → export → mở lại lịch sử.
- [x] Kiểm tra file rỗng, sai định dạng, audio im lặng, nhiều người nói, file dài và mạng gián đoạn.
- [x] Kiểm tra quyền truy cập mọi endpoint, chống spam, SSRF, giới hạn payload, không log secret hay nội dung nhạy cảm.
- [ ] Cấu hình GitHub và Vercel, environment variables, build/lint/typecheck.
- [ ] Kiểm tra timeout và payload của Vercel theo gói thực tế; giới hạn từng request và không phụ thuộc background job sau khi response kết thúc.
- [ ] Theo dõi quota Cloudinary (storage, bandwidth, transformations) và Cloudflare Workers AI; cấu hình cảnh báo/giới hạn chi phí nếu dịch vụ hỗ trợ.
- [x] Viết README hướng dẫn local setup, deploy, cấu hình và xử lý lỗi.

**Điều kiện hoàn thành:** deploy thành công, luồng chính chạy trên production và không có secret phía client.

**Trạng thái Phase 7:** phần code/kiểm thử production local đã qua `check:release`: 111 unit/integration test, 11 Chromium E2E, build và quét secret client. Đã có CI, `vercel.json`, ngân sách thời gian batch dịch, phát hiện PCM toàn 0 và lệnh kiểm tra deployment/usage. Các trường hợp audio được thử ở mức fixture có kiểm soát; chưa thử hội thoại tự nhiên nói chồng. Chủ dự án xác nhận chưa có repo GitHub/project Vercel; chưa có Redis production, quyền dashboard cảnh báo hoặc URL thật. Ba mục hạ tầng/quota ở trên còn mở; chưa coi Phase 7 hoàn tất. Xem [báo cáo kiểm thử](./docs/phase7-verification.md) và [hướng dẫn deploy](./docs/deployment.md).

## 4. API dự kiến

| Method | Endpoint | Nhiệm vụ |
|---|---|---|
| POST | /api/cloudinary/sign | Ký upload trực tiếp |
| POST | /api/cloudinary/verify | Xác minh asset đã upload |
| POST | /api/cloudinary/playback | Cấp URL playback nếu cần |
| DELETE | /api/cloudinary/asset | Xóa asset đã xác thực |
| POST | /api/transcribe | Nhận asset/chunk hợp lệ và trả segments |
| POST | /api/translate | Dịch một nhóm segment có giới hạn |
| GET | /api/health | Kiểm tra trạng thái website, không lộ secret |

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
      api/{cloudinary,transcribe,translate,health}/
      page.tsx
      layout.tsx
      globals.css
    components/{upload,audio,transcript,history,ui}/
    services/{cloudinary,cloudflare,transcription,translation}/
    hooks/
    lib/{audio,timestamp,export,indexeddb,validation}/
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
ASSET_TOKEN_SECRET=
CLOUDFLARE_ACCOUNT_ID=
CLOUDFLARE_API_TOKEN=
CLOUDFLARE_TRANSCRIPTION_MODEL=@cf/openai/whisper-large-v3-turbo
CLOUDFLARE_TRANSLATION_MODEL=@cf/meta/m2m100-1.2b
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
```

Không đưa API secret/token hoặc mật khẩu vào biến `NEXT_PUBLIC_*`. Chỉ trả về các tham số upload công khai và chữ ký ngắn hạn cần thiết.

## 8. Phạm vi MVP và quyết định kỹ thuật

- Chỉ xây dựng website dùng trên trình duyệt cho người quen; không làm ứng dụng native/mobile/desktop, tài khoản, đăng ký hoặc đăng nhập.
- Trang web mở công khai. Các API gọi provider phải có giới hạn request phía server; production/serverless dùng bộ đếm chung để hạn mức không bị nhân theo số instance. Không dùng Origin hoặc địa chỉ IP do client cung cấp thay cho giới hạn chi phí chung.
- Cloudinary là nơi lưu audio; không lưu file audio trong filesystem Vercel.
- IndexedDB lưu transcript và lịch sử cục bộ; chưa có đồng bộ đa thiết bị, database server hoặc quản lý nhiều người dùng.
- Chưa triển khai thanh toán, upload video, tải YouTube, phân biệt người nói hoặc background queue riêng.
- Mục tiêu vận hành trong hạn mức miễn phí; không cam kết 0 đồng nếu vượt quota. Vercel Hobby chỉ phù hợp mục đích cá nhân, phi thương mại theo điều khoản áp dụng.
- Các model, quota, transformation Cloudinary, quyền playback và giới hạn Vercel cần xác minh bằng tài liệu hiện hành và thử nghiệm Phase 1. Plan chưa phải source code đã kiểm thử.
- Không đặt thời gian cho các phase; chỉ chuyển phase khi đạt điều kiện hoàn thành.
