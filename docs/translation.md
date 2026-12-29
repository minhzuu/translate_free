# Dịch song ngữ — Phase 4

> Tài liệu giao diện cũ. UI hiện tại chỉ nhận audio, tạo/copy transcript và dọn phiên bằng Xong; xem [luồng phiên hiện tại](./session-workflow.md).

Website dịch lời thoại tiếng Anh sang tiếng Việt bằng Cloudflare M2M100. Nhận diện audio trước, sau đó dùng nút dịch trong khu vực transcript.

Mỗi segment được dịch riêng để giữ ánh xạ ID tin cậy. Một request có tối đa 5 segment, mỗi đoạn tối đa 1.000 ký tự; không ghép nhiều câu rồi đoán ranh giới bản dịch. Kết quả dịch chỉ thay đổi nội dung/trạng thái, không đổi timestamp.

Phase 7 giới hạn thời gian một lượt ở ngân sách 190 giây, tính cả xác minh audio; không bắt đầu call model mới khi còn dưới 55 giây. Các đoạn đã dịch vẫn trả về/lưu được; đoạn chưa gửi nhận `TRANSLATION_TIME_BUDGET`, browser dừng job và cho thử tiếp. AI routes khai báo `maxDuration = 300`; chi tiết hosting và các deadline ở [hướng dẫn deploy](./deployment.md).

Endpoint `POST /api/translate` kiểm tra Origin, JSON/schema, capability của audio qua Cloudinary và ngân sách provider trước khi gọi model. Nó không nhận URL audio tùy ý. Lỗi một đoạn được trả cùng các đoạn thành công; quota hoặc lỗi cấu hình dừng các lệnh tiếp theo. Không tự chuyển model/provider hoặc bật trả phí.

Giao diện có chế độ Anh, Việt và song ngữ. Có thể sửa câu nguồn hoặc bản dịch, lưu/hủy thay đổi và dịch lại riêng đoạn. Dịch lại nội dung có bản dịch yêu cầu xác nhận. Kết quả background chỉ áp dụng nếu câu nguồn và bản dịch vẫn khớp snapshot lúc bắt đầu; kết quả cũ không ghi đè nội dung mới. Các lần ghi đọc lại checkpoint và từ chối nếu dữ liệu được sửa từ tab khác.

Transcript/bản dịch dùng checkpoint IndexedDB hiện tại. Xóa dữ liệu browser có thể làm mất bản dịch; không tự đồng bộ giữa thiết bị. Đã có [xuất phụ đề và sao lưu/khôi phục JSON](./history-export.md) từ Phase 6. Nội dung model có thể cần chỉnh lại; website không bảo đảm bản dịch chính xác tuyệt đối. Các đoạn quá dài cần rút gọn câu nguồn trước khi dịch.

Các trạng thái gồm chưa dịch, đang dịch, hoàn thành và lỗi. Kết quả mỗi batch được lưu trước khi tiếp tục; các đoạn thành công không bị bỏ khi batch khác lỗi. Dịch tự động chỉ chọn các đoạn còn thiếu/lỗi, không tự dịch lại các đoạn hoàn tất.

## Kiểm tra thực tế

Ngày 2026-12-29: MP3 mẫu được nhận diện rồi dịch qua M2M100 thật trên website; sửa cả câu nguồn và bản dịch vẫn giữ sau refresh. Chế độ Anh/Việt/song ngữ hoạt động; hủy xác nhận dịch lại không gửi request, chấp nhận gửi đúng một request và giữ timestamp. Giả lập thay đổi bản dịch trong IndexedDB từ tab khác khi đang chờ response: kết quả cũ bị từ chối và bản mới giữ nguyên. Layout không tràn ở 320, 768 và 1440 px. File thử được xóa sau kiểm tra.
