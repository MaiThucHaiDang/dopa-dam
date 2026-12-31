// FR08: bar charts per day or week, counting every synced device.
import { useEffect, useMemo, useState } from "react";
import { api, type DamView, type DayStat, type OpenedMost } from "../api";
import { BarChart, type Series } from "../components/BarChart";
import { Meter, PageHead, Segments } from "../components/ui";
import { reservoirs, streakLine } from "../display";
import { Layers } from "../lib/anim";
import type { StatsView } from "../routes";
import { weeklyProgress, MIN_INTERCEPTIONS, type Verdict, type WeeklyProgress } from "../progress";
import { useData, useNavigate, useRefresh } from "./context";

type Range = "days" | "weeks";

const DECISIONS: Series[] = [
  { key: "exit", label: "Thoát", color: "var(--dd-series-1)" },
  { key: "enter", label: "Vào", color: "var(--dd-series-2)" },
  { key: "alternative", label: "Làm việc khác", color: "var(--dd-series-3)" },
];

// Giải trí and Game first, so the budget line reads against the bottom of the stack.
const TAG_GROUPS: (Series & { tags: string[] })[] = [
  { key: "ent", label: "Giải trí", color: "var(--dd-series-1)", tags: ["entertainment"] },
  { key: "game", label: "Game", color: "var(--dd-series-2)", tags: ["game"] },
  { key: "study", label: "Học tập", color: "var(--dd-series-3)", tags: ["study"] },
  { key: "work", label: "Công việc", color: "var(--dd-series-4)", tags: ["work"] },
  { key: "other", label: "Khác", color: "var(--dd-series-5)", tags: ["communication", "utility"] },
];

function shortDay(day: string): string {
  const [, m, d] = day.split("-");
  return `${Number(d)}/${Number(m)}`;
}

interface Bucket {
  label: string;
  days: DayStat[];
}

function bucketize(stats: DayStat[], range: Range): Bucket[] {
  if (range === "days") return stats.slice(-14).map((d) => ({ label: shortDay(d.day), days: [d] }));
  const weeks: Bucket[] = [];
  for (let i = 0; i < stats.length; i += 7) {
    const chunk = stats.slice(i, i + 7);
    weeks.push({ label: `${shortDay(chunk[0].day)}–${shortDay(chunk[chunk.length - 1].day)}`, days: chunk });
  }
  return weeks;
}

const VERDICT_TEXT: Record<Verdict, string> = {
  better: "Tốt hơn tuần trước",
  worse: "Chưa tốt bằng tuần trước",
  same: "Gần như tuần trước",
  "not-enough-data": `Cần ít nhất ${MIN_INTERCEPTIONS} lần bị chặn mỗi tuần để so sánh`,
};

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
// Vietnamese writes decimals with a comma.
const secs = (v: number | null) => (v === null ? "–" : `${v < 10 ? v.toFixed(1).replace(".", ",") : Math.round(v)} giây`);

