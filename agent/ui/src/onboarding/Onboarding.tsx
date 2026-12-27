// The first start, four steps like the phone: what this is, which programs to guard, the budget, the
// connections. Everything can be skipped and changed later.
import { useEffect, useMemo, useRef, useState } from "react";
import { isBlockedTag, type Tag } from "@core";
import { api, isCmdError, type AppRow } from "../api";
import { DamScene } from "../components/Dam";
import { Avatar } from "../components/ui";
import { likelihood } from "../display";
import { Layers } from "../lib/anim";
import { useData } from "../main/context";
import { ShellExtensionPanel } from "../main/ShellExtensionPanel";
import { usePlatform } from "../main/usePlatform";

const STEPS = 4;
const START_BUDGET = 90;

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const [apps, setApps] = useState<AppRow[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [budget, setBudget] = useState(START_BUDGET);
  /** Programs tagged by this introduction: going back and unticking one takes its tag away again. */
  const given = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.listApps().then(
      (list) => {
        setApps(list);
        setPicked(new Set(list.filter((a) => !a.tag && likelihood(a) === 2).map((a) => a.exe)));
      },
      () => setApps([]),
    );
  }, []);

  async function finish() {
    try {
      await api.setOnboarded();
    } catch {
      // An agent without the command has nothing to remember.
    }
    onDone();
  }

  /** What a step chose is saved when it is left with "Tiếp tục"; "Bỏ qua" saves nothing more. */
  async function next() {
    setBusy(true);
    setError(null);
    try {
      if (step === 1) {
        for (const app of apps ?? []) {
          if (app.tag) continue;
          if (picked.has(app.exe)) {
            await api.setAppTag(app.exe, tagFor(app), false);
            given.current.add(app.exe);
          } else if (given.current.delete(app.exe)) {
            await api.setAppTag(app.exe, null, true);
          }
        }
      }
      if (step === 2) await api.setFirstBudget(budget);
      if (step === STEPS - 1) await finish();
      else setStep(step + 1);
    } catch (e) {
      setError(isCmdError(e) ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="onboarding">
      <Layers id={`step-${step}`} group="steps" depth={step} className="pages">
        <div className="onboarding-body">
          {step === 0 && (
            <>
              <div className="onboarding-scene">
                <DamScene level={0.55} energy={5} active mood="stern" />
              </div>
              <h1>Xây đập chắn dòng dopamine</h1>
              <p className="muted">
                Mỗi lần bạn mở một chương trình giải trí, một bức tường đá rơi xuống và Hải Ly hỏi: để làm gì? Quay đầu thì được điện. Vẫn vào
                thì đập mở đúng số phút bạn chọn.
              </p>
            </>
          )}
          {step === 1 && <Picker apps={apps} picked={picked} onPick={setPicked} />}
          {step === 2 && (
            <>
              <h1>Mỗi ngày bao nhiêu nước?</h1>
              <p className="muted">Tổng số phút giải trí bạn cho phép mình. Quá vạch thì đập khó tính hẳn lên, chứ không khóa cứng.</p>
              <div className="onboarding-scene short">
                <DamScene level={budget / 180} energy={3} active={false} mood={budget > 150 ? "panic" : "stern"} />
              </div>
              <p className="budget-number">{budget} phút</p>
              <input type="range" min={15} max={180} step={15} value={budget} aria-label="Ngân sách mỗi ngày (phút)" onChange={(e) => setBudget(Number(e.target.value))} />
              <p className="muted">
                {budget <= 45 ? "Quyết tâm đấy. Hải Ly nể." : budget <= 105 ? "Vừa đủ thở. Đa số bắt đầu ở đây." : "Hơi nhiều, nhưng có vạch vẫn hơn không."}
              </p>
            </>
          )}
          {step === 3 && <Connections />}
          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}
        </div>
      </Layers>
      <footer className="onboarding-foot">
        <button className="btn-link" onClick={() => void finish()}>
          Bỏ qua
        </button>
        <ol className="step-dots" aria-label={`Bước ${step + 1} trong ${STEPS}`}>
          {Array.from({ length: STEPS }, (_, i) => (
            <li key={i} className={i === step ? "now" : i < step ? "done" : undefined} />
          ))}
        </ol>
        <div className="row">
          {step > 0 && (
            <button className="btn-secondary" onClick={() => setStep(step - 1)}>
              Quay lại
            </button>
          )}
          <button className="btn-primary" disabled={busy} onClick={() => void next()}>
            {step === STEPS - 1 ? "Vào nhà máy" : "Tiếp tục"}
          </button>
        </div>
      </footer>
    </main>
  );
}

