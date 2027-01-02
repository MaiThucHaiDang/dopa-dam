import { useState } from "react";
import { api, shellExtensionState } from "../api";
import { ErrorBanner, useSubmit } from "../components/Confirm";
import { PageHead, Switch } from "../components/ui";
import { useData } from "./context";
import { ShellExtensionPanel } from "./ShellExtensionPanel";
import { usePlatform } from "./usePlatform";

export function ConnectPage({ onBack }: { onBack: () => void }) {
  const [reloads, setReloads] = useState(0);
  const platform = usePlatform(reloads);
  const linux = platform.os === "linux";
  const [o, reload] = useData(api.overview, reloads);
  const { submit, error, dialog } = useSubmit(reload);
  const [hostMessage, setHostMessage] = useState<string | null>(null);
  const linked = o?.extensions.filter((e) => e.compatible) ?? [];
  const mismatched = o?.extensions.find((e) => !e.compatible);
  return (
    <div className="page">
      <PageHead title="Kết nối và hướng dẫn" sub="Cho đập thấy chương trình và trang web, và gọi người gác mỗi lần đăng nhập." onBack={onBack} />
      <ErrorBanner error={error} />

      {o && (
        <section className="card">
          <h2>Trình duyệt</h2>
          <p>
            <span className={`dot${linked.length ? " on" : ""}`} />
            {linked.length
              ? `Đã nối ${linked.length} profile trình duyệt (extension ${linked[0].extVersion ?? "?"}). Trang web dùng chung bộ đếm với máy tính.`
              : "Chưa có extension nào nối với DopaDam. Mở trình duyệt có cài extension DopaDam để nối."}
          </p>
          {mismatched && (
            <p className="notice">
              Có extension khác phiên bản (extension {mismatched.extVersion ?? "?"}, ứng dụng {o.version}). Hãy build lại cả hai cùng một phiên bản.
            </p>
          )}
          {!o.hostRegistered && (
            <div className="split">
              <span className="muted">
                Chưa đăng ký cầu nối với trình duyệt.{linux && " Trình duyệt cài bằng snap không cần đăng ký."}
              </span>
              <button
                className="btn-secondary small-btn"
                onClick={() =>
                  void api.registerHost().then(
                    () => {
                      setHostMessage("Đã đăng ký. Khởi động lại trình duyệt để extension nối vào.");
                      reload();
                    },
                    (e) => setHostMessage(String(e)),
                  )
                }
              >
                Đăng ký lại
              </button>
            </div>
          )}
          {hostMessage && <p className="faint">{hostMessage}</p>}
        </section>
      )}

      {o && (
        <section className="card">
          <Switch
            title="Tự chạy khi đăng nhập máy tính"
            detail="Tắt thì lần sau bật máy sẽ không được bảo vệ."
            checked={o.autostart}
            onChange={(on) =>
              void submit("Không tự chạy DopaDam khi mở máy: lần sau bật máy sẽ không được bảo vệ.", (confirmed) => api.setAutostart(on, confirmed))
            }
          />
        </section>
      )}

      {linux && shellExtensionState(platform) !== "none" && (
        <section className="card">
          <h2>Tiện ích GNOME</h2>
          {shellExtensionState(platform) === "ok" && (
            <p>
              <span className="dot on" />
              Đã nối với GNOME Shell.
            </p>
          )}
          <ShellExtensionPanel platform={platform} onChanged={() => setReloads((n) => n + 1)} />
        </section>
      )}

      {linux ? (
        <LinuxInstall />
      ) : (
      <section className="card">
        <h2>Cài extension cho Edge</h2>
        <ol className="steps">
          <li>
            Tải <code>DopaDam-extension.zip</code> ở trang phát hành của DopaDam trên GitHub, giải nén vào một thư mục cố định.
          </li>
          <li>
            Mở <code>edge://extensions</code>, bật <strong>Chế độ nhà phát triển</strong> ở góc trái.
          </li>
          <li>
            Bấm <strong>Load unpacked</strong> (Tải tiện ích đã giải nén) và chọn thư mục vừa giải nén.
          </li>
          <li>
            Trong thẻ DopaDam, bật <strong>Cho phép trong InPrivate</strong> để cửa sổ InPrivate cũng được bảo vệ.
          </li>
          <li>Khởi động lại Edge. Mục Trình duyệt ở đầu trang sẽ báo "Đã nối" khi extension tìm thấy agent.</li>
        </ol>
        <p className="muted">
          Dùng nhiều profile Edge thì cài extension ở từng profile; tất cả dùng chung một bộ đếm qua agent. Trình duyệt khác
          (Chrome, Cốc Cốc…) không có extension: gán tag Giải trí cho chúng ở mục Canh giữ để không lách qua được.
        </p>
      </section>
      )}

      <section className="card">
        <h2>DopaDam hoạt động thế nào</h2>
        <p className="muted">
          Khi một chương trình hoặc trang web gắn tag Giải trí hay Game lên phía trước, DopaDam hiện câu hỏi "Bạn mở … để làm
          gì?". Thoát luôn bấm được ngay, Enter và Esc cũng là Thoát. Nút Vào khóa vài giây và chỉ bấm được bằng chuột: 5 giây
          lần đầu trong giờ, 10 giây lần 2–3, 20 giây từ lần thứ 4, 30 giây khi đang học. Dùng hết ngân sách giải trí thì không vào được nữa, tới 4 giờ sáng.
        </p>
        <p className="muted">
          Chọn Vào thì được dùng trong 5, 15 hoặc 30 phút (đang học: 5 hoặc 10). Một đồng hồ nhỏ đếm ở góc
          màn hình, báo khi còn 10, 5 và 1 phút; 10 giây cuối đập nứt dần, hết giờ thì vỡ và chương trình được thu nhỏ. Game có độ trễ: cảnh báo hiện sau khi game đã mở đủ số giây cài đặt; game chạy toàn màn hình độc
          quyền sẽ được thu nhỏ để cảnh báo hiện lên được.
        </p>
        <p className="muted">
          Giảm bảo vệ (bỏ tag Giải trí, giảm thời gian khóa, nới ngân sách, tắt bảo vệ, thoát DopaDam…) phải chờ 60 giây rồi
          gõ "tôi chọn giảm bảo vệ".
        </p>
      </section>

      <section className="card">
        <h2>Chế độ Học</h2>
        <p className="muted">
          Bật tay 25, 50 hoặc 90 phút kèm nhãn (ví dụ "Ôn Hệ điều hành"), hoặc đặt khung giờ cố định theo tuần (ví dụ T2–T6,
          19:30–22:00). Trong giờ học, nút Vào khóa 30 giây, chỉ cho vào 5 hoặc 10 phút, và tag, mức cản trở, ngân sách bị
          khóa; vẫn thêm được link học được phép. Cảnh báo nhắc lại nhãn phiên học để quay về việc đang làm.
        </p>
        <p className="muted">
          Kết thúc sớm, xóa hoặc rút ngắn khung giờ, hay bỏ qua hôm nay đều phải qua bước chờ 60 giây. Bỏ qua một ngày sau này
          thì không cần. Đã đăng nhập thì bật ở máy tính hay điện thoại, thiết bị còn lại cũng vào giờ học trong khoảng một
          phút.
        </p>
      </section>

      <section className="card">
        <h2>Đọc trang Thống kê</h2>
        <p className="muted">
          Biểu đồ "Số giây trung bình đến lúc bấm Thoát" là chỉ số chính: con số giảm dần nghĩa là bạn dừng lại nhanh hơn, ít
          giằng co hơn. Biểu đồ lần bị chặn cho thấy tỉ lệ Thoát so với Vào; biểu đồ thời gian theo tag có đường gạch là ngân
          sách giải trí mỗi ngày. Số liệu gộp cả máy tính, trình duyệt và điện thoại (khi đã đăng nhập).
        </p>
      </section>

      <section className="card">
        <h2>Khi có trục trặc</h2>
        <ul className="steps">
          <li>Extension không nối: ở đầu trang này bấm "Đăng ký lại" rồi khởi động lại trình duyệt.</li>
          {linux ? (
            <>
              <li>
                Không thấy biểu tượng DopaDam ở khay hệ thống: mở lại DopaDam từ menu ứng dụng. GNOME cần tiện ích AppIndicator
                để hiện khay.
              </li>
              <li>
                Trang Đập báo chưa nối với GNOME Shell: đăng xuất rồi đăng nhập lại sau khi cài tiện ích. Vẫn chưa nối thì bấm
                "Cài lại tiện ích" ở trang này, hoặc chạy <code>gnome-extensions info dopadam@dang</code> để xem GNOME báo gì.
              </li>
            </>
          ) : (
            <>
              <li>Không thấy biểu tượng DopaDam ở khay hệ thống: mở lại DopaDam từ menu Start.</li>
              <li>Windows báo SmartScreen khi cài: chọn "More info" → "Run anyway" (bản tự build chưa được ký số).</li>
            </>
          )}
        </ul>
      </section>
      {dialog}
    </div>
  );
}

