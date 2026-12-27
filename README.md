# DopaDam

DopaDam chen một khoảng dừng ngắn giữa cú bấm vô thức và nội dung giải trí, trên điện thoại Android, máy tính Windows hoặc Linux (GNOME) và trình duyệt Edge hay Chrome, rồi siết khoảng dừng đó chặt hơn trong giờ học. Ứng dụng cảnh báo chứ không cấm: nút Thoát luôn bấm được ngay, nút Vào chỉ mở sau vài giây đếm ngược.

- Đặc tả: [DopaDam-dac-ta.md](DopaDam-dac-ta.md)
- Thiết kế kỹ thuật: [docs/thiet-ke-ky-thuat.md](docs/thiet-ke-ky-thuat.md)
- Checklist nghiệm thu: [docs/nghiem-thu.md](docs/nghiem-thu.md)

## Tải về

Bộ cài sẵn cho mọi nền tảng nằm ở [Releases](https://github.com/MaiThucHaiDang/dopa-dam/releases): bộ cài Windows, gói `.deb` và AppImage cho Linux, extension trình duyệt (`.zip`), APK Android và file `.ipa` chưa ký cho iPhone. Trang release ghi file nào dành cho thiết bị nào và cách cài. Mỗi tag `v*` được workflow `release.yml` build và test lại từ đầu trước khi phát hành.

## Tính năng thêm ngoài phần chặn

- **Tiến bộ tuần này:** thẻ so 7 ngày gần nhất với 7 ngày trước đó (tỉ lệ rời đi, số giây đến lúc Thoát, số lần mở giải trí trong giờ học), có trên agent, app Android và popup của extension khi chạy riêng.
- **Giờ nguy cơ:** bản đồ nhiệt cho thấy bạn hay mở giải trí vào giờ nào; một nút thêm khung giờ mà ở đó thời gian chờ dài hơn một cấp. Có trên agent, app Android và trang tùy chọn của extension khi chạy riêng.
- **Chế độ bài giảng trên YouTube:** khi mở một link được phép, extension ẩn cột gợi ý, Shorts, lối về trang chủ và màn hình cuối video, chỉ để lại bài giảng.

## Cài lần đầu, theo thứ tự

1. **Agent máy tính:** trên Windows, build bộ cài (mục Agent Windows bên dưới), cài và chạy một lần. Agent tự chạy cùng Windows và tự đăng ký cầu nối với Edge. Trên Linux, làm theo mục "Agent Linux (GNOME)" bên dưới, gồm cả tiện ích GNOME Shell.
2. **Extension trình duyệt:** build rồi "Load unpacked" thư mục `extension/dist`, khởi động lại trình duyệt. Trang Tổng quan của agent sẽ báo "Đã nối".
3. **App Android:** build APK, cài lên điện thoại, mở **Hướng dẫn và kiểm tra quyền** và làm hết các bước (Trợ năng, thông báo, pin, các bước của Xiaomi).
4. **Đồng bộ (tùy chọn):** làm theo mục "Đồng bộ và đăng nhập" để điện thoại và máy tính dùng chung tag, bộ đếm và Chế độ Học. Bỏ qua bước này thì mỗi thiết bị vẫn chạy đầy đủ với dữ liệu riêng.

Những gì cần tự kiểm tra trên máy thật (điện thoại Xiaomi, game toàn màn hình, project Supabase thật) nằm trong [docs/nghiem-thu.md](docs/nghiem-thu.md).

## Cấu trúc

| Thư mục | Thành phần |
| --- | --- |
| `extension/` | Extension trình duyệt Edge và Chromium (TypeScript, Manifest V3) |
| `android/` | App Android (Kotlin, Jetpack Compose) |
| `agent/` | Agent máy tính cho Windows và Linux (Tauri 2: Rust + React) |
| `linux/` | Tiện ích GNOME Shell cho agent trên Linux (GJS) |
| `supabase/` | Cấu trúc bảng và quy tắc bảo mật cho phần đồng bộ |
| `shared/` | Token giao diện, biểu tượng và bộ test vector dùng chung |
| `docs/` | Tài liệu kỹ thuật |

## Extension Edge

Cần Node.js 20 trở lên.

```bash
cd extension
npm install
npm run check      # kiểm tra kiểu + unit test + build ra extension/dist
npm run e2e        # chạy thử đầu-cuối trong Microsoft Edge (chế độ ẩn)
```

Cài vào Edge: mở `edge://extensions`, bật **Chế độ nhà phát triển**, chọn **Load unpacked** và trỏ tới thư mục `extension/dist`. ID của extension cố định là `oaidmfkacjppoliemldjfbpnilmeejid` (nhờ trường `key` trong manifest), agent dùng ID này để nhận kết nối.

## App Android

Cần JDK 17 và Android SDK (platform 35). Build bằng script, script tự tìm JDK Temurin 17 trong `%LOCALAPPDATA%\Programs\Eclipse Adoptium` nếu chưa đặt `JAVA_HOME`:

```powershell
.\android\build.ps1                      # unit test + APK release (ký bằng khóa debug của máy)
.\android\build.ps1 assembleDebug        # chỉ APK debug
```

Vì sao có `build.ps1`: các công cụ Java trên Windows không đọc được đường dẫn có chữ có dấu (ví dụ `D:\Học\...`), nên script tạm ánh xạ repo sang một ổ đĩa ảo (lệnh `subst`) trong lúc build rồi gỡ ra. Nếu repo nằm ở đường dẫn chỉ có chữ không dấu thì cũng có thể chạy thẳng `android\gradlew.bat`.

Cài lên điện thoại: `adb install -r android\app\build\outputs\apk\release\app-release.apk` (hoặc chép file APK sang điện thoại rồi mở), sau đó mở DopaDam → **Hướng dẫn và kiểm tra quyền**.

Kiểm thử trên máy ảo hoặc điện thoại thật đang cắm cáp: `python android/e2e/emulator_test.py --shots <thư mục ảnh>` (máy ảo có thể chạy ẩn: `emulator -avd <tên> -no-window`).

## Agent Windows

Cần Rust (rustup, bộ MSVC), Node.js và WebView2 (có sẵn trên Windows 10/11).

```powershell
cd agent
npm install
npx tauri build          # build giao diện + Rust bản release + bộ cài NSIS
```

Bộ cài nằm ở `agent\src-tauri\target\release\bundle\nsis\DopaDam_<phiên bản>_x64-setup.exe`. Cài cho người dùng hiện tại, không cần quyền quản trị. Lần chạy đầu, agent tự bật chạy cùng Windows (chạy ẩn ở khay hệ thống) và tự đăng ký cầu nối với Edge, nên extension Edge nối được ngay khi Edge khởi động lại.

Kiểm tra cho người phát triển:

```powershell
cd agent; npm run check                      # kiểm tra kiểu + test giao diện + build giao diện
cd src-tauri; cargo test; cargo clippy --all-targets
cd ..\..\extension; npm run build; node test\e2e\with-agent.mjs   # Edge + agent qua native messaging
python agent\e2e\desktop_test.py             # bật cảnh báo thật trên Notepad (sẽ hiện cửa sổ lên màn hình)
```

## Agent Linux (GNOME)

Đã kiểm chứng trên Ubuntu 26.04 trong một phiên GNOME Shell 50 riêng, không màn hình. Những gì còn phải thử trên phiên đăng nhập thật nằm trong [docs/nghiem-thu.md](docs/nghiem-thu.md).

Cần các gói hệ thống để build (Ubuntu/Debian), cùng Rust (rustup) và Node.js:

```bash
sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev libxdo-dev build-essential pkg-config
```

```bash
cd agent
npm install
npx tauri build          # build giao diện + Rust bản release + gói .deb và AppImage
```

Gói nằm trong `agent/src-tauri/target/release/bundle/`. Cài gói `.deb` bằng `sudo apt install ./DopaDam_0.2.1_amd64.deb` (tên gói trong hệ thống là `dopa-dam`, gỡ bằng `sudo apt remove dopa-dam`). Dữ liệu lưu ở `$XDG_DATA_HOME/DopaDam` (mặc định `~/.local/share/DopaDam`).

**Tiện ích GNOME Shell.** Trên GNOME dùng Wayland, agent không tự biết cửa sổ nào ở phía trước, không thu nhỏ được cửa sổ khác và không đặt cảnh báo lên trên được; tiện ích làm ba việc này qua socket `$XDG_RUNTIME_DIR/dopadam-agent.sock`. Trên phiên X11 agent tự theo dõi cửa sổ, không cần tiện ích.

Cách cài: mở DopaDam, ở trang Tổng quan bấm **Cài tiện ích GNOME**, rồi đăng xuất và đăng nhập lại. Agent mang sẵn tiện ích trong chương trình, chép nó vào `~/.local/share/gnome-shell/extensions/dopadam@dang` và thêm vào danh sách tiện ích được bật; không cần terminal. Khi chạy từ mã nguồn mà chưa có agent, có thể chép tay:

```bash
./linux/gnome-shell-extension/install.sh      # chép vào ~/.local/share/gnome-shell/extensions, không cần sudo
# đăng xuất rồi đăng nhập lại, sau đó:
gnome-extensions enable dopadam@dang
```

Không có tiện ích lẫn X11 (ví dụ Wayland trên KDE hay Sway) thì agent vẫn chạy nhưng không canh được chương trình trên máy tính; trang web vẫn được extension canh.

**Extension trình duyệt.** Build extension như mục Extension Edge, rồi mở `chrome://extensions` (hoặc `edge://extensions`, `brave://extensions`), bật chế độ nhà phát triển, "Load unpacked" thư mục `extension/dist`. Agent đăng ký cầu nối cho Edge, Chrome, Chromium và Brave khi thư mục cấu hình của chúng có trong `~/.config`. Trình duyệt cài bằng snap (Brave, Chromium trên Ubuntu) không khởi động được cầu nối bên ngoài snap; ở đó extension tự nối với agent qua WebSocket trên `127.0.0.1:47653`, không cần đăng ký gì. Hãy để thư mục extension trong thư mục nhà và không đặt tên bắt đầu bằng dấu chấm, vì snap không đọc được chỗ khác.

Kiểm tra cho người phát triển:

```bash
cd linux/gnome-shell-extension && node --test      # logic giao thức của tiện ích
cd extension && npm run check                      # unit test + build
cd extension && npm run e2e                        # đầu-cuối trên Chromium, xem biến môi trường dưới đây
```

Hai biến môi trường cho test đầu-cuối trên Linux: `PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64` khi Playwright không nhận ra bản phân phối, và `DOPADAM_E2E_CHANNEL=chromium` để dùng Chromium thay cho Edge.

## Bản web cho điện thoại

Địa chỉ: <https://maithuchaidang.github.io/dopa-dam/>. Mã nằm trong `ios/`, mỗi lần `main` đổi thì workflow `ios-pages.yml` tự đưa bản mới lên.

- **Android:** mở bằng Chrome, thêm vào màn hình chính, rồi mở YouTube, Facebook, TikTok… từ DopaDam thay cho biểu tượng gốc. Trang hỏi trước, chọn Vào thì mới mở ứng dụng. Trang web không biết khi ứng dụng gốc được mở thẳng và không tự kéo người dùng ra khi hết giờ; app Android làm được cả hai.
- **iPhone:** cần thêm ba phím tắt, xem mục iPhone bên dưới.

## iPhone

Có hai bản. Chưa bản nào được thử trên iPhone thật:

- **Trang web + Phím tắt** (`ios/`, hướng dẫn ở `ios/HUONG-DAN.md`): một trang tĩnh mở trong Safari, do tự động hóa của ứng dụng Phím tắt gọi mỗi khi mở app được canh. Không cần Mac hay tài khoản nhà phát triển. Đã chạy thử trong trình duyệt ở kích thước màn hình iPhone (`cd ios && npm run check`, `npm run e2e`).
- **Ứng dụng gốc** (`ios/native/`, hướng dẫn ở `ios/native/HUONG-DAN.md`): app SwiftUI, biên dịch bằng workflow GitHub Actions trên máy Mac của GitHub rồi cài bằng Sideloadly. Mỗi lần push, GitHub biên dịch ra file `.ipa` chưa ký và chạy app trên iPhone giả lập. Lần chạy gồm test cho hai hành động Phím tắt và các kiểm thử giao diện theo danh sách kiểm tra, có chụp màn hình từng bước. Phần lõi `DopaDamCore` chạy test được cả trên Linux (`swift test`). File `.ipa` có sẵn trong mục Releases của kho.

## Đồng bộ và đăng nhập (Supabase)

Không bắt buộc: chưa cấu hình thì mỗi thiết bị vẫn chạy đầy đủ với dữ liệu riêng. Cần làm một lần:

1. **Tạo project Supabase** (gói miễn phí). Vào **SQL Editor**, dán toàn bộ [`supabase/setup.sql`](supabase/setup.sql) và chạy một lần (file này là các migration ghép lại; sửa migration thì chạy `npm run setup-sql`).
2. **Đăng nhập bằng email:** **Authentication → Sign In / Providers → Email** đang bật sẵn. Nếu không muốn bước xác nhận qua email, tắt **Confirm email**.
3. **Đăng nhập bằng Google** (tùy chọn):
   - Google Cloud Console → **APIs & Services → Credentials**, tạo **OAuth client ID** loại *Web application*, thêm *Authorized redirect URI* `https://<project>.supabase.co/auth/v1/callback`.
   - Tạo thêm một OAuth client loại *Android*: package `com.dang.dopadam`, SHA-1 lấy bằng `keytool -list -v -keystore %USERPROFILE%\.android\debug.keystore -alias androiddebugkey -storepass android` (APK release cũng ký bằng khóa này).
   - Supabase → **Providers → Google**: bật, dán Client ID và Client secret của client *Web*.
   - Supabase → **Authentication → URL Configuration → Redirect URLs**: thêm `dopadam://auth-callback` (agent nhận kết quả đăng nhập Google qua link này).
4. **Điền khóa vào hai file cục bộ** (đã nằm trong `.gitignore`, không commit), lấy ở **Project Settings → API**. Chỉ dùng *anon key*, không bao giờ dùng *service_role key*:
   - Agent: chép `agent/src-tauri/config.local.example.json` thành `config.local.json`, điền `supabaseUrl` và `supabaseAnonKey`.
   - Android: chép `android/secrets.properties.example` thành `secrets.properties`, điền `SUPABASE_URL`, `SUPABASE_ANON_KEY` và `GOOGLE_WEB_CLIENT_ID` (Client ID của client *Web*).
5. Build lại agent và app Android, rồi đăng nhập cùng một tài khoản ở **Cài đặt → Tài khoản và đồng bộ** trên cả hai.

Kiểm tra cho người phát triển (không cần project thật):

```powershell
# Cửa sổ 1, từ thư mục gốc của repo:
cd supabase; npm install; npm test        # cấu trúc bảng, RLS, "bản mới hơn thắng", nhật ký chỉ thêm
node test\mock-server.mjs 54329           # server giả, để chạy

# Cửa sổ 2, từ thư mục gốc của repo:
$env:DOPADAM_MOCK_SUPABASE = "http://127.0.0.1:54329"
cd agent\src-tauri; cargo test -- --ignored; cd ..\..   # agent: đăng ký, đăng nhập, đẩy/kéo giữa hai máy, xóa dữ liệu
.\android\build.ps1 testDebugUnitTest                   # Android: như trên, qua SupabaseApi thật
```

## Token giao diện và biểu tượng

```bash
node shared/design-tokens/generate.mjs          # sinh token cho 3 nền tảng, kiểm tra tương phản AA
node shared/design-tokens/generate.mjs --check  # chỉ kiểm tra, không ghi file
python shared/brand/make_icons.py               # vẽ lại biểu tượng (cần Pillow)
```
