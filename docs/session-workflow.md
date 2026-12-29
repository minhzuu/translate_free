# Một audio → transcript → copy → Xong

Giao diện hiện tại chỉ xử lý một audio tại một thời điểm. Sau khi tải và xác minh thành công, transcript tiếng Anh bắt đầu được tạo tự động. Có thể nghe lại audio và đọc đồng bộ, bật Tiếng Việt để hiện song ngữ; không xuất file hoặc tạo thư viện project.

Transcript trên màn hình hiển thị khoảng thời gian của từng đoạn, ví dụ `[00:02.500 → 00:03.500]`. Nút Copy chỉ lấy lời thoại, không lấy các mốc này. Các nhãn thao tác dùng **Đang xử lý**, **Hoàn tất**, **Tạm dừng** và **Tiếp tục**.

## Copy

Transcript được ghép từ `originalText` theo thứ tự segment, bỏ câu rỗng, ngăn các đoạn bằng dòng trống. Không chèn timestamp, ID, trạng thái hoặc tiếng Việt. Nếu câu nói có giờ như “Meet me at 09:30”, nội dung đó vẫn được giữ nguyên: chỉ loại metadata thời gian, không sửa lời thoại.

Vùng transcript vẫn cho phép chọn/copy thủ công nếu browser chặn Clipboard API, nhưng chọn thủ công có thể bao gồm timestamp. Nút **Copy transcript** luôn chỉ lấy lời thoại, cần HTTPS/localhost và quyền clipboard. Có thể copy phần đã có sau khi tạm dừng hoặc khi lỗi; trong lúc đang xử lý, chờ hoàn tất hoặc tạm dừng trước.

## Nghe lại và đồng bộ

Bấm **Nghe audio** để lấy link phát có thời hạn và bắt đầu nghe. Dùng thanh audio để play/pause, tua và chỉnh âm lượng; bấm timestamp của một đoạn để nghe từ đầu đoạn đó. Không gọi lại AI khi nghe.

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

Nút **Tạo mới** nằm cạnh tên file, khả dụng khi không có upload, xử lý hoặc dịch đang chạy. Nút thử xóa audio cũ rồi dọn phiên giống Xong; audio dừng hẳn và màn hình trở về ô chọn file. Không tự mở trình chọn file trong khi request bất đồng bộ đang chạy; bấm Chọn file audio để thêm bài tiếp theo.

Khác với Xong (giữ transcript nếu provider báo lỗi), Tạo mới vẫn đóng transcript khi provider chưa xác nhận xóa được audio. Khi đó checkpoint và marker phiên cũ được dọn; bản ghi capability được giữ ở IndexedDB với trạng thái `cleanup-needed` và public ID được đưa vào `translate-free:pending-audio-cleanups`. Đây chỉ là hàng đợi dọn file, không phải lịch sử transcript. Giao diện báo rõ audio chưa được xóa và cho bấm **Thử dọn audio cũ**, trong khi vẫn nhận bài mới bình thường.

Hàng đợi tồn tại sau refresh. Retry chỉ tác động các public ID được đưa vào hàng đợi bằng Tạo mới, không động đến phiên đang mở hoặc thư viện legacy. Chỉ bỏ capability/hàng đợi khi provider xác nhận xóa thành công. Nếu lưu trữ browser lỗi, không cố đóng phiên và làm mất capability. Không tự retry liên tục hay chạy background job để dọn audio.

Lỗi `UPLOAD_NOT_SETTLED` có thể xảy ra khi provider không tìm thấy asset nhưng chữ ký upload còn thời hạn: upload cũ vẫn có thể hoàn tất muộn, nên server chưa xác nhận file đã được dọn. Tạo mới không bỏ qua kiểm tra đó; nó giữ riêng quyền dọn, cho làm bài mới và thử xóa lại sau. Nút này không tuyên bố audio đã xóa khi provider chưa xác nhận.

Nếu chủ website đã xóa các audio cũ thủ công trên Cloudinary, bấm **Đã xóa trên Cloudinary**. Thao tác này chỉ bỏ bản ghi/quyền quản lý của các audio trong hàng đợi local, không gọi provider, không đụng đến phiên đang mở. Thông báo lỗi chờ dọn được xóa và không xuất hiện lại sau refresh. Chỉ dùng nút khi đã thực sự xóa các file cũ; nó dựa trên xác nhận của người dùng, không phải kiểm chứng xóa tự động từ provider.

## Đóng tab hoặc refresh

Đóng tab không bảo đảm hoàn tất request xóa trên server, nên website không dựa vào `beforeunload` để dọn audio. Muốn kết thúc và dọn phiên, dùng **Xong**. Nếu rời trang trước đó, mở lại cùng origin/browser để tiếp tục phiên chưa xong rồi dọn.

Refresh không tự tiếp tục checkpoint đang tạm dừng/lỗi. Bấm **Tiếp tục nhận diện** hoặc **Thử lại**; các chunk đã hoàn tất không gửi lại. Quota/configuration lỗi không tự retry liên tục. Web Locks ngăn các tab cùng upload/reset hoặc xóa bài đang được tab khác nhận diện. Khi một tab dọn xong phiên, các tab khác nhận sự kiện storage để đóng giao diện của phiên đó.
