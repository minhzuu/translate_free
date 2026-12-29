# Audio upload — Phase 2

Website mở trực tiếp trên trình duyệt, không có đăng nhập. Tài liệu Phase 2 này mô tả tải audio, nghe thử, mở lại sau refresh và xóa file. Website hiện đã có [nhận diện lời thoại](./transcription.md), [dịch](./translation.md) và [xuất/sao lưu project](./history-export.md).

## Luồng xử lý

1. Browser kiểm tra phần mở rộng, MIME, magic bytes và khả năng đọc thời lượng. Hỗ trợ MP3/WAV/M4A, tối đa 25 MiB và 10 phút. MP3 có ID3 album-art lớn được kiểm tra bằng cách đọc frame header tại offset, không đọc toàn bộ tag vào RAM.
2. `POST /api/cloudinary/sign` kiểm tra Origin, JSON/schema và ngân sách provider; cấp một public ID ngẫu nhiên, capability riêng, chữ ký và các tham số upload cố định.
3. Lưu capability vào IndexedDB **trước** khi gửi bytes. Nếu browser chặn lưu dữ liệu, upload không bắt đầu.
4. XHR gửi file trực tiếp tới Cloudinary; progress hiển thị số byte thực đã gửi. Server website chỉ nhận metadata nhỏ.
5. `POST /api/cloudinary/verify` đọc metadata thật qua Cloudinary Admin API: ID, marker grant, folder, type authenticated, codec audio, không có video, format, bytes và duration. File sai được xóa; nếu xóa thất bại, giữ bản ghi để thử dọn lại.
6. Lưu metadata đã xác minh trong IndexedDB. URL phát dùng private download API và hết hạn sau 15 phút. Tải lại trang không lưu hoặc tái dùng URL cũ; nút “Nghe audio” cấp lại URL từ server.
7. Nút Xóa yêu cầu xác nhận, rồi `DELETE /api/cloudinary/asset` kiểm tra capability và asset trên server trước khi xóa. Chỉ xóa bản ghi local khi Cloudinary xác nhận thành công.

## Quyền quản lý và cấu hình

- `ASSET_TOKEN_SECRET` chỉ nằm trên server. `npm run setup:local` tạo key ngẫu nhiên trong `.env.local`, không in key và không ghi đè credentials hiện tại. Khi triển khai, giữ một key ổn định cho tất cả instance/deployment.
- Capability là bearer token cho đúng **một** public ID `audio-translator/<UUID>`; không phải tài khoản/session. Token được ký, có thời điểm cấp và định dạng dự kiến; asset phải mang marker grant trùng khớp. Không cấp quyền liệt kê hoặc xóa toàn bộ tài khoản Cloudinary.
- Browser giữ capability và metadata ở database `translate-free-upload-recovery`. Không lưu URL playback dài hạn. Token có hiệu lực đến khi asset bị xóa hoặc key ký bị đổi; không hiển thị token trên giao diện hay log.
- Tài khoản hiện tại đã xác minh dynamic folder mode. `asset_folder=audio-translator`, public ID, preset, `authenticated`, `overwrite=false`, allowed formats và context được ký phía server. Preset Signed hiện tại không có incoming/eager transformation hoặc format ép buộc; website không sửa preset mặc định của tài khoản.
- Các thao tác Cloudinary dùng cùng ngân sách provider với Workers AI. Local dùng counter bộ nhớ; production/serverless cần Upstash Redis và từ chối thao tác nếu bộ đếm không khả dụng.

## Giới hạn thực tế và khôi phục

Chữ ký Cloudinary có hiệu lực **một giờ** theo timestamp. Đây là thời hạn của provider; website không tuyên bố rút xuống vài phút. `expiresAt` phản ánh thời hạn đó. `allowed_formats` chỉ chấp nhận MP3/WAV/M4A; server vẫn xác minh file gốc và không tin bytes/duration do client tự khai.

Giới hạn 25 MiB/10 phút được kiểm tra trước upload cho người dùng thông thường và kiểm tra lại từ metadata Cloudinary sau upload. Grant ký không gắn chặt file bytes hoặc kích thước thật; một client sửa request có thể gửi file khác/lớn hơn với grant đã cấp. Khi xác minh, website từ chối và dọn asset sai, nhưng chi phí lưu/nhận file ban đầu vẫn có thể phát sinh. Counter request không phải trần dung lượng/chi phí tuyệt đối.

Nếu mạng mất hoặc đóng trang giữa upload, bản ghi `pending`/`cleanup-needed` vẫn còn. Mở lại trang, chọn “Kiểm tra upload” để xác minh file đã hoàn tất, hoặc Xóa để thử dọn. Asset chưa tìm thấy trong một giờ hiệu lực chữ ký cộng 5 phút dự phòng trả `UPLOAD_NOT_SETTLED` (409); giữ bản ghi để tránh kết luận đã xóa trong lúc Cloudinary còn xử lý. Sau khoảng đó, 404 được xử lý như đã xóa. Lỗi 404 lồng của SDK và lỗi 429 được chuẩn hóa; không lộ nội dung lỗi chứa thông tin cấu hình.

Nếu Cloudinary đã xóa thành công nhưng browser không xóa được IndexedDB, bản ghi có thể còn lại và lần thử kế tiếp cần chờ hết cửa sổ 65 phút. Lỗi này không làm mất quyền quản lý file khác. Giữ tab/dữ liệu trang web và thử lại khi lưu trữ hoạt động.

Xóa dữ liệu browser hoặc mất key server làm mất đường khôi phục tự động, **không tự xóa audio trên Cloudinary**. Khi đó, chủ website cần vào Cloudinary Media Library, xem folder `audio-translator`, đối chiếu file trước khi xóa thủ công. Không tự purge toàn bộ folder vì có thể còn bài nghe hợp lệ của người khác. Không có background job sau response hoặc tự xóa file đang chờ của các browser khác.

Private download URL hỗ trợ hết hạn trên tài khoản hiện tại, nhưng đi qua API download thay vì CDN cache thông thường; Cloudinary ghi nhận chi phí bandwidth của download API cao hơn delivery CDN. [Cloudinary Upload API reference](https://cloudinary.com/documentation/image_upload_api_reference) mô tả private download và thời hạn; [upload parameters](https://cloudinary.com/documentation/upload_parameters) mô tả authenticated assets.

## Kiểm tra ngày 2026-12-29

- Browser thật: WAV, MP3, M4A nhỏ đều upload → verify → phát được; audio player tăng `currentTime` và không có media error. Cả ba file thử đã được xóa qua nút xác nhận.
- Refresh khôi phục bản ghi WAV; lấy link nghe mới và phát lại. URL playback không nằm trong IndexedDB.
- Capability của một file không xóa được file khác (404). Hủy hộp xác nhận giữ nguyên file; xác nhận xóa loại bỏ asset và bản ghi.
- File giả MP3 và file trên 25 MiB bị chặn trước request ký; mẫu quá lớn phát sinh 0 request `/sign`.
- Giả lập ngắt request Cloudinary trước khi gửi bytes: bản ghi và capability còn sau refresh; kiểm tra file chưa hoàn tất trả 409 và không làm mất bản ghi. Bản ghi giả lập này được dọn bởi test harness vì request đã bị chặn trước mạng, không có asset remote.
- Layout không tràn ở 320, 768, 1024, 1440 px. Test tự động bao phủ schema, capability, quyền asset, metadata, cleanup, SDK nested 404/429 và lưu trữ.
