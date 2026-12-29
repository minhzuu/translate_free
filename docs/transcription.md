# Nhận diện lời thoại — Phase 3

Website nhận diện lời thoại **tiếng Anh** bằng Cloudflare `@cf/openai/whisper-large-v3-turbo`. Dịch tiếng Việt được mô tả ở [Phase 4](./translation.md); [xuất phụ đề và sao lưu](./history-export.md) đã có từ Phase 6. Audio gốc vẫn ở Cloudinary; transcript và tiến độ nằm trong browser hiện tại.

Phase 7 thêm kiểm tra im lặng số: sau khi WAV/định dạng/thời lượng đã hợp lệ, nếu toàn bộ PCM data bằng 0, server trả chunk hoàn tất không có segment và không gọi Whisper. Đây không phải VAD/lọc nhiễu: chỉ một sample khác 0 cũng vẫn gửi model; audio nền yên tĩnh có thể còn sinh lời thoại sai và cần người nghe kiểm tra. Kiểm tra API thật đã thấy model trả chữ với file số 0, nên website không dựa vào model để xác định trường hợp này.

## Sử dụng

Sau khi upload và xác minh audio, bấm **Nhận diện lời thoại**. Kết quả hiển thị dần theo từng chunk. Bấm timestamp để nghe lại từ mốc đó bằng player hiện có.

**Tạm dừng** cho phép đoạn đang chạy trả kết quả và lưu thành công, rồi dừng trước đoạn tiếp theo. Đây không phải dừng lập tức request provider đang xử lý. Bấm **Tiếp tục nhận diện** để làm các đoạn còn thiếu. Đóng/refresh trang giữ lại các checkpoint đã lưu; trạng thái đang xử lý được khôi phục thành tạm dừng. Website không tự chạy job sau khi response kết thúc.

## Đường đi dữ liệu

1. Browser tạo kế hoạch chunk xác định từ duration đã xác minh: tối đa 28 giây, bước 27 giây, overlap 1 giây. File tối đa 10 phút cần tối đa 23 chunk. Không tạo tail chỉ lặp lại overlap nếu đoạn trước đã phủ hết file.
2. `POST /api/transcribe` chỉ nhận `{publicId, ownerToken, chunkIndex, language: 'en'}`. Server kiểm tra Origin, JSON tối đa 32 KiB và schema; không nhận URL, offset tùy ý hoặc bytes audio từ client.
3. Server đọc lại Cloudinary để xác minh capability, grant marker, format, duration, bytes và asset version. Chunk index được kiểm tra theo kế hoạch từ duration thật.
4. Server tạo signed CDN URL cho asset `authenticated` đúng version, với `start_offset`, `duration`, `audio_frequency: 16000`, `flags: ['mono', 'no_stream']`, output WAV. URL không được gửi lại browser. `no_stream` buộc Cloudinary hoàn tất file trước khi trả, tránh WAV header chưa có kích thước chính xác; analytics query được tắt để giữ allowlist URL cố định.
5. Response được đọc theo stream với trần 1 MiB. Parser kiểm tra RIFF, fmt/data, PCM 16-bit, mono 16 kHz và duration khớp chunk trong sai số 0,15 giây. Header được khai sai hoặc file gốc chưa cắt đều bị từ chối. Một WAV 28 giây có khoảng 896.000 byte dữ liệu PCM cộng header, thấp hơn giới hạn này.
6. Whisper nhận base64 WAV qua REST server-only, timeout 45 giây. Timestamp tương đối được cộng offset, chuẩn hóa và clamp vào khoảng chunk/audio. Có text mà không có segment hợp lệ thì báo lỗi, không tự suy đoán timestamp; kết quả text rỗng/segment rỗng có thể là audio im lặng.
7. Browser kiểm tra asset ID, version, duration, kế hoạch chunk và schema response. Mỗi chunk thành công phải được ghi vào IndexedDB **trước** request tiếp theo. Sau khi ghi, transcript hiển thị được ghép theo thời gian và loại bỏ phần lặp có đối sánh từ ở vùng overlap.

Cloudinary private download API đã được thử nhưng không áp dụng phép cắt/chuyển đổi như yêu cầu: nó trả audio gốc. Vì vậy transcription dùng **signed CDN transformation**, còn playback Phase 2 vẫn dùng link private download 15 phút. Không chia raw byte stream MP3 thành các khối tùy ý vì các khối đó có thể không tự giải mã được.

## Kết quả và checkpoint

