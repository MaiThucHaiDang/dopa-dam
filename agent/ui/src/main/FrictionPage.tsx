// "Mức cản trở": how long Vào stays locked, the daily budget and the game delay. Loosening waits for FR14.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Overview, type Settings } from "../api";
import { ErrorBanner, useSubmit } from "../components/Confirm";
import { PageHead } from "../components/ui";
import { useRefresh } from "./context";

const LEVELS = ["Cấp 0, lần đầu trong giờ", "Cấp 1, lần 2–3", "Cấp 2, từ lần 4", "Cấp 3, đang học"];

export function FrictionPage({ onBack }: { onBack: () => void }) {
  const tick = useRefresh();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [draft, setDraft] = useState<{ locks: string[]; budget: string; game: string; ent: string } | null>(null);
  // What is being typed survives the regular refresh; a save or a cancelled change starts over.
  const editing = useRef(false);
  const edit = (next: NonNullable<typeof draft>) => {
    editing.current = true;
    setDraft(next);
  };
  const reload = useCallback(() => {
    void api.settings().then((s) => {
      setSettings(s);
      if (editing.current) return;
      setDraft({
        locks: s.lockSeconds.map(String),
        budget: String(s.budgetMinutes),
        game: String(s.tagDelays.game ?? 0),
        ent: String(s.tagDelays.entertainment ?? 0),
      });
    });
    void api.overview().then(setOverview);
  }, []);
  const { submit, error, dialog } = useSubmit(
    useCallback(() => {
      editing.current = false;
      reload();
    }, [reload]),
  );

  useEffect(reload, [tick, reload]);

  if (!settings || !draft || !overview) return null;
  const locked = overview.study.active;

  function save() {
    if (!settings || !draft) return;
    const tagDelays: Record<string, number> = { ...settings.tagDelays };
    tagDelays.game = Number(draft.game) || 0;
    tagDelays.entertainment = Number(draft.ent) || 0;
    for (const k of Object.keys(tagDelays)) if (!tagDelays[k]) delete tagDelays[k];
    const next: Settings = {
      ...settings,
      lockSeconds: draft.locks.map((v) => Number(v) || 0),
      budgetMinutes: Number(draft.budget) || 0,
      tagDelays,
    };
    void submit("Giảm thời gian khóa nút Vào, nới ngân sách hoặc tăng độ trễ.", (confirmed) => api.saveSettings(next, confirmed));
  }

  return (
    <div className="page">
      <PageHead title="Mức cản trở" sub="Tường dày bao nhiêu, hồ chứa được bao nhiêu phút." onBack={onBack} />
      {locked && <p className="notice">Đang trong phiên học: mức cản trở và tag bị khóa đến hết phiên.</p>}
      <ErrorBanner error={error} />
      <section className="card">
        <h2>Khóa nút Vào và ngân sách</h2>
        <p className="muted">Số giây khóa nút Vào ở mỗi cấp. Tăng thì áp dụng ngay, giảm thì cần xác nhận.</p>
        <form
          className="grid-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {LEVELS.map((label, i) => (
            <label key={label}>
              {label}
              <input
                type="number"
                min={0}
                max={300}
                disabled={locked}
                value={draft.locks[i]}
                onChange={(e) => edit({ ...draft, locks: draft.locks.map((v, j) => (j === i ? e.target.value : v)) })}
              />
            </label>
          ))}
          <label>
            Ngân sách giải trí mỗi ngày (phút, 0 = tắt). Hết thì không vào được nữa, tới 4 giờ sáng
            <input type="number" min={0} max={1440} disabled={locked} value={draft.budget} onChange={(e) => edit({ ...draft, budget: e.target.value })} />
          </label>
          <label>
            Độ trễ cảnh báo cho Game (giây, tối đa 120)
            <input type="number" min={0} max={120} disabled={locked} value={draft.game} onChange={(e) => edit({ ...draft, game: e.target.value })} />
          </label>
          <label>
            Độ trễ cảnh báo cho Giải trí (giây)
            <input type="number" min={0} max={120} disabled={locked} value={draft.ent} onChange={(e) => edit({ ...draft, ent: e.target.value })} />
          </label>
          <div>
            <button className="btn-primary big" type="submit" disabled={locked}>
              Lưu
            </button>
          </div>
        </form>
      </section>

      {dialog}
    </div>
  );
}
