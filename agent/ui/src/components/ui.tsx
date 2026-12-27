// Small building blocks of the main window.
import type { CSSProperties, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export function PageHead({ title, sub, onBack, children }: { title: string; sub?: ReactNode; onBack?: () => void; children?: ReactNode }) {
  return (
    <header className="page-head">
      {onBack && (
        <button className="back" onClick={onBack} aria-label="Quay lại">
          <Icon name="back" />
        </button>
      )}
      <div className="page-head-text">
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children}
    </header>
  );
}

export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="segments" role="group" aria-label={label} style={{ "--count": options.length, "--at": Math.max(0, options.findIndex(([v]) => v === value)) } as CSSProperties}>
      <span className="segments-thumb" aria-hidden="true" />
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** A water level: `value` 0..1. */
export function Meter({ value, label, danger, power }: { value: number; label: string; danger?: boolean; power?: boolean }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className={`meter${danger ? " danger" : ""}${power ? " power" : ""}`} role="progressbar" aria-label={label} aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ transform: `scaleX(${pct / 100})` }} />
    </div>
  );
}

export function Switch({ title, detail, checked, disabled, onChange }: { title: string; detail: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="switch-row">
      <span>
        <strong>{title}</strong>
        <span className="muted">{detail}</span>
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function MenuRow({ icon, title, detail, warn, onClick }: { icon: IconName; title: string; detail: string; warn?: boolean; onClick: () => void }) {
  return (
    <button className="menu-row" onClick={onClick}>
      <span className="menu-icon">
        <Icon name={icon} />
      </span>
      <span className="menu-text">
        <strong>{title}</strong>
        <span className={warn ? "warn" : "muted"}>{detail}</span>
      </span>
      <Icon name="next" />
    </button>
  );
}

/** A program or site, by the first letter of its name. */
export function Avatar({ name }: { name: string }) {
  let hue = 0;
  for (const c of name) hue = (hue * 31 + c.charCodeAt(0)) % 360;
  return (
    <span className="avatar" style={{ background: `hsl(${180 + (hue % 90)} 45% 24%)` }} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
