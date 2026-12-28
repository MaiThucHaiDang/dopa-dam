# Mở đăng nhập cho DopaDam

Làm một lần, khoảng 15 phút, trên máy tính. Không tốn tiền. Làm xong thì mục **Tài khoản và đồng bộ** tự hiện trong app của mọi người, không ai phải cài lại.

Phần A là đủ để đăng nhập bằng email. Phần B thêm nút **Đăng nhập bằng Google**, nên có nếu cho bạn bè dùng, vì không ai phải nhớ mật khẩu.

## A. Máy chủ Supabase

1. Vào <https://supabase.com>, đăng nhập bằng GitHub. Lần đầu Supabase bắt tạo organization (chỗ chứa các project): Name `DopaDam`, Type **Personal**, Plan **Free**. Rồi bấm **New project**.
   - Name: `dopadam`. Region: **Southeast Asia (Singapore)**.
   - Database password: bấm **Generate a password** và lưu lại. App không dùng mật khẩu này.
   - Data access: giữ cả ba ô đang tích (**Data API** bắt buộc bật).
2. Chờ project tạo xong, mở **SQL Editor**, dán toàn bộ [setup.sql](https://raw.githubusercontent.com/MaiThucHaiDang/dopa-dam/main/supabase/setup.sql), bấm **Run**. Kết quả đúng là "Success. No rows returned".
3. Mở **Authentication → Sign In / Providers**, ở phần **User Signups** (phía trên danh sách Auth Providers, không phải trong bảng Email) tắt **Confirm email**, bấm **Save changes**. Máy chủ email đi kèm gói miễn phí chỉ gửi được rất ít thư, để bật thì bạn bè sẽ không nhận được thư xác nhận.
4. Mở **Authentication → URL Configuration**:
   - **Site URL**: `https://maithuchaidang.github.io/dopa-dam/`
   - **Redirect URLs**, chép đúng từng chữ, thêm hai dòng: `dopadam://auth-callback` và `https://maithuchaidang.github.io/dopa-dam/reset.html`
5. Mở **Project Settings → API Keys**, chép khóa ở mục **Publishable key**. Project URL là `https://<mã project>.supabase.co`, mã project nằm trong địa chỉ trang quản trị, sau chữ `/project/`. Cần hai thứ:
   - **Project URL**, dạng `https://abcdefgh.supabase.co`
   - khóa **publishable**, bắt đầu bằng `sb_publishable_` (hoặc khóa **anon** ở mục Legacy)

   Hai thứ này công khai được. **Không bao giờ** đưa khóa `service_role` hay `sb_secret_…` cho ai hay vào mã nguồn: khóa đó đọc được dữ liệu của mọi người.

## B. Đăng nhập bằng Google

1. Vào <https://console.cloud.google.com>, tạo project mới tên `DopaDam`.
2. Mở **Google Auth Platform** (tên cũ: OAuth consent screen), bấm **Get started**. App name `DopaDam`, email hỗ trợ là email của bạn, Audience chọn **External**, điền email liên hệ, bấm **Create**.
3. Mở mục **Branding**, điền rồi bấm **Save** (thiếu thì nút Publish app bị mờ):
   - **Application home page**: `https://maithuchaidang.github.io/dopa-dam/`
   - **Application privacy policy link**: `https://maithuchaidang.github.io/dopa-dam/privacy.html`
   - **Authorized domains**: `maithuchaidang.github.io`

   Logo để trống: có logo thì Google bắt duyệt. Rồi mở mục **Audience**, bấm **Publish app**. Không làm bước này thì chỉ những email bạn thêm bằng tay mới đăng nhập được. DopaDam chỉ xin tên và email nên Google không bắt duyệt.
4. Mở mục **Clients → Create client**. Loại **Web application**. Ở **Authorized redirect URIs** thêm `<Project URL>/auth/v1/callback`, ví dụ `https://abcdefgh.supabase.co/auth/v1/callback`. Bấm **Create**, chép **Client ID** và **Client secret**.
5. Quay lại Supabase: **Authentication → Sign In / Providers → Google**, bật lên, dán Client ID và Client secret, bấm **Save**. Client secret chỉ dán ở đây, không gửi cho ai.

## C. Bật lên cho mọi người

Sửa file [`ios/public/app-config.json`](../ios/public/app-config.json) rồi commit vào `main`:

```json
"supabaseUrl": "https://abcdefgh.supabase.co",
"supabaseAnonKey": "khóa anon hoặc publishable",
"google": true
```

`google` để `false` nếu chưa làm phần B. Vài phút sau, app tự nhận trong lần mở kế tiếp; muốn nhanh thì bấm **Kiểm tra lại** trong **Cài đặt → Tài khoản và đồng bộ**.

## Cần biết

- **Quên mật khẩu:** nút này gửi thư đặt lại mật khẩu, nên cũng vướng giới hạn thư của gói miễn phí. Muốn chạy ổn cho nhiều người: **Authentication → Emails → SMTP Settings**, dùng Gmail của bạn (`smtp.gmail.com`, cổng `465`, một *mật khẩu ứng dụng* tạo ở tài khoản Google). Ai dùng nút Google thì không cần.
- **Gói miễn phí tự tạm dừng** sau 7 ngày không ai dùng. App vẫn chặn bình thường; vào trang Supabase bấm **Restore** là đồng bộ chạy lại.
- **Dữ liệu trên máy chủ** gồm tag, cài đặt, giờ học, tên app hoặc trang bị chặn và lựa chọn mỗi lần. Mỗi tài khoản chỉ đọc được dữ liệu của mình, nhưng bạn, chủ project, xem được tất cả trong trang quản trị. Nên nói trước với bạn bè điều này.