function LinuxInstall() {
  return (
    <>
      <section className="card">
        <h2>Cài DopaDam trên Linux</h2>
        <ol className="steps">
          <li>
            Cài file <code>.deb</code>: <code>sudo apt install ./DopaDam_2.3.0_amd64.deb</code>. Đây là lệnh duy nhất cần
            gõ trong terminal.
          </li>
          <li>Mở DopaDam từ menu ứng dụng. Biểu tượng DopaDam hiện ở khay hệ thống.</li>
          <li>Nếu bạn dùng GNOME với Wayland, làm tiếp phần dưới đây.</li>
        </ol>
      </section>

      <section className="card">
        <h2>Cho DopaDam thấy chương trình đang mở (GNOME)</h2>
        <p className="muted">
          Trên GNOME dùng Wayland, một ứng dụng thường không biết cửa sổ nào đang ở phía trước, không thu nhỏ được cửa sổ
          khác và không tự đặt cảnh báo lên trên. Tiện ích GNOME Shell của DopaDam làm ba việc đó thay cho agent. Nó không bao
          giờ gửi tiêu đề cửa sổ. Tiện ích nằm sẵn trong DopaDam nên không cần tải hay chép gì thêm.
        </p>
        <ol className="steps">
          <li>
            Ở mục Tiện ích GNOME phía trên bấm <strong>Cài tiện ích GNOME</strong>. Không cần sudo.
          </li>
          <li>Đăng xuất rồi đăng nhập lại. Trên Wayland, GNOME Shell chỉ nạp tiện ích mới khi đăng nhập.</li>
          <li>Mở DopaDam. Mục Tiện ích GNOME sẽ báo đã nối với GNOME Shell.</li>
        </ol>
        <p className="muted">
          Phiên X11 không cần tiện ích: agent tự theo dõi cửa sổ qua X11. Nếu cả hai đều không có (ví dụ Wayland với KDE, Sway
          hay Hyprland), DopaDam vẫn chạy khay hệ thống, cài đặt, thống kê, chế độ Học, đồng bộ và cầu nối trình duyệt, nhưng
          không cảnh báo được các chương trình trên máy tính. Khi đó chỉ trang web (qua extension) được canh.
        </p>
        <p className="muted">
          Chương trình viết bằng ngôn ngữ thông dịch (ví dụ game chạy bằng <code>python3</code>) mang tên file chung của trình
          thông dịch, nên gán tag cho nó sẽ gán cho mọi chương trình cùng loại.
        </p>
        <p className="faint">
          Chạy DopaDam từ mã nguồn thay vì file .deb: trong thư mục <code>linux/gnome-shell-extension</code> chạy{" "}
          <code>./install.sh</code>, đăng xuất rồi đăng nhập lại, rồi chạy <code>gnome-extensions enable dopadam@dang</code>.
        </p>
      </section>

      <section className="card">
        <h2>Cài extension cho trình duyệt</h2>
        <ol className="steps">
          <li>
            Tải <code>DopaDam-extension.zip</code> ở trang phát hành của DopaDam trên GitHub, giải nén vào một thư mục cố định.
          </li>
          <li>
            Mở <code>chrome://extensions</code> (hoặc <code>edge://extensions</code>, <code>brave://extensions</code>), bật{" "}
            <strong>Chế độ nhà phát triển</strong>.
          </li>
          <li>
            Bấm <strong>Load unpacked</strong> (Tải tiện ích đã giải nén) và chọn thư mục vừa giải nén.
          </li>
          <li>Trong thẻ DopaDam, bật cho phép chạy ở chế độ ẩn danh để cửa sổ ẩn danh cũng được bảo vệ.</li>
          <li>Khởi động lại trình duyệt. Mục Trình duyệt ở đầu trang sẽ báo "Đã nối" khi extension tìm thấy agent.</li>
        </ol>
        <p className="muted">
          Hỗ trợ Edge, Chrome, Chromium và Brave khi thư mục cấu hình của chúng có trong <code>~/.config</code>. Trình duyệt
          cài bằng snap (ví dụ Brave trên Ubuntu) cũng dùng được: extension tự nối với DopaDam qua cổng nội bộ
          127.0.0.1:47653, không cần đăng ký gì. Dùng nhiều profile thì cài extension ở từng profile.
        </p>
      </section>
    </>
  );
}
