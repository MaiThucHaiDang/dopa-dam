// Stubs the agent's commands so the windows can be looked at in a browser. Query: hud=pill|banner|final|notice,
// onboarding=1, study=1, timeup=1, still=1 (effects off), old=1 (an agent without the 2.0 commands).
const q = new URLSearchParams(location.search);
const now = Date.now();
const min = 60_000;
const study = q.has("study");
const callbacks = new Map<number, (v: unknown) => void>();
const listeners = new Map<string, number[]>();
const calls: unknown[] = [];
let next = 1;

const day = (back: number) => new Date(now - back * 86_400_000).toISOString().slice(0, 10);
const budget = { usedMinutes: 58, budgetMinutes: 90, remainingMinutes: 32, over: false };
const app = (exe: string, name: string, tag: string | null) => ({ exe, name, path: null, tag, delaySeconds: null, effectiveDelay: tag === "game" ? 20 : 0 });
const badge = (id: string, title: string, detail: string, have: number, need: number) => ({ id, title, detail, have, need });

const hud: Record<string, unknown> = {
  pill: { kind: "pill", appName: "Steam", endsAt: now + 12.4 * min, totalMs: 15 * min },
  banner: { kind: "banner", appName: "Steam", endsAt: now + 5 * min, totalMs: 15 * min, minutesLeft: 5, line: "Liệu mà thu xếp." },
  final: { kind: "final", appName: "Steam", endsAt: now + Number(q.get("left") ?? 4) * 1000 + 400, totalMs: 15 * min },
  notice: { kind: "notice", id: 1, title: "Chương trình mới", body: "Vừa thấy Discord. Muốn đập canh luôn không?", action: "/apps" },
};

