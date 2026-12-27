// "Tôi": a menu of everything that is set up once, each with its own sub-page.
import { useState } from "react";
import { api, type Look } from "../api";
import { ErrorBanner, useSubmit } from "../components/Confirm";
import { Beaver } from "../components/Dam";
import { Icon } from "../components/Icon";
import { MenuRow, Meter, PageHead, Switch } from "../components/ui";
import { badgeProgress, earned, rankBar, sortBadges } from "../display";
import { setEffects } from "../lib/motion";
import type { MeView } from "../routes";
import { AccountSection } from "./AccountSection";
import { ConnectPage } from "./ConnectPage";
import { useData, useNavigate } from "./context";
import { FrictionPage } from "./FrictionPage";
import { QuitPage } from "./QuitPage";

export function MePage({ view }: { view: MeView }) {
  const navigate = useNavigate();
  const back = () => navigate({ tab: "me", view: "menu" });
  switch (view) {
    case "menu":
      return <Menu />;
    case "badges":
      return <Badges onBack={back} />;
    case "account":
      return (
        <div className="page">
          <PageHead title="Tài khoản và đồng bộ" onBack={back} />
          <AccountSection />
        </div>
      );
    case "friction":
      return <FrictionPage onBack={back} />;
    case "effects":
      return <Effects onBack={back} />;
    case "connect":
      return <ConnectPage onBack={back} />;
    case "data":
      return <Data onBack={back} />;
    case "quit":
      return (
        <div className="page">
          <QuitPage />
        </div>
      );
    case "about":
      return <About onBack={back} />;
  }
}

function Menu() {
  const navigate = useNavigate();
  const [o] = useData(api.overview);
  const [dam] = useData(api.dam);
  const [account] = useData(api.account);
  const open = (view: MeView) => () => navigate({ tab: "me", view });
  const linked = o?.extensions.some((e) => e.compatible);
  const badges = dam?.badges ?? [];
  return (
    <div className="page">
      <PageHead title="Tôi" />
      <section className="card profile">
        <Beaver mood={o && !o.protectionEnabled ? "sleepy" : "happy"} size={96} />
        <div>
          <h2>{dam ? dam.rank.title : "Người gác đập"}</h2>
          <p className="muted">{dam ? `${dam.totalEnergy} kWh · giữ đập ${dam.streak} ngày` : "Hải Ly đang đứng gác."}</p>
        </div>
      </section>
      <div className="menu">
        <MenuRow icon="medal" title="Huy hiệu" detail={badges.length ? `${badges.filter(earned).length} / ${badges.length} đã đạt` : "Thành tích giữ đập"} onClick={open("badges")} />
        <MenuRow
          icon="cloud"
          title="Tài khoản và đồng bộ"
          detail={account?.signedIn ? (account.email ?? "Đã đăng nhập bằng Google") : account?.configured ? "Chưa đăng nhập" : "Dùng chung dữ liệu với điện thoại"}
          onClick={open("account")}
        />
        <MenuRow
          icon="sliders"
          title="Mức cản trở"
          detail={o && o.budget.budgetMinutes > 0 ? `Ngân sách ${o.budget.budgetMinutes} phút mỗi ngày` : "Chưa đặt ngân sách"}
          onClick={open("friction")}
        />
        <MenuRow icon="timer" title="Đếm giờ và hiệu ứng" detail="Đồng hồ nổi, mốc báo, chuyển động" onClick={open("effects")} />
        <MenuRow icon="link" title="Kết nối và hướng dẫn" detail={o && !linked ? "Chưa nối trình duyệt" : "Trình duyệt, GNOME, tự chạy"} warn={!!o && !linked} onClick={open("connect")} />
        <MenuRow icon="shield" title="Bảo vệ và dữ liệu" detail={o && !o.protectionEnabled ? "Bảo vệ đang tắt" : "Bảo vệ đang bật"} warn={!!o && !o.protectionEnabled} onClick={open("data")} />
        <MenuRow icon="info" title="Giới thiệu" detail={o ? `DopaDam ${o.version}` : "DopaDam"} onClick={open("about")} />
      </div>
    </div>
  );
}

