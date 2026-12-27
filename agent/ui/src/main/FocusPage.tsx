// "Tập trung": the turbine dial. Start a session by hand here; weekly hours are on their own sub-page.
// Ending early waits for the FR14 confirmation.
import { useCallback, useEffect, useState } from "react";
import { MANUAL_STUDY_MINUTES, STUDY_LABEL_MAX, formatStudyDays, shortDate, type StudyRule } from "@core";
import { KWH_STUDY, STUDY_BLOCK_MINUTES } from "../../../../extension/src/ui/dam/energy";
import { api, type StudyView } from "../api";
import { ErrorBanner, useSubmit } from "../components/Confirm";
import { Dial } from "../components/Dam";
import { MenuRow, PageHead } from "../components/ui";
import { FlipList } from "../lib/anim";
import { countdownText } from "../lines";
import { useData, useNavigate, useNow, useRefresh } from "./context";

const DIAL_MINUTES = 120;

const WEEKDAYS: [number, string][] = [
  [1, "T2"],
  [2, "T3"],
  [3, "T4"],
  [4, "T5"],
  [5, "T6"],
  [6, "T7"],
  [7, "CN"],
];

function clock(at: number): string {
  return new Date(at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

const SOURCE_TEXT: Record<string, string> = {
  manual: "bật tay",
  rule: "theo khung giờ",
  taskflow: "theo TaskFlow",
};

export function FocusPage({ view: page }: { view: "dial" | "schedule" }) {
  const tick = useRefresh();
  const navigate = useNavigate();
  const [view, setView] = useState<StudyView | null>(null);
  const [minutes, setMinutes] = useState(25);
  const [label, setLabel] = useState("");
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [start, setStart] = useState("19:30");
  const [end, setEnd] = useState("22:00");
  const [ruleLabel, setRuleLabel] = useState("");
  const [skip, setSkip] = useState<Record<string, string>>({});
  const [dam] = useData(api.dam);
  const reload = useCallback(() => void api.study().then(setView), []);
  const { submit, error, setError, dialog } = useSubmit(reload);

  useEffect(reload, [tick, reload]);
  const status = view?.status;
  const running = !!status?.active && status.endsAt !== null;
  const now = useNow(running);

  if (!view || !status) return null;
  const { today } = view;

  function skipDay(rule: StudyRule) {
    const date = skip[rule.id];
    if (!date) {
      setError("Chọn ngày muốn bỏ qua.");
      return;
    }
    const next = { ...rule, exceptions: [...rule.exceptions, date] };
    void submit(`Bỏ qua khung giờ học ngày ${shortDate(date)}.`, (confirmed) => api.setStudyRule(next, confirmed));
  }

  if (page === "schedule") {
    return (
      <div className="page">
        <PageHead title="Lịch học cố định" sub="Đến giờ là tuabin tự chạy." onBack={() => navigate({ tab: "focus", view: "dial" })} />
        <ErrorBanner error={error} />
      <section className="card">
        <p className="muted">
          Tự vào giờ học theo lịch tuần. Thêm khung hoặc kéo dài thì không cần xác nhận; xóa, rút ngắn hoặc bỏ qua hôm nay
          thì phải xác nhận, và bị khóa khi đang học.
        </p>
        {view.rules.length === 0 && <p className="faint">Chưa có khung giờ nào.</p>}
        <FlipList className="items" items={view.rules} keyOf={(r) => r.id}>
          {(r) => {
            const upcoming = r.exceptions.filter((d) => d >= today);
            return (
              <div className="rule">
                <div className="item-name">
                  <strong>
                    {formatStudyDays(r.days)} · {r.start}–{r.end}
                  </strong>
                  <span className="faint">
                    {[r.label, upcoming.length ? `Bỏ qua: ${upcoming.map(shortDate).join(", ")}` : null].filter(Boolean).join(" · ")}
                  </span>
                </div>
                <div className="row">
                  <input type="date" min={today} value={skip[r.id] ?? ""} aria-label="Ngày bỏ qua" onChange={(e) => setSkip({ ...skip, [r.id]: e.target.value })} />
                  <button className="btn-quiet small-btn" onClick={() => skipDay(r)}>
                    Bỏ qua ngày này
                  </button>
                  <button
                    className="btn-quiet small-btn"
                    onClick={() =>
                      void submit(`Xóa khung giờ học ${formatStudyDays(r.days)} ${r.start}–${r.end}.`, (confirmed) => api.deleteStudyRule(r.id, confirmed))
                    }
                  >
                    Xóa
                  </button>
                </div>
              </div>
            );
          }}
        </FlipList>

      </section>

      <section className="card">
        <h2>Thêm khung giờ</h2>
        <fieldset className="weekdays">
          <legend className="muted">Ngày trong tuần</legend>
          {WEEKDAYS.map(([d, name]) => (
            <label key={d}>
              <input
                type="checkbox"
                checked={days.includes(d)}
                onChange={(e) => setDays(e.target.checked ? [...days, d] : days.filter((x) => x !== d))}
              />
              {name}
            </label>
          ))}
        </fieldset>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!days.length || start === end) {
              setError("Chọn ít nhất một ngày, và giờ kết thúc khác giờ bắt đầu.");
              return;
            }
            const rule: StudyRule = { id: "", days, start, end, label: ruleLabel.trim() || null, exceptions: [] };
            void submit("Thêm khung giờ học.", (confirmed) => api.setStudyRule(rule, confirmed));
            setRuleLabel("");
          }}
        >
          <label>
            Từ <input type="time" value={start} required onChange={(e) => setStart(e.target.value)} />
          </label>
          <label>
            đến <input type="time" value={end} required onChange={(e) => setEnd(e.target.value)} />
          </label>
          <input
            type="text"
            placeholder="Nhãn (không bắt buộc)"
            maxLength={STUDY_LABEL_MAX}
            value={ruleLabel}
            aria-label="Nhãn khung giờ"
            onChange={(e) => setRuleLabel(e.target.value)}
          />
          <button className="btn-primary" type="submit">
            Thêm
          </button>
        </form>
        <p className="faint">Giờ kết thúc sớm hơn giờ bắt đầu nghĩa là khung kéo qua nửa đêm.</p>
      </section>
        {dialog}
      </div>
    );
  }

  const left = running ? Math.max(0, status.endsAt! - now) : 0;
  const total = running ? status.endsAt! - (dam?.studyStartedAt ?? status.endsAt! - 25 * 60_000) : 1;

  return (
    <div className="page">
      <PageHead title="Tập trung" sub="Trong giờ học tường khóa 30 giây, chỉ mở 5 hoặc 10 phút, và cài đặt làm yếu đập bị khóa." />
      <ErrorBanner error={error} />
      <div className="focus">
        <section className="card dial">
          <Dial progress={running ? Math.max(0, Math.min(1, 1 - left / Math.max(1, total))) : minutes / DIAL_MINUTES} spinning={running} size={240} />
          <p className="dial-time" role="timer">
            {running ? countdownText(left) : `${minutes} phút`}
          </p>
          <p className="muted">
            {running
              ? `Đang học: ${status.label ?? "không nhãn"} (${SOURCE_TEXT[status.source ?? ""] ?? "đang bật"}), đến ${clock(status.endsAt!)}`
              : `Học xong được ${Math.floor(minutes / STUDY_BLOCK_MINUTES) * KWH_STUDY} kWh`}
          </p>
        </section>

        <div className="focus-side">
          {running ? (
            <section className="card">
              <h2>Thêm giờ</h2>
              <div className="chips">
                {MANUAL_STUDY_MINUTES.map((m) => (
                  <button key={m} className="chip-btn" onClick={() => void submit(`Bật phiên học ${m} phút.`, () => api.startStudy(m, status.label))}>
                    {m} phút
                  </button>
                ))}
              </div>
              <button
                className="btn-quiet"
                onClick={() =>
                  void submit("Kết thúc giờ học ngay bây giờ: cảnh báo trở về mức bình thường và cài đặt được mở khóa.", (confirmed) =>
                    api.stopStudy(confirmed),
                  )
                }
              >
                Kết thúc sớm
              </button>
            </section>
          ) : (
            <form
              className="card"
              onSubmit={(e) => {
                e.preventDefault();
                void submit(`Bật phiên học ${minutes} phút.`, () => api.startStudy(minutes, label.trim() || null));
                setLabel("");
              }}
            >
              <h2>Phiên mới</h2>
              <div className="chips" role="group" aria-label="Thời lượng">
                {MANUAL_STUDY_MINUTES.map((m) => (
                  <button key={m} type="button" className="chip-btn" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>
                    {m} phút
                  </button>
                ))}
              </div>
              <input type="range" min={10} max={DIAL_MINUTES} step={5} value={minutes} aria-label="Số phút" onChange={(e) => setMinutes(Number(e.target.value))} />
              <input
                type="text"
                placeholder="Học gì? (không bắt buộc)"
                maxLength={STUDY_LABEL_MAX}
                value={label}
                aria-label="Nhãn phiên học"
                onChange={(e) => setLabel(e.target.value)}
              />
              <button className="btn-primary big" type="submit">
                Chạy tuabin
              </button>
              <p className="faint">Đã đăng nhập thì điện thoại cũng vào giờ học, và ngược lại.</p>
            </form>
          )}
          <MenuRow
            icon="calendar"
            title="Lịch học cố định"
            detail={view.rules.length ? `${view.rules.length} khung giờ mỗi tuần` : "Chưa có khung giờ nào"}
            onClick={() => navigate({ tab: "focus", view: "schedule" })}
          />
        </div>
      </div>
      {dialog}
    </div>
  );
}
