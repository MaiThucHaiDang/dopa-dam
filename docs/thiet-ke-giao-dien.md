# Thiết kế giao diện 2.0: đập thủy điện

Tài liệu cho người phát triển: vì sao giao diện như vậy, và làm tới đâu. So sánh với ứng dụng cùng loại: [doi-thu.md](doi-thu.md).

## Ẩn dụ

- **Nước** là cơn muốn lướt. Mực nước hồ = phút giải trí hôm nay / ngân sách. Đầy tới đỉnh là hết ngân sách, vượt thì tràn đập.
- **Con đập** là bạn. Tường đá rơi xuống khi mở app giải trí và đứng đó cho tới khi có quyết định.
- **Điện (kWh)** là phần thưởng: mỗi lần Thoát 1 kWh (tính tối đa 12 lần mỗi ngày, để không ai mở app chỉ để ghi điểm), mỗi lần làm việc khác 2 kWh, mỗi 25 phút học 3 kWh.
- **Cấp đập** theo tổng điện: Đập đất, Đập đá, Đập bê tông, Đập vòm, Nhà máy thủy điện.
- **Ngày giữ đập** (chuỗi ngày): số ngày liên tiếp không vượt ngân sách.

Giọng điệu: nghiêm khắc nhưng hài. Không chê bai người dùng.

## Bố trí

| Tab | Nội dung | Trang con |
| --- | --- | --- |
| Đập | Cảnh đập sống, mực nước, điện, chuỗi ngày, phiên đang chạy, một nút học nhanh | |
| Canh giữ | Ứng dụng, Trang web, Giờ nguy cơ (3 thẻ con) | |
| Tập trung | Đồng hồ tuabin, chọn thời lượng, nhãn | Lịch học cố định |
| Thống kê | Tổng quan, Biểu đồ (2 thẻ con) | |
| Tôi | Danh sách mục cài đặt | Tài khoản, Mức cản trở, Đếm ngược và hiệu ứng, Quyền và hướng dẫn, Dữ liệu, Huy hiệu, Giới thiệu |

Ngoài app: widget "Đập hôm nay" và ô Cài đặt nhanh "Tập trung 25 phút".

Lần đầu mở: 4 bước (giới thiệu, chọn app, ngân sách, quyền).

## Vòng đời một lần mở app

1. **Tường rơi.** Nền kín hiện ngay khung hình đầu, nút Thoát bấm được ngay; tường đá rơi từng hàng, rung nhẹ. Trong lúc chờ có nhịp thở theo mặt nước.
2. **Thoát:** về màn hình chính, tường kéo lên. **Vào N phút:** cửa xả mở.
3. **Trong lúc xem:** thông báo có đồng hồ đếm ngược và nút Đóng đập; viên đếm giờ nhỏ kéo được trên màn hình (tắt được).
4. **Mốc 10, 5, 1 phút:** con đập nhỏ thả xuống báo giờ rồi tự rút.
5. **10 giây cuối:** đập hiện mờ, đếm ngược lớn, nứt dần, không chặn thao tác.
6. **Hết giờ:** vỡ đập, nước tràn kín màn hình, đưa về màn hình "Hết giờ" của DopaDam. Lần hết giờ không tính là một lần mở mới.

Máy tắt hiệu ứng động (animator scale 0) hoặc người dùng tắt trong cài đặt thì mọi cảnh hiện ở trạng thái cuối.

## Tiến độ

- [x] Bộ màu, phông Be Vietnam Pro
- [x] Bộ vẽ: nước, tường đá, vết nứt, vỡ đập, tuabin, cảnh đập, Hải Ly (`ui/dam/`)
- [x] Màn hình cảnh báo mới, phiên cho vào (viên đếm giờ, mốc, 10 giây cuối, vỡ đập), màn hình Hết giờ
- [x] Năm tab và trang con, lần đầu mở
- [x] Điện, cấp đập, chuỗi ngày, huy hiệu; app hay mở nhất
- [x] Test, máy ảo, phát hành Android (2.0.0)
- [x] Trang web điện thoại: tab và chủ đề đập (`extension/src/ui/dam/`, dùng chung)
- [x] Extension và app máy tính: cảnh báo, tổng quan theo chủ đề đập