function Badges({ onBack }: { onBack: () => void }) {
  const [dam] = useData(api.dam);
  const rank = dam ? rankBar(dam.rank, dam.totalEnergy) : null;
  return (
    <div className="page">
      <PageHead title="Huy hiệu" onBack={onBack} />
      {dam === null && <p className="card muted">Bản ứng dụng này chưa đếm được huy hiệu.</p>}
      {rank && dam && (
        <section className="card">
          <div className="split">
            <h2>{rank.title}</h2>
            <strong className="kwh">{dam.totalEnergy} kWh</strong>
          </div>
          <Meter value={rank.progress} label="Tiến tới cấp đập tiếp theo" power />
          <p className="muted">{rank.note}</p>
          <p className="faint">Thoát được 1 kWh (tối đa 12 lần mỗi ngày), làm việc khác 2 kWh, học 25 phút 3 kWh.</p>
        </section>
      )}
      <ul className="badges">
        {sortBadges(dam?.badges ?? []).map((b) => (
          <li key={b.id} className={`row-in${earned(b) ? " earned" : ""}`}>
            <span className="badge-medal">
              <Icon name="medal" />
            </span>
            <strong>{b.title}</strong>
            <span className="muted">{b.detail}</span>
            {earned(b) ? (
              <span className="badge-done">Đã đạt</span>
            ) : (
              <>
                <Meter value={badgeProgress(b)} label={b.title} power />
                <span className="faint">
                  {b.have} / {b.need}
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Effects({ onBack }: { onBack: () => void }) {
  const [loaded] = useData(api.look);
  const [changed, setChanged] = useState<Look | null>(null);
  const [error, setError] = useState<string | null>(null);
  const look = changed ?? loaded;

  function set(patch: Partial<Look>) {
    if (!look) return;
    const next = { ...look, ...patch };
    setChanged(next);
    setError(null);
    void api.setLook(next).then(
      () => setEffects(next.effects),
      (e) => {
        setChanged(look);
        setError(String(e?.message ?? e));
      },
    );
  }

  return (
    <div className="page">
      <PageHead title="Đếm giờ và hiệu ứng" onBack={onBack} />
      <ErrorBanner error={error} />
      {loaded === null && <p className="card muted">Bản ứng dụng này chưa có các tùy chọn đó.</p>}
      {look && (
        <>
          <section className="card">
            <h2>Khi đập đang mở</h2>
            <Switch title="Đồng hồ đếm ngược nổi" detail="Một cửa sổ nhỏ ở góc màn hình, rê chuột vào để đóng đập sớm." checked={look.timer} onChange={(v) => set({ timer: v })} />
            <Switch title="Báo mốc 10, 5 và 1 phút" detail="Con đập nhỏ thả xuống nhắc bạn rồi tự rút." checked={look.milestones} onChange={(v) => set({ milestones: v })} />
          </section>
          <section className="card">
            <h2>Cảm giác</h2>
            <Switch title="Chuyển động" detail="Nước chảy, tường rơi, vỡ đập. Tắt để đỡ tốn máy." checked={look.effects} onChange={(v) => set({ effects: v })} />
          </section>
        </>
      )}
    </div>
  );
}

function Data({ onBack }: { onBack: () => void }) {
  const navigate = useNavigate();
  const [o, reload] = useData(api.overview);
  const { submit, error, dialog } = useSubmit(reload);
  return (
    <div className="page">
      <PageHead title="Bảo vệ và dữ liệu" onBack={onBack} />
      <ErrorBanner error={error} />
      {o && (
        <section className="card">
          <Switch
            title="Bảo vệ"
            detail={o.protectionEnabled ? "Tường rơi khi bạn mở chương trình giải trí." : "Đang tắt: mọi chương trình mở thẳng."}
            checked={o.protectionEnabled}
            onChange={(on) => void submit("Tắt bảo vệ trên máy tính: chương trình và trang web sẽ mở thẳng.", (confirmed) => api.setProtection(on, confirmed))}
          />
        </section>
      )}
      <section className="card">
        <h2>Nhật ký</h2>
        <p className="muted">Lưu tên chương trình hoặc trang bị chặn, thời điểm và lựa chọn của bạn. Không lưu tiêu đề cửa sổ hay nội dung màn hình.</p>
        <div>
          <button className="btn-secondary" onClick={() => void submit("Xóa toàn bộ nhật ký chặn và thời gian dùng.", (c) => api.clearLog(c))}>
            Xóa nhật ký
          </button>
        </div>
      </section>
      {/* Same page as the tray menu's "Thoát DopaDam…": a desktop without a tray icon has no other way. */}
      <section className="card">
        <h2>Thoát</h2>
        <p className="muted">Đập mở toang cho đến khi bạn mở DopaDam lại.</p>
        <div>
          <button className="btn-quiet" onClick={() => navigate({ tab: "me", view: "quit" })}>
            Thoát DopaDam…
          </button>
        </div>
      </section>
      {dialog}
    </div>
  );
}

function About({ onBack }: { onBack: () => void }) {
  const [o] = useData(api.overview);
  return (
    <div className="page">
      <PageHead title="Giới thiệu" onBack={onBack} />
      <div className="about-head">
        <Beaver mood="stern" size={150} />
        <strong>DopaDam</strong>
        {o && <span className="muted">Phiên bản {o.version}</span>}
      </div>
      <section className="card">
        <h2>Dopamine và Dam</h2>
        <p>Con đập không cấm sông chảy. Nó giữ nước lại, rồi xả đúng lúc, và lấy điện từ đó.</p>
        <p>DopaDam cũng vậy: không cấm bạn vào, chỉ dựng một bức tường đủ lâu để bạn kịp nghĩ.</p>
      </section>
      <section className="card">
        <h2>Người gác đập</h2>
        <p>Hải Ly, kỹ sư thủy lợi. Nghiêm khắc vì thương bạn, và vì đập này do nó xây.</p>
      </section>
      <p className="faint">Phông chữ Be Vietnam Pro, giấy phép SIL OFL 1.1.</p>
    </div>
  );
}