Database browser `translate-free-transcription-checkpoints`, store `checkpoints`, key `publicId`, lưu asset ID/version, duration, language, kế hoạch chunk, các chunk hoàn tất, segment và trạng thái. Không lưu owner token lần nữa. Checkpoint không khớp asset hiện tại sẽ không được dùng lại. Schema kiểm tra tham chiếu chunk, duplicate IDs, giới hạn tổng segment và timestamp.

Web Locks ngăn hai tab của cùng browser/origin xử lý một audio đồng thời; tiến độ được đọc lại sau khi nhận lock. Browser không hỗ trợ Web Locks không khởi chạy nhận diện, thay vào đó báo dùng browser mới qua HTTPS/localhost. Các browser/thiết bị khác không đồng bộ tiến độ với nhau. Xóa audio thành công cũng xóa checkpoint local.

Khử lặp chỉ diễn ra ở phần giao thời gian giữa hai chunk kề nhau, dựa trên từ sau khi chuẩn hóa hoa/thường và dấu câu. Các câu lặp ngoài vùng overlap vẫn được giữ. Đây là phép ghép transcript theo segment, không phải forced alignment theo từng từ: đoạn cắt giữa câu có thể có sai khác hoặc timing thô. Cần kiểm tra lại khi dùng transcript cho mục đích đòi hỏi chính xác cao.

Một checkpoint đã ghi sẽ không tự gọi lại model. Tuy nhiên nếu provider xử lý xong mà tab đóng/mất response trước khi ghi checkpoint, request đó có thể phải làm lại khi tiếp tục và dùng thêm quota. Không tuyên bố exactly-once giữa browser và provider. Lỗi lưu IndexedDB dừng pipeline để không tiếp tục gọi hàng loạt khi không thể lưu kết quả.

## Retry, quota và production

- Một request có tối đa 3 lần thử (lần đầu + 2 retry), backoff 1 rồi 2 giây cho lỗi mạng, timeout và lỗi tạm thời 502/503/504.
- Lỗi 429, quota ngày, cấu hình/rate-store không khả dụng, dữ liệu/timestamp không hợp lệ và quyền model bị từ chối không tự retry.
- Cloudflare lỗi `3036` là hết hạn mức Free 10.000 Neuron/ngày UTC. Website giữ checkpoint và báo có thể tiếp tục sau khi quota đặt lại 00:00 UTC, tức 07:00 giờ Việt Nam. Không tự chuyển provider, đổi model hoặc bật trả phí. [Workers AI errors](https://developers.cloudflare.com/workers-ai/platform/errors/).
- Mỗi chunk gọi Cloudinary xác minh và Whisper; các thao tác dùng ngân sách provider chung 30/phút, 500/24 giờ. Đây là giới hạn request, không phải sổ dư Neuron/dung lượng/bandwidth; các hoạt động khác trong cùng account cũng dùng quota.
- Production cần `ASSET_TOKEN_SECRET` ổn định và Upstash dùng chung như Phase 2. Không dùng bộ đếm memory cho serverless. Tổng thời gian xác minh, tải CDN và model có thể cần cấu hình function duration theo nền tảng/gói thực tế; chưa deploy production trong phase này.

## Kiểm tra ngày 2026-12-29

- WAV ngắn và MP3 ngắn: Whisper nhận đúng câu nói thử, lưu 1/1 chunk, refresh hiển thị transcript mà không phát sinh request nhận diện mới; click timestamp phát được audio.
- MP3 **stereo 66,47 giây**: ba chunk, Cloudinary thật chuyển mono/cắt WAV đúng thời lượng; timestamp đầu/cuối nằm trong audio. Pause sau chunk 0 giữ 1/3 và transcript một phần.
- Refresh, giả lập quota 429 ở chunk 1: chỉ có một request, không retry, vẫn giữ đủ transcript/checkpoint chunk 0. Refresh và tiếp tục chỉ gọi chunk index **1, 2**, hoàn tất 3/3.
- Mốc sau 60 giây seek đúng trên player (khoảng 60,76 giây), không có media error. Layout không tràn ở 320/768/1024/1440 px.
- Khi lock của cùng asset đang bị giữ bởi tab khác, thao tác nhận diện bị chặn và phát sinh **0** request provider.
- Test tự động bao phủ kế hoạch, offset/clamp, overlap, silence, lưu/khôi phục, schema/Origin, URL/redirect, mono/rate/duration/byte caps, quota, timeout và số lần retry.
- Bộ kiểm tra cuối cùng: 77 test pass, ESLint/TypeScript/build production pass. Các asset thử của Phase 3 đã xóa qua API quản lý; checkpoint của chúng cũng được xóa theo.
