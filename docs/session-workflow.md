# Một audio → transcript → copy → Xong

Giao diện hiện tại chỉ xử lý một audio tại một thời điểm. Sau khi tải và xác minh thành công, transcript tiếng Anh bắt đầu được tạo tự động. Có thể nghe lại audio và đọc đồng bộ, bật Tiếng Việt để hiện song ngữ; không xuất file hoặc tạo thư viện project.

Transcript trên màn hình hiển thị khoảng thời gian của từng đoạn, ví dụ `[00:02.500 → 00:03.500]`. Nút Copy chỉ lấy lời thoại, không lấy các mốc này. Các nhãn thao tác dùng **Đang xử lý**, **Hoàn tất**, **Tạm dừng** và **Tiếp tục**.

## Copy

Transcript được ghép từ `originalText` theo thứ tự segment, bỏ câu rỗng, ngăn các đoạn bằng dòng trống. Không chèn timestamp, ID, trạng thái hoặc tiếng Việt. Nếu câu nói có giờ như “Meet me at 09:30”, nội dung đó vẫn được giữ nguyên: chỉ loại metadata thời gian, không sửa lời thoại.

Vùng transcript vẫn cho phép chọn/copy thủ công nếu browser chặn Clipboard API, nhưng chọn thủ công có thể bao gồm timestamp. Nút **Copy transcript** luôn chỉ lấy lời thoại, cần HTTPS/localhost và quyền clipboard. Có thể copy phần đã có sau khi tạm dừng hoặc khi lỗi; trong lúc đang xử lý, chờ hoàn tất hoặc tạm dừng trước.

## Nghe lại và đồng bộ

Chỉ sau khi transcript **Hoàn tất** mới mở nút phát, thanh tua, tốc độ và timestamp. Khi đang xử lý, tạm dừng giữa chừng hoặc lỗi, phần nghe bị khóa; không tự phát khi vừa hoàn tất. Thanh nghe hiển thị thời lượng đã xác minh ngay cả khi chưa lấy link.

Bấm nút phát để lấy link có thời hạn và bắt đầu nghe. Một nút duy nhất đổi giữa phát/tạm dừng; dùng thanh tua và tốc độ 0,5×–2×, hoặc bấm timestamp để nghe từ đầu đoạn. Không gọi lại AI khi nghe. Trong lúc dịch tiếng Việt, transcript gốc đã hoàn tất nên vẫn nghe được.

Đoạn có `start <= currentTime < end` được tô sáng, khoảng trống giữa hai đoạn không tô sáng đoạn giả. Transcript tự cuộn trong vùng đọc theo đoạn đang phát; bỏ chọn **Tự cuộn theo audio** nếu muốn tự đọc ở vị trí khác. Việc cập nhật theo sự kiện HTML Audio của trình duyệt, không đồng bộ chính xác đến từng sample.

Link nghe được lấy khi người dùng bấm nghe, không tự gọi provider khi mở trang. Bấm timestamp tiếp theo dùng lại link còn hạn; nếu link hết hạn hoặc audio lỗi, bấm Nghe audio để làm mới. Xong thành công sẽ đóng player và dọn phiên; lỗi dọn phiên vẫn giữ transcript để thử lại.

## Bật tiếng Việt

Nút **Tiếng Việt** có trạng thái bật/tắt, khả dụng khi transcript đã hoàn tất và có lời thoại. Mặc định chỉ hiện tiếng Anh, không gọi dịch. Bật lần đầu dịch các đoạn chưa có bản tiếng Việt qua API hiện có; tiếng Việt xuất hiện bên dưới tiếng Anh, giữ cùng timestamp và highlight.

Bản dịch được lưu vào checkpoint phiên. Tắt chỉ ẩn bản tiếng Việt; nếu đang dịch, dừng sau lượt đang chạy để giữ kết quả. Bật lại sử dụng các đoạn đã dịch, chỉ gửi phần còn thiếu. Khi quota/mạng lỗi, giữ nguyên tiếng Anh và phần đã dịch, không retry tự động; bấm **Thử dịch lại** để thử phần còn thiếu. Refresh mặc định tắt Tiếng Việt, bật lại vẫn dùng bản dịch đã lưu.

Nghe audio vẫn hoạt động khi dịch. Xong bị khóa đến khi lượt dịch đang chạy kết thúc; server/browser giữ khóa riêng để tab khác không dọn audio trong lúc dịch. Xong thành công dọn cả tiếng Anh và bản dịch của phiên. **Copy transcript vẫn chỉ lấy tiếng Anh, không kèm thời gian**, không đổi theo trạng thái Tiếng Việt.

