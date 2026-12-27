import { useCallback, useEffect, useState } from "react";
import { TAGS, TAG_LABELS, isBlockedTag, type Tag } from "@core";
import { api, type AppRow } from "../api";
import { ErrorBanner, useSubmit } from "../components/Confirm";
import { Avatar } from "../components/ui";
import { useRefresh } from "./context";

export function AppsPage() {
  const tick = useRefresh();
  const [apps, setApps] = useState<AppRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [scanning, setScanning] = useState(false);
  const reload = useCallback(() => void api.listApps().then(setApps), []);
  /** Raised after every answer: the delay boxes then show what is stored, not what was typed. */
  const [revision, setRevision] = useState(0);
  const { submit, error, setError, dialog } = useSubmit(
    useCallback(() => {
      reload();
      setRevision((n) => n + 1);
    }, [reload]),
  );

  useEffect(reload, [tick, reload]);

  const filtered = (apps ?? []).filter(
    (a) => !query.trim() || a.name.toLowerCase().includes(query.trim().toLowerCase()) || a.exe.includes(query.trim().toLowerCase()),
  );
  const untagged = filtered.filter((a) => !a.tag);
  const tagged = filtered.filter((a) => a.tag);

  function setTag(app: AppRow, value: string) {
    const tag = value ? (value as Tag) : null;
    const action = tag
      ? `Đổi ${app.name} sang tag ${TAG_LABELS[tag]}.`
      : `Bỏ tag của ${app.name}: chương trình này sẽ không bị cảnh báo nữa.`;
    void submit(action, (confirmed) => api.setAppTag(app.exe, tag, confirmed));
  }

  function setDelay(app: AppRow, value: string) {
    const delay = value.trim() === "" ? null : Number(value);
    if (delay !== null && (!Number.isInteger(delay) || delay < 0 || delay > 120)) {
      setError("Độ trễ là số giây từ 0 đến 120.");
      setRevision((n) => n + 1);
      return;
    }
    if (delay === app.delaySeconds) return;
    void submit(`Tăng độ trễ cảnh báo của ${app.name}.`, (confirmed) => api.setAppDelay(app.exe, delay, confirmed));
  }

  const row = (app: AppRow) => (
    <li key={app.exe} className={`item-row row-in${app.tag && isBlockedTag(app.tag) ? " guarded" : ""}`}>
      <Avatar name={app.name} />
      <span className="item-name">
        {app.name}
        <span className="faint">{app.exe}</span>
      </span>
      {app.tag && isBlockedTag(app.tag) && (
        <label className="delay faint" title="Độ trễ riêng (giây). Để trống = theo tag.">
          trễ
          <input
            key={revision}
            className="delay-input"
            type="number"
            min={0}
            max={120}
            defaultValue={app.delaySeconds ?? ""}
            placeholder={String(app.effectiveDelay)}
            aria-label={`Độ trễ của ${app.name} (giây)`}
            onBlur={(e) => setDelay(app, e.target.value)}
          />
          giây
        </label>
      )}
      <select value={app.tag ?? ""} aria-label={`Tag của ${app.name}`} onChange={(e) => setTag(app, e.target.value)}>
        <option value="">Chưa gán</option>
        {TAGS.map((t) => (
          <option key={t} value={t}>
            {TAG_LABELS[t]}
          </option>
        ))}
      </select>
    </li>
  );

  return (
    <>
      <ErrorBanner error={error} />
      <div className="row toolbar">
        <input type="text" placeholder="Tìm chương trình" aria-label="Tìm chương trình" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button
          className="btn-secondary"
          disabled={scanning}
          onClick={() => {
            setScanning(true);
            void api.rescanApps().finally(() => {
              setScanning(false);
              reload();
            });
          }}
        >
          {scanning ? "Đang quét…" : "Quét lại"}
        </button>
      </div>
      <p className="faint">
        Gắn tag Giải trí hoặc Game thì tường đá rơi khi chương trình lên phía trước. Game có độ trễ để kịp tải xong rồi mới hỏi.
      </p>
      {apps === null ? (
        <p className="muted">Đang tải…</p>
      ) : filtered.length === 0 ? (
        <p className="card muted">Không tìm thấy chương trình nào.</p>
      ) : (
        <>
          {tagged.length > 0 && (
            <section className="card">
              <h2>Đã gán tag ({tagged.length})</h2>
              <ul className="items">{tagged.map(row)}</ul>
            </section>
          )}
          {untagged.length > 0 && (
            <section className="card">
              <h2>Chưa gán tag ({untagged.length})</h2>
              <ul className="items">{untagged.map(row)}</ul>
            </section>
          )}
        </>
      )}
      {dialog}
    </>
  );
}