function ProgressCard({ p }: { p: WeeklyProgress }) {
  // Worse seconds are stated as a plain difference, e.g. "Chậm hơn tuần trước 2 giây".
  let secondsText = VERDICT_TEXT[p.seconds];
  if (p.thisWeek.avgExitSeconds !== null && p.lastWeek.avgExitSeconds !== null && p.seconds !== "same" && p.seconds !== "not-enough-data") {
    const diff = Math.round(Math.abs(p.thisWeek.avgExitSeconds - p.lastWeek.avgExitSeconds));
    secondsText = `${p.seconds === "better" ? "Nhanh hơn" : "Chậm hơn"} tuần trước ${diff} giây`;
  }
  const rows: { label: string; now: string; before: string; text: string }[] = [
    { label: "Tỉ lệ rời đi", now: pct(p.thisWeek.leaveRate), before: pct(p.lastWeek.leaveRate), text: VERDICT_TEXT[p.leaveRate] },
    { label: "Số giây đến lúc Thoát", now: secs(p.thisWeek.avgExitSeconds), before: secs(p.lastWeek.avgExitSeconds), text: secondsText },
    { label: "Mở giải trí trong giờ học", now: `${p.thisWeek.studyOpens} lần`, before: `${p.lastWeek.studyOpens} lần`, text: VERDICT_TEXT[p.studyOpens] },
  ];
  return (
    <section className="card" aria-label="Tiến bộ tuần này">
      <h2>Tiến bộ tuần này</h2>
      <table className="compare">
        <thead>
          <tr>
            <th>
              <span className="sr-only">Chỉ số</span>
            </th>
            <th>7 ngày qua</th>
            <th>7 ngày trước đó</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">
                {r.label}
                <span>{r.text}</span>
              </th>
              <td>{r.now}</td>
              <td className="before">{r.before}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** Seven small reservoirs: how full each day got. */
function WeekCard({ dam }: { dam: DamView }) {
  return (
    <section className="card">
      <h2>Bảy ngày qua</h2>
      <ul className="week">
        {reservoirs(dam.week, dam.budgetMinutes, dam.firstDay).map((r) => (
          <li key={r.day} className={`${r.over ? "over" : ""}${r.before ? " before" : ""}`} aria-label={`${r.name}: ${r.before ? "chưa dùng" : `${r.minutes} phút`}`}>
            <span className="week-minutes">{r.before ? "–" : `${r.minutes}′`}</span>
            <span className="week-tank">
              <span style={{ transform: `scaleY(${r.fill})` }} />
            </span>
            <span>{r.name}</span>
          </li>
        ))}
      </ul>
      <p>{streakLine(dam)}</p>
    </section>
  );
}

function OpenedMostCard({ most }: { most: OpenedMost[] }) {
  const top = Math.max(1, ...most.map((m) => m.opens));
  return (
    <section className="card">
      <h2>Hay gõ cửa nhất</h2>
      {most.length === 0 && <p className="muted">Chưa có lần nào. Đập đang buồn ngủ.</p>}
      {most.map((m) => (
        <div key={m.object} className="knock row-in">
          <div className="split">
            <strong>{m.name}</strong>
            <span className="muted">
              {m.opens} lần, quay đầu {m.opens ? Math.round((m.exits / m.opens) * 100) : 0}%
            </span>
          </div>
          <Meter value={m.opens / top} label={`${m.name}: ${m.opens} lần`} />
        </div>
      ))}
    </section>
  );
}

export function StatsPage({ view }: { view: StatsView }) {
  const navigate = useNavigate();
  const [dam] = useData(api.dam);
  const [most] = useData(api.openedMost);
  const tick = useRefresh();
  const [stats, setStats] = useState<DayStat[] | null>(null);
  const [budget, setBudget] = useState(0);
  const [range, setRange] = useState<Range>("days");

  useEffect(() => {
    void api.stats(28).then(setStats);
    void api.settings().then((s) => setBudget(s.budgetMinutes));
  }, [tick]);

  const buckets = useMemo(() => (stats ? bucketize(stats, range) : []), [stats, range]);
  if (!stats) return null;
  const sum = (b: Bucket, f: (d: DayStat) => number) => b.days.reduce((s, d) => s + f(d), 0);
  const categories = buckets.map((b) => b.label);

  const decisions = DECISIONS.map((s) => buckets.map((b) => sum(b, (d) => d[s.key as "exit" | "enter" | "alternative"])));
  const avgExit = [
    buckets.map((b) => {
      const n = sum(b, (d) => d.exitCount);
      return n ? sum(b, (d) => d.exitSecondsSum) / n : null;
    }),
  ];
  const minutes = TAG_GROUPS.map((g) => buckets.map((b) => sum(b, (d) => g.tags.reduce((s, t) => s + (d.minutes[t] ?? 0), 0))));

  return (
    <div className="page">
      <PageHead title="Thống kê" sub="Gộp mọi thiết bị đã đồng bộ, 4 tuần gần nhất." />
      <Segments<StatsView>
        label="Thống kê"
        value={view}
        options={[
          ["summary", "Tổng quan"],
          ["charts", "Biểu đồ"],
        ]}
        onChange={(v) => navigate({ tab: "stats", view: v })}
      />
      <Layers id={view} className="swap">
        {view === "summary" ? (
          <div className="stack">
            {dam && <WeekCard dam={dam} />}
            <div className="columns">
              {stats.length > 0 && <ProgressCard p={weeklyProgress(stats, stats[stats.length - 1].day)} />}
              <OpenedMostCard most={most ?? []} />
            </div>
          </div>
        ) : (
          <div className="stack">
            <Segments<Range>
              label="Khoảng thời gian"
              value={range}
              options={[
                ["days", "14 ngày"],
                ["weeks", "4 tuần"],
              ]}
              onChange={setRange}
            />
      <BarChart title="Lần bị chặn và lựa chọn" categories={categories} series={DECISIONS} values={decisions} unit="lần" />
      <BarChart
        title="Số giây trung bình đến lúc bấm Thoát"
        categories={categories}
        series={[{ key: "avg", label: "Giây đến Thoát", color: "var(--dd-series-1)" }]}
        values={avgExit}
        unit="giây"
        format={(v) => (v < 10 ? v.toFixed(1) : String(Math.round(v)))}
      />
      <BarChart
        title="Thời gian dùng theo tag"
        categories={categories}
        series={TAG_GROUPS}
        values={minutes}
        unit="phút"
        reference={range === "days" && budget > 0 ? { value: budget, label: `Ngân sách ${budget} phút (Giải trí + Game)` } : undefined}
      />
          </div>
        )}
      </Layers>
    </div>
  );
}
