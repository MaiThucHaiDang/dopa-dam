// "Đập": the picture says how the day is going; below it only what matters right now.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { dayEnergy, waterLevel } from "../../../../extension/src/ui/dam/energy";
import type { Mood } from "../../../../extension/src/ui/dam/beaver";
import { api, describeFocusSource, shellExtensionState } from "../api";
import { DamScene } from "../components/Dam";
import { Icon, type IconName } from "../components/Icon";
import { Avatar, Meter } from "../components/ui";
import { rankBar } from "../display";
import { Count, FlipList } from "../lib/anim";
import { useMotion } from "../lib/motion";
import { countdownText, lakeLine } from "../lines";
import { useData, useNavigate, useNow } from "./context";
import { ShellExtensionPanel } from "./ShellExtensionPanel";
import { usePlatform } from "./usePlatform";

export function DamPage() {
  const navigate = useNavigate();
  const [o, reload] = useData(api.overview);
  const [dam] = useData(api.dam);
  const [visits, reloadVisits] = useData(api.visits);
  const [reloads, setReloads] = useState(0);
  const platform = usePlatform(reloads);
  const studying = !!o?.study.active && o.study.endsAt !== null;
  const open = visits ?? [];
  const now = useNow(open.length > 0 || studying);
  const picture = useRef<HTMLDivElement>(null);
  const ready = !!o;
  const motion = useMotion();

  // The picture moves at half speed while the page scrolls.
  useEffect(() => {
    const el = picture.current;
    const scroller = el?.closest(".layer");
    if (!el || !scroller || !motion) return;
    const onScroll = () => (el.style.transform = `translateY(${Math.min(scroller.scrollTop, 400) / 2}px)`);
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      el.style.transform = "";
    };
  }, [motion, ready]);

  if (!o) return null;
  const used = Math.round(o.budget.usedMinutes);
  const budget = o.budget.budgetMinutes;
  const raw = budget > 0 ? o.budget.usedMinutes / budget : 0;
  // Without get_dam only today's exits are known.
  const kwh = dam?.energyToday ?? dayEnergy({ exits: o.exitsToday, alternatives: 0, studyMinutes: 0 });
  const mood: Mood = !o.protectionEnabled ? "sleepy" : budget > 0 && raw >= 1 ? "panic" : studying || (kwh > 0 && raw < 0.5) ? "happy" : "stern";
  const rank = dam ? rankBar(dam.rank, dam.totalEnergy) : null;

  const linked = o.extensions.some((e) => e.compatible);
  const mismatched = o.extensions.find((e) => !e.compatible);
  const shell = shellExtensionState(platform);
  const focus = platform.os === "linux" ? describeFocusSource(platform) : null;
  const needsShell = shell === "missing" || shell === "needs-login";
  const problems = needsShell || (focus !== null && !focus.ok) || !linked || !!mismatched || !o.protectionEnabled || !o.autostart;

  return (
    <div className="page">
      <h1 className="sr-only">Đập</h1>
      <section className="hero">
        <div ref={picture} className="hero-scene">
          <DamScene level={waterLevel(o.budget.usedMinutes, budget)} energy={kwh} active={studying} mood={mood} />
        </div>
        <div className="hero-status">
          <span className="guard-chip">
            <span className={`dot${o.protectionEnabled ? " on" : ""}`} />
            {o.protectionEnabled ? "Đập đang canh" : "Bảo vệ đang tắt"}
          </span>
          <p className={`hero-minutes${budget > 0 && raw >= 1 ? " over" : ""}`}>
            <strong>
              <Count value={used} />
            </strong>
            {budget > 0 ? ` / ${budget} phút` : " phút"}
          </p>
          <p className="hero-line">{lakeLine(raw, studying, budget > 0)}</p>
        </div>
      </section>

      <div className="figures">
        <Figure icon="bolt" tone="power" value={<Count value={kwh} />} label="kWh hôm nay" />
        <Figure icon="dam" tone="accent" value={dam ? <Count value={dam.streak} /> : "–"} label="ngày giữ đập" />
        <Figure icon="turn" tone="stone" value={`${o.exitsToday}/${o.warningsToday}`} label="lần quay đầu" />
        {studying ? (
          <button className="focus-card running" onClick={() => navigate({ tab: "focus", view: "dial" })}>
            <strong>{countdownText(o.study.endsAt! - now)}</strong>
            <span>Đang tập trung{o.study.label ? `: ${o.study.label}` : ""}</span>
          </button>
        ) : (
          <button
            className="focus-card"
            onClick={() =>
              void api.startStudy(25, null).then(() => {
                reload();
                navigate({ tab: "focus", view: "dial" });
              })
            }
          >
            <strong>Tập trung 25 phút</strong>
            <span>Chạy tuabin, khóa đập chặt hơn</span>
          </button>
        )}
      </div>

      {problems && (
        <section className="card setup" aria-label="Cần làm">
          <h2>Đập còn chỗ hở</h2>
          {!o.protectionEnabled && <Problem text="Bảo vệ đang tắt: mọi chương trình mở thẳng." action="Bật lại" onClick={() => void api.setProtection(true, false).then(reload)} />}
          {focus && !focus.ok && !needsShell && <Problem text={focus.text} action="Cách bật" onClick={() => navigate({ tab: "me", view: "connect" })} />}
          {needsShell && <ShellExtensionPanel platform={platform} onChanged={() => setReloads((n) => n + 1)} />}
          {!linked && <Problem text="Chưa có trình duyệt nào nối với DopaDam nên trang web chưa được canh." action="Nối trình duyệt" onClick={() => navigate({ tab: "me", view: "connect" })} />}
          {mismatched && <Problem text={`Extension ${mismatched.extVersion ?? "?"} khác phiên bản với ứng dụng ${o.version}.`} action="Xem" onClick={() => navigate({ tab: "me", view: "connect" })} />}
          {!o.autostart && <Problem text="DopaDam đang không tự chạy khi đăng nhập máy tính." action="Xem" onClick={() => navigate({ tab: "me", view: "connect" })} />}
        </section>
      )}

      {open.length > 0 && (
        <section className="card gates" aria-label="Cửa xả đang mở">
          <h2>Cửa xả đang mở</h2>
          <FlipList className="items" items={open} keyOf={(v) => v.object}>
            {(v) => (
              <div className="item-row">
                <Avatar name={v.name} />
                <span className="item-name">{v.name}</span>
                <strong className="gate-time">{countdownText(v.expiresAt - now)}</strong>
                <button className="btn-secondary small-btn" onClick={() => void api.closeVisit(v.object).finally(reloadVisits)}>
                  Đóng
                </button>
              </div>
            )}
          </FlipList>
        </section>
      )}

      {rank && dam && (
        <section className="card rank">
          <div className="split">
            <div>
              <h2>{rank.title}</h2>
              <p className="muted">{rank.note}</p>
            </div>
            <button className="btn-secondary small-btn" onClick={() => navigate({ tab: "me", view: "badges" })}>
              Huy hiệu
            </button>
          </div>
          <Meter value={rank.progress} label="Tiến tới cấp đập tiếp theo" power />
        </section>
      )}
    </div>
  );
}

function Figure({ icon, tone, value, label }: { icon: IconName; tone: "power" | "accent" | "stone"; value: ReactNode; label: string }) {
  return (
    <div className={`figure ${tone}`}>
      <Icon name={icon} />
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function Problem({ text, action, onClick }: { text: string; action: string; onClick: () => void }) {
  return (
    <div className="split problem">
      <p>{text}</p>
      <button className="btn-secondary small-btn" onClick={onClick}>
        {action}
      </button>
    </div>
  );
}
