# Lịch sử, phụ đề và sao lưu project

> Tài liệu giao diện cũ. UI hiện tại chỉ nhận audio, tạo/copy transcript và dọn phiên bằng Xong; xem [luồng phiên hiện tại](./session-workflow.md).

Phase 6 dùng IndexedDB theo trình duyệt, không dùng Neon PostgreSQL hay đồng bộ server. Không có tài khoản hoặc đăng nhập. Audio gốc nằm trên Cloudinary; hai kho IndexedDB hiện có giữ metadata/quyền quản lý upload và checkpoint lời thoại/bản dịch. Không chuyển audio bytes vào IndexedDB.

## Mở lại và quản lý

Các bài nghe tự mở lại sau refresh, sắp từ mới đến cũ. Giao diện chỉ mở một transcript; khi có nhiều bài, chọn ở **Bài nghe đang mở**. Phần **Quản lý bài nghe** dưới transcript chứa đổi tên (1–255 ký tự sau khi bỏ khoảng trắng hai đầu), sao lưu và xóa. Có thể tiếp tục nhận diện còn thiếu và dịch các đoạn đang chờ. Đổi tên không đổi public ID hoặc gọi lại provider.

**Nghe audio** cấp lại URL 15 phút qua server; server kiểm tra capability và asset trước khi cấp. Bản sao lưu không chứa URL playback tạm thời. **Xóa** vẫn yêu cầu xác nhận, xóa audio Cloudinary rồi dọn metadata/checkpoint local khi provider xác nhận thành công. Bản sao lưu cũ không khôi phục được audio đã xóa trên Cloudinary.

## Xuất transcript

Trong project có lời thoại, mở **Xuất file**, chọn ngôn ngữ Anh, Việt hoặc song ngữ, rồi chọn SRT, VTT, TXT hoặc JSON transcript. **Copy transcript** luôn ở ngoài phần mở rộng, copy bản TXT theo ngôn ngữ xuất (mặc định song ngữ); clipboard cần HTTPS/localhost và quyền trình duyệt. Nếu clipboard bị chặn, tải TXT xuống.

- Xuất toàn bộ segment đã lưu, không chỉ kết quả tìm kiếm đang hiển thị. Chặn xuất khi đang xử lý hoặc có trình sửa chưa lưu.
- SRT dùng `HH:MM:SS,mmm`; VTT dùng `HH:MM:SS.mmm`. Timestamp được làm tròn mili giây và phải có `start < end` sau khi làm tròn; không tự sửa timestamp sai.
- Bỏ cue không có nội dung trong ngôn ngữ đã chọn; không tự tạo bản dịch cho đoạn chưa dịch. Số cue SRT liên tục sau khi bỏ cue rỗng.
- Song ngữ đặt tiếng Anh trước tiếng Việt. Khoảng trắng/xuống dòng trong từng câu được gộp để giữ ranh giới cue; VTT escape ký tự markup.
- JSON transcript có `format: translate-free-transcript`, `version: 1`, ngôn ngữ và các segment. Không chứa owner token, thông tin quản lý upload hoặc checkpoint; không dùng làm file khôi phục project.

## Sao lưu và khôi phục giữa trình duyệt

Bấm **Sao lưu project** để tải file `.project.json`. File có `format: translate-free-audio-project`, `version: 1`, upload metadata, **owner token của audio đó**, checkpoint và bản dịch/chỉnh sửa đã lưu. Giữ file riêng: ai có file có thể nghe, xử lý và xóa audio tương ứng. File không chứa API key/secret của provider và không chứa audio gốc.

Ở trình duyệt khác, mở cùng website, mở **Lưu trữ và khôi phục** rồi bấm **Khôi phục JSON** để chọn bản sao lưu, tối đa 10 MiB. Website kiểm tra cấu trúc/phiên bản, giới hạn metadata, chunk plan, timestamp, ID segment và liên kết checkpoint với đúng asset ID/version/duration. Trạng thái đang nhận diện được khôi phục thành tạm dừng; có thể bấm tiếp tục. File không hợp lệ bị từ chối trước khi ghi dữ liệu. Import không gọi AI hoặc upload lại audio.

Nếu public ID đã có bản ghi upload trong trình duyệt, import giữ nguyên bản hiện tại và báo trùng. Checkpoint có sẵn cũng được giữ nguyên: chỉ tiếp tục import khi chưa có upload và checkpoint trùng hoàn toàn với bản sao lưu, để phục hồi thao tác import bị ngắt. Không có thao tác ghi đè tự động. Hãy mở project đang có hoặc dùng trình duyệt khác để phục hồi bản cũ. Web Locks ngăn import/sao lưu cùng lúc với thao tác nhận diện/chỉnh sửa ở tab khác.

Hai kho IndexedDB không hỗ trợ transaction chung. Import ghi checkpoint trước, thêm upload bằng `add` để không ghi đè, và dọn checkpoint vừa ghi nếu thêm upload lỗi. Nếu dọn cũng lỗi, website báo khôi phục chưa hoàn tất; giữ bản sao lưu và kiểm tra lưu trữ. Việc đóng tab/trình duyệt đột ngột ngay giữa hai lần ghi có thể để lại checkpoint mồ côi; nhập lại cùng bản sao lưu sẽ tiếp tục thêm upload, không xóa checkpoint có sẵn khi thử lại gặp lỗi.

Khôi phục capability chỉ có tác dụng với cùng môi trường Cloudinary và `ASSET_TOKEN_SECRET` còn hợp lệ. Server vẫn xác minh quyền thật lúc nghe/xử lý/xóa; metadata hoặc token tự sửa trong JSON không cấp thêm quyền. Không đổi key ký khi deploy nếu muốn giữ quyền của các project cũ.

Xóa dữ liệu website hoặc dùng chế độ riêng tư có thể mất lịch sử và quyền quản lý khi đóng trình duyệt. Thao tác đó **không tự xóa audio Cloudinary**. Nên sao lưu project trước; file transcript đơn thuần không đủ để mở lại audio.

## Kiểm tra Phase 6

Unit test bao phủ các định dạng, ngôn ngữ, timestamp sai/sụp sau làm tròn, cue rỗng, markup, phiên bản JSON, asset không khớp, segment trùng/ngoài chunk và kích thước backup.

Đã kiểm tra browser với audio MP3 thử trên Cloudinary và checkpoint mẫu kiểm soát được: đổi tên rồi refresh; thu gọn/mở lại; tải bốn định dạng; clipboard song ngữ; từ chối import trùng; khôi phục trong browser context trống, refresh và cấp lại link phát thực tế. Giả lập lỗi quota lúc thêm upload đã dọn cả hai kho, rồi thử lại thành công. Các viewport 320/768/1440 px không tràn ngang. Checkpoint mẫu dùng để kiểm tra lưu/xuất/khôi phục, không phải phép đo chất lượng model AI.