## Dữ liệu tạm và reset

Trong một phiên chưa kết thúc:

- Cloudinary giữ audio tạm, authenticated.
- IndexedDB giữ upload capability và checkpoint để retry/refresh không làm mất tiến độ.
- LocalStorage `translate-free:active-audio-session` giữ public ID của phiên hiện tại, không chứa provider credentials hoặc owner token.

Bấm **Xong** để xóa audio qua server. Chỉ khi xác nhận xóa thành công mới dọn checkpoint, bản ghi upload và marker của bài đó. Component transcript được đóng nên nội dung trong bộ nhớ, trạng thái copy và file đã chọn được reset. Clipboard giữ nội dung đã copy. Có thể chọn lại cùng một file để bắt đầu phiên mới.

Nếu provider xóa thất bại, transcript/capability còn nguyên để thử Xong lại. Nếu provider đã xóa nhưng dọn local bị gián đoạn, marker ghi `remoteDeleted: true`; lần thử tiếp theo chỉ dọn local, không gửi yêu cầu xóa provider lần nữa. Không bắt đầu AI trên audio đã xóa.

Không xóa toàn bộ Cache Storage, theme, ngân sách server hoặc dữ liệu của các dự án cũ từ giao diện trước. Reset chỉ áp dụng cho bài đang xử lý. Các bản ghi legacy không được tự mở thành lịch sử hoặc tự xóa hàng loạt.

## Tạo mới

Nút **Tạo mới** nằm cạnh tên file, khả dụng khi không có upload, xử lý hoặc dịch đang chạy. Nút tự dừng audio, xóa transcript/checkpoint phiên cũ và đưa về ô chọn file. Không cần bấm thêm nút dọn thủ công.

Nếu xóa audio từ provider thành công, bản ghi upload và marker phiên cũng được dọn ngay. Nếu provider tạm lỗi, transcript cũ và marker vẫn được dọn; chỉ giữ capability tối thiểu cùng public ID trong hàng đợi riêng để tự thử xóa audio sau. Hàng đợi không phải lịch sử transcript và không hiển thị thông báo/nút thao tác thủ công.

Browser tự kiểm tra hàng đợi khi mở trang, kết thúc phiên, có mạng lại hoặc tab hiện lại; trong lúc trang mở, kiểm tra mỗi 60 giây. Chỉ gửi tối đa ba file đến hạn trong một lượt, không xử lý trùng giữa các tab nhờ Web Locks. Không khóa thao tác tạo/upload phiên mới khi dọn file cũ. Chỉ bỏ capability sau khi provider xác nhận đã xóa.

Mỗi lỗi chờ ít nhất 60 giây trước lần thử tiếp; tôn trọng Retry-After của server. Nếu UPLOAD_NOT_SETTLED, đợi đến khi chữ ký upload hết hạn cộng 5 phút để tránh xóa trước khi upload cũ có thể hoàn tất muộn. Thời điểm thử tiếp nằm ở translate-free:audio-cleanup-retry-at và được giữ qua refresh. Không gửi request liên tục, không gọi AI và không đụng đến phiên đang mở hoặc thư viện legacy.

Đóng tab sẽ dừng bộ hẹn giờ của browser; dọn tiếp ở lần mở trang sau, không có background job trên server. Không bảo đảm file Cloudinary đã xóa tức thì khi provider đang lỗi. Không xóa hàng loạt toàn bộ dữ liệu website hoặc quyền dọn khi lưu trữ browser gặp lỗi.

## Đóng tab hoặc refresh

Đóng tab không bảo đảm hoàn tất request xóa trên server, nên website không dựa vào `beforeunload` để dọn audio. Muốn kết thúc và dọn phiên, dùng **Xong**. Nếu rời trang trước đó, mở lại cùng origin/browser để tiếp tục phiên chưa xong rồi dọn.

Refresh không tự tiếp tục checkpoint đang tạm dừng/lỗi. Bấm **Tiếp tục nhận diện** hoặc **Thử lại**; các chunk đã hoàn tất không gửi lại. Quota/configuration lỗi không tự retry liên tục. Web Locks ngăn các tab cùng upload/reset hoặc xóa bài đang được tab khác nhận diện. Khi một tab dọn xong phiên, các tab khác nhận sự kiện storage để đóng giao diện của phiên đó.