function tagFor(app: AppRow): Tag {
  return /steam|epic|riot|league|valorant|minecraft|roblox|lutris|heroic|battle|genshin|gog|bluestacks|ldplayer/i.test(`${app.name} ${app.exe}`) ? "game" : "entertainment";
}

function Picker({ apps, picked, onPick }: { apps: AppRow[] | null; picked: Set<string>; onPick: (v: Set<string>) => void }) {
  const [query, setQuery] = useState("");
  const sorted = useMemo(() => [...(apps ?? [])].sort((a, b) => likelihood(b) - likelihood(a) || a.name.localeCompare(b.name, "vi")), [apps]);
  const q = query.trim().toLowerCase();
  const shown = q ? sorted.filter((a) => a.name.toLowerCase().includes(q) || a.exe.toLowerCase().includes(q)) : sorted;
  return (
    <>
      <h1>Canh những chương trình nào?</h1>
      <p className="muted">Đã chọn sẵn những thứ hay hút nước nhất. Sửa lúc nào cũng được ở mục Canh giữ.</p>
      <input type="text" placeholder="Tìm chương trình" aria-label="Tìm chương trình" value={query} onChange={(e) => setQuery(e.target.value)} />
      {apps === null ? (
        <p className="muted">Đang tìm chương trình trên máy…</p>
      ) : (
        <ul className="items card picker">
          {shown.map((app) => (
            <li key={app.exe}>
              <label className="item-row">
                <Avatar name={app.name} />
                <span className="item-name">{app.name}</span>
                {app.tag ? (
                  <span className="faint">{isBlockedTag(app.tag) ? "Đang canh" : "Đã gán tag"}</span>
                ) : (
                  <input
                    type="checkbox"
                    checked={picked.has(app.exe)}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(app.exe);
                      else next.delete(app.exe);
                      onPick(next);
                    }}
                  />
                )}
              </label>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Connections() {
  const [reloads, setReloads] = useState(0);
  const platform = usePlatform(reloads);
  const [o] = useData(api.overview, reloads);
  const linked = o?.extensions.some((e) => e.compatible);
  return (
    <>
      <h1>Mời người gác vào vị trí</h1>
      <p className="muted">Hai mối nối để đập thấy được thứ cần chặn. Làm sau cũng được, ở Tôi → Kết nối và hướng dẫn.</p>
      {platform.os === "linux" && platform.gnome && platform.sessionType === "wayland" && (
        <section className="card">
          <h2>Tiện ích GNOME</h2>
          {platform.shellExtensionConnected && (
            <p>
              <span className="dot on" />
              Đã nối với GNOME Shell.
            </p>
          )}
          <ShellExtensionPanel platform={platform} onChanged={() => setReloads((n) => n + 1)} />
        </section>
      )}
      <section className="card">
        <h2>Trình duyệt</h2>
        <p>
          <span className={`dot${linked ? " on" : ""}`} />
          {linked ? "Đã nối với extension DopaDam." : "Cài extension DopaDam trong trình duyệt để trang web cũng được canh. Cách cài có ở mục Kết nối và hướng dẫn."}
        </p>
        <div>
          <button className="btn-secondary small-btn" onClick={() => setReloads((n) => n + 1)}>
            Kiểm tra lại
          </button>
        </div>
      </section>
    </>
  );
}
