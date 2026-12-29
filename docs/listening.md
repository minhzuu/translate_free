# Luyện nghe — Phase 5

> Tài liệu giao diện cũ. UI hiện tại chỉ nhận audio, tạo/copy transcript và dọn phiên bằng Xong; xem [luồng phiên hiện tại](./session-workflow.md).

Workspace tập trung vào thả file và transcript, không có khối giới thiệu lớn. Khi đã có audio, vùng upload thu nhỏ. Nếu có nhiều bài, dùng **Bài nghe đang mở** để chọn một transcript; đổi bài sẽ dừng player cũ, không xóa dữ liệu hay chạy lại AI.

Player chung chỉ xuất hiện sau khi chọn “Nghe audio” hoặc một timestamp, cố định ở cuối màn hình; chỉ một nguồn phát tại một thời điểm. Thanh phát có play/pause, seek, âm lượng, tốc độ 0,5×–2× và tua ±10 giây.

Transcript highlight đoạn có `start <= currentTime < end`; khoảng im lặng giữa hai segment không chọn đoạn giả. “Tự cuộn theo audio” chỉ cuộn vùng transcript, có thể tắt. Tìm kiếm đối chiếu cả câu tiếng Anh và tiếng Việt, không phân biệt hoa/thường hoặc dấu tiếng Việt; lọc không thay đổi ID/timestamp hoặc thứ tự phát các đoạn.

“Lặp đoạn” giữ mốc đầu/cuối của đoạn hiện tại. Các nút Đoạn trước/sau dùng transcript đầy đủ, kể cả khi đang lọc tìm kiếm. Vòng lặp dựa trên sự kiện HTML Audio `timeupdate`/`ended`, có độ trễ tùy browser, không phải vòng lặp chính xác theo từng sample.

Khi focus ngoài ô nhập, nút, slider và tiêu đề mở rộng: Space bật/tắt phát, mũi tên trái/phải tua ±5 giây. Khi focus trong form chỉnh sửa/tìm kiếm hoặc phần mở rộng, phím tiếp tục phục vụ điều khiển native. Link phát được cấp lại khi hết hạn và có nút Làm mới link khi lỗi; không có retry vô hạn.

Kiểm tra browser với MP3 nói mẫu: phát thật, tốc độ 1,5×, âm lượng 0,3, timestamp/highlight, lặp đoạn và tìm kiếm. Layout không tràn ở 320/768/1440 px; thanh phát cao hơn trên mobile và workspace dành khoảng trống phía dưới. File thử được dọn sau khi kiểm tra. Các kiểm tra helper bao phủ ranh giới segment, khoảng im lặng, seek và tìm kiếm có dấu.
