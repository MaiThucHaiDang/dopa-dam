# Thiết kế giao diện 2.0: đập thủy điện

Tài liệu cho người phát triển: vì sao giao diện như vậy, và làm tới đâu. So sánh với ứng dụng cùng loại: [doi-thu.md](doi-thu.md).

## Ẩn dụ

- **Nước** là cơn muốn lướt. Mực nước hồ = phút giải trí hôm nay / ngân sách. Đầy tới đỉnh là hết ngân sách, vượt thì tràn đập.
- **Con đập** là bạn. Tường đá rơi xuống khi mở app giải trí và đứng đó cho tới khi có quyết định.
- **Điện (kWh)** là phần thưởng: mỗi lần Thoát 1 kWh (tính tối đa 12 lần mỗi ngày, để không ai mở app chỉ để ghi điểm), mỗi lần làm việc khác 2 kWh (tính tối đa 6 lần mỗi ngày), mỗi 25 phút học 3 kWh.
- **Cấp đập** theo tổng điện: Đập đất, Đập đá, Đập bê tông, Đập vòm, Nhà máy thủy điện.
- **Ngày giữ đập** (chuỗi ngày): số ngày liên tiếp không vượt ngân sách.

Giọng điệu: nghiêm khắc nhưng hài. Không chê bai người dùng.

## Ngôn ngữ hình ảnh (từ 31/12/2026)

Bản 2.0 dùng nền xanh đen, màu lục lam phát sáng, thẻ bo góc và ô icon, nên trông như giao diện máy sinh ra. Bản này lấy mọi thứ từ chính con đập.

- **Màu có nghĩa** (`shared/design-tokens/tokens.json`): ngọc là nước, vàng là điện, đỏ phù sa là quá ngân sách, trắng ngà là thứ để bấm. Nước sông Đà mùa xuân xanh ngọc bích, mùa thu "lừ lừ chín đỏ". Không dùng màu để trang trí.
- **Điểm nhấn duy nhất: thước đo mực nước.** Trên máy tính, cả thanh bên là hồ chứa, nước dâng theo số phút hôm nay, vạch đỏ là ngân sách (`agent/ui/src/components/Gauge.tsx`). Trong cảnh đập, thước dựng ở mép hồ.
- **Biển tráng men:** bảng hỏi trên tường và mục đang chọn là biển trắng ngà, chữ xanh đậm.
- **Chữ:** Barlow Condensed (chữ biển báo) cho tiêu đề và con số, Be Vietnam Pro để đọc.
- **Không có:** thẻ bọc nội dung, bóng đổ, chuyển màu trang trí, ô icon, chữ cái thay ảnh đại diện, nhãn hình viên thuốc, dấu "·" nối câu. Một phần được giữ lại với nhau bằng một đường kẻ và khoảng trống. Chỉ thứ cần chú ý hoặc đang chạy mới là khối màu đặc.
- **Nói khi có chuyện:** trạng thái bình thường ("đang canh") không cần nhãn, chỉ báo khi có gì sai.

Biểu tượng app vẽ bằng `shared/brand/make_icons.py`.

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

## Chuyển động

Mượt, không phô trương. Chỉ đổi vị trí, tỉ lệ và độ trong suốt, dưới 300 ms, bắt đầu nhanh và dừng êm, không nảy, lúc nào cũng ngắt được.

- **Quay lại** (vuốt mép hoặc nút): trang đang mở thu nhỏ quanh giữa, bo góc, mờ và trong dần theo ngón tay; trang phía sau rõ nét. Android: `ui/Motion.kt` (làm mờ từ Android 12, máy cũ hơn chỉ trong dần). Trang web: `ios/src/motion.ts`. Máy tính: thu nhỏ và trong dần, không làm mờ.
- **Vào trang con:** trang mới vào từ bên phải một đoạn ngắn. **Đổi tab:** trang cũ tắt trước, trang mới hiện lên.
- **Nút** lún nhẹ khi bấm; **con số và thanh đo** chạy tới giá trị mới thay vì nhảy.

## Phiên xem trên các nền tảng

| | Đếm giờ | Mốc | 10 giây cuối | Hết giờ |
| --- | --- | --- | --- | --- |
| Android | Viên kéo được và thông báo | Biển thả từ trên | Đập mờ trên màn hình | Vỡ đập, mở DopaDam |
| Máy tính | Cửa sổ nhỏ góc trên phải (`hud/`, `visit.rs`) | Cùng cửa sổ, lớn ra | Cùng cửa sổ | Vỡ đập kín màn hình, chương trình thu nhỏ |
| Trình duyệt | Viên kéo được trên trang (`content/visit.ts`) | Biển trên trang | Đập dâng dưới trang | Tab chuyển sang `timeup.html` |
| iPhone | Trong app và thông báo; iOS không cho vẽ đè lên app khác | Thông báo | Trong app | Màn hình "Hết giờ" khi mở lại |

## Tiến độ

- [x] Bộ màu, phông chữ
- [x] Bộ vẽ: nước, tường đá, vết nứt, vỡ đập, tuabin, cảnh đập, Hải Ly (`ui/dam/`)
- [x] Màn hình cảnh báo mới, phiên cho vào (viên đếm giờ, mốc, 10 giây cuối, vỡ đập), màn hình Hết giờ
- [x] Năm tab và trang con, lần đầu mở
- [x] Điện, cấp đập, chuỗi ngày, huy hiệu; app hay mở nhất
- [x] Test, máy ảo, phát hành Android (2.0.0)
- [x] Trang web điện thoại: tab và chủ đề đập (`extension/src/ui/dam/`, dùng chung)
- [x] Extension và app máy tính: cảnh báo, tổng quan theo chủ đề đập
- [x] Chuyển động mượt trên Android, trang web, máy tính
- [x] Máy tính: năm mục, lần đầu mở, cửa sổ đếm giờ, màn hình Hết giờ, điện và huy hiệu
- [x] Extension: viên đếm giờ trên trang, trang Hết giờ
- [x] iPhone: năm tab, điện, phiên xem, màn hình Hết giờ
