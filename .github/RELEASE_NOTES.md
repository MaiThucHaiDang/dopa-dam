DopaDam hỏi "Bạn mở … để làm gì?" mỗi khi bạn mở một ứng dụng hay trang web giải trí. Bạn **Thoát** ngay được, còn nút **Vào** phải chờ vài giây; mở càng nhiều lần thì chờ càng lâu. Nó không cấm, chỉ chen vào một nhịp để bạn kịp nghĩ.

## Mới trong 2.0

- **Diện mạo mới theo chủ đề đập thủy điện.** Mở app giải trí thì tường đá rơi xuống; Thoát thì tường kéo lên; Vào thì cửa xả mở.
- **Thấy giờ đang trôi.** Đồng hồ nhỏ nổi trên màn hình và trên thanh thông báo, con đập nhỏ báo mốc 10, 5, 1 phút, 10 giây cuối đập nứt dần, hết giờ thì vỡ và đưa bạn ra.
- **Năm tab rõ ràng:** Đập, Canh giữ, Tập trung, Thống kê, Tôi. Mỗi mục cài đặt có trang riêng.
- **Điện và huy hiệu:** mỗi lần quay đầu, làm việc khác hay học xong đều phát điện, xây dần đập đất thành nhà máy thủy điện.
- **Ngoài app:** widget "Đập hôm nay" và ô "Tập trung 25 phút" trong bảng Cài đặt nhanh của Android.

## Tải file nào

| Thiết bị | File |
| --- | --- |
| Điện thoại Android 8 trở lên | `DopaDam-android.apk` |
| Máy tính Windows 10, 11 | `DopaDam_…_x64-setup.exe` |
| Máy tính Ubuntu, Debian | `DopaDam_…_amd64.deb` |
| Máy tính Linux khác | `DopaDam_…_amd64.AppImage` |
| Trình duyệt Edge, Chrome, Brave trên máy tính | `DopaDam-extension.zip` |
| iPhone | `DopaDam-unsigned.ipa` (phải tự ký, xem [hướng dẫn](https://github.com/MaiThucHaiDang/dopa-dam/blob/main/ios/native/HUONG-DAN.md)) |

## Cài trên Android

1. Mở `DopaDam-android.apk`, cho phép cài từ nguồn này.
2. Mở DopaDam → **Mở hướng dẫn** và bật các quyền còn thiếu. Quyền Trợ năng để DopaDam biết ứng dụng nào vừa mở; nó không đọc nội dung màn hình.
3. Máy không cho bật Trợ năng: mở Thông tin ứng dụng DopaDam → menu ba chấm → **Cho phép cài đặt hạn chế**, rồi bật lại.
4. Máy Xiaomi, Samsung, Oppo, Vivo, Huawei: làm thêm các bước riêng trong trang Hướng dẫn, nếu không máy hay tự tắt DopaDam.
5. Muốn chặn cả YouTube, Facebook trong Chrome: **Ứng dụng → Trang web trong trình duyệt**. Quyền này không bắt buộc và chỉ đọc thanh địa chỉ.

## Cài trên máy tính

- **Windows:** chạy file cài. Nếu hiện "Windows đã bảo vệ máy tính của bạn", bấm **Thông tin thêm → Vẫn chạy** (bộ cài chưa có chữ ký số).
- **Ubuntu:** `sudo apt install ./DopaDam_…_amd64.deb`, mở DopaDam, bấm **Cài tiện ích GNOME**, rồi đăng xuất và đăng nhập lại.
- **Trình duyệt:** giải nén `DopaDam-extension.zip` vào một thư mục cố định trong thư mục nhà. Mở `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`), bật **Chế độ dành cho nhà phát triển**, bấm **Tải tiện ích đã giải nén** và chọn thư mục đó. Extension tự nối với chương trình DopaDam.

## Cần biết trước

- **Đăng nhập và đồng bộ** mở khi máy chủ của DopaDam sẵn sàng; mục đó tự hiện trong Cài đặt, không cần cài lại. Không đăng nhập thì mọi dữ liệu chỉ nằm trên máy bạn.
- **Android:** ai đang dùng bản 0.1.0 phải gỡ trước khi cài. Từ 0.2.0 trở đi thì cài đè được, dữ liệu còn nguyên.
- App Android và chương trình máy tính thỉnh thoảng đọc một file công khai trên trang của DopaDam để biết có máy chủ và bản mới hay không. Lượt đọc này không kèm thông tin gì về bạn.
- Ai muốn tắt DopaDam thì vẫn tắt được: phải chờ 60 giây và gõ một câu xác nhận.