const commands: Record<string, (args: Record<string, unknown>) => unknown> = {
  get_overview: () => ({
    version: "2.0.0",
    protectionEnabled: true,
    warningsToday: 7,
    exitsToday: 5,
    budget,
    study: study ? { active: true, source: "manual", label: "Ôn Hệ điều hành", endsAt: now + 18 * min } : { active: false, source: null, label: null, endsAt: null },
    extensions: [],
    hostRegistered: true,
    hostMissing: false,
    autostart: true,
    onboarded: !q.has("onboarding"),
  }),
  get_platform: () => ({ os: "linux", sessionType: "wayland", focusBackend: "gnome-shell", shellExtensionConnected: true, gnome: true, shellExtensionInstalled: true, shellExtensionUpdateAvailable: false }),
  get_dam: () => ({
    usedMinutes: 58,
    budgetMinutes: 90,
    energyToday: 9,
    totalEnergy: 128,
    streak: 4,
    bestStreak: 9,
    exits28: 61,
    alternatives28: 7,
    studyMinutes28: 210,
    week: [70, 112, 40, 65, 88, 30, 58].map((minutes, i) => ({ day: day(6 - i), minutes })),
    firstDay: day(5),
    studyStartedAt: study ? now - 7 * min : null,
    rank: { title: "Đập đá", from: 50, nextTitle: "Đập bê tông", nextFrom: 200 },
    badges: [
      badge("first", "Viên đá đầu tiên", "Thoát lần đầu", 61, 1),
      badge("exit50", "Tường vững", "Thoát 50 lần trong 4 tuần", 61, 50),
      badge("alt10", "Chân tay vận động", "Làm việc khác 10 lần trong 4 tuần", 7, 10),
      badge("streak3", "Ba ngày không tràn", "3 ngày liền trong ngân sách", 9, 3),
      badge("streak7", "Một tuần giữ đập", "7 ngày liền trong ngân sách", 9, 7),
      badge("streak30", "Đập trăm năm", "30 ngày liền trong ngân sách", 9, 30),
      badge("study300", "Tuabin chạy đều", "Học 5 giờ trong 4 tuần", 210, 300),
      badge("plant", "Hòa lưới điện quốc gia", "Đạt Nhà máy thủy điện", 128, 1000),
    ],
  }),
  opened_most: () => [
    { object: "steam", name: "Steam", opens: 24, exits: 15 },
    { object: "youtube.com", name: "youtube.com", opens: 17, exits: 12 },
    { object: "discord", name: "Discord", opens: 9, exits: 3 },
  ],
  get_visits: () => [{ object: "steam", name: "Steam", expiresAt: now + 11 * min }],
  get_look: () => ({ timer: true, milestones: true, effects: !q.has("still") }),
  list_apps: () => [
    app("steam", "Steam", "game"),
    app("discord", "Discord", "entertainment"),
    app("spotify", "Spotify", null),
    app("code", "Visual Studio Code", "work"),
    app("minecraft-launcher", "Minecraft Launcher", null),
    app("org.gnome.Nautilus", "Tệp", null),
    app("libreoffice-writer", "LibreOffice Writer với một cái tên rất dài để thử cắt chữ", null),
  ],
  list_sites: () => ({
    domainRules: ["youtube.com", "facebook.com", "tiktok.com"].map((pattern) => ({ id: pattern, kind: "domain", pattern, tag: "entertainment", delaySeconds: null, updatedAt: now })),
    allowUrls: [],
  }),
  get_settings: () => ({ lockSeconds: [5, 10, 20, 30], allowOptionsNormal: [5, 15, 30], allowOptionsRestricted: [5, 10], budgetMinutes: 90, tagDelays: { game: 20 } }),
  get_risk_overview: () => ({
    cells: Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => ({ opens: h >= 19 && h <= 23 ? ((d + h) % 5) + 1 : h === 12 ? 2 : 0, enters: 0 }))),
    suggestion: { days: [1, 2, 3, 4, 5], start: "21:00", end: "23:00", opens: 31, enters: 20 },
    windows: [],
  }),
  get_stats: () =>
    Array.from({ length: 28 }, (_, i) => ({
      day: day(27 - i),
      enter: 2 + (i % 4),
      exit: 3 + (i % 5),
      alternative: i % 3 === 0 ? 1 : 0,
      exitSecondsSum: (8 - i / 6) * (3 + (i % 5)),
      exitCount: 3 + (i % 5),
      studyWarnings: i % 4,
      minutes: { entertainment: 30 + ((i * 17) % 60), game: (i * 11) % 30, study: 40, work: 20 },
    })),
  account_status: () => ({ configured: true, google: true, signedIn: false, email: null, lastSync: null, syncing: false, lastError: null }),
  get_study: () => ({
    status: study ? { active: true, source: "manual", label: "Ôn Hệ điều hành", endsAt: now + 18 * min } : { active: false, source: null, label: null, endsAt: null },
    rules: [{ id: "r1", days: [1, 2, 3, 4, 5], start: "19:30", end: "22:00", label: "Ôn bài buổi tối", exceptions: [] }],
    today: day(0),
  }),
  warning_current: () =>
    location.hash.startsWith("#/warning") && !q.has("timeup")
      ? { eventId: "e1", appName: "Steam", object: "steam", level: 1, lockSeconds: 10, allowOptions: [5, 15, 30], countThisHour: 2, shownAt: now, budget, study: { active: false, source: null, label: null, endsAt: null }, activities: ["Đọc sách", "Đi dạo", "Uống nước", "Học bài"], risk: false }
      : null,
  time_up_current: () => (q.has("timeup") ? { appName: "Steam", minutes: 15, line: "Đã bảo 15 phút là 15 phút.", budget, shownAt: now } : null),
  hud_current: () => hud[q.get("hud") ?? ""] ?? null,
  set_app_tag: () => undefined,
};

Object.assign(window, {
  __calls: calls,
  __TAURI_INTERNALS__: {
    transformCallback: (fn: (v: unknown) => void) => {
      callbacks.set(next, fn);
      return next++;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    invoke: async (cmd: string, args: Record<string, unknown>) => {
      if (cmd === "plugin:event|listen") {
        const { event, handler } = args as { event: string; handler: number };
        listeners.set(event, [...(listeners.get(event) ?? []), handler]);
        return handler;
      }
      if (cmd.startsWith("plugin:event|")) return undefined;
      if (q.has("old") && /^(get_dam|get_look|opened_most|get_visits)$/.test(cmd)) throw new Error(`no command ${cmd}`);
      calls.push([cmd, args]);
      return commands[cmd]?.(args);
    },
  },
  __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
  __emit: (event: string, payload: unknown) => listeners.get(event)?.forEach((id) => callbacks.get(id)?.({ event, id, payload })),
});

void import("../src/main.tsx");
export {};
