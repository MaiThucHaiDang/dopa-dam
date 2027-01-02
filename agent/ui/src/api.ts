// Typed wrappers over the agent's Rust commands (src-tauri/src/commands.rs).
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AllowEntry, StudyRule, Tag } from "@core";

export type ErrorCode = "invalid" | "needs-confirm" | "study-locked" | "budget-over" | "unknown-event" | "already-decided" | "locked" | "storage";

export interface CmdError {
  code: ErrorCode;
  message: string;
}

export function isCmdError(e: unknown): e is CmdError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}

export interface BudgetView {
  usedMinutes: number;
  budgetMinutes: number;
  remainingMinutes: number | null;
  over: boolean;
}

export interface StudyStatus {
  active: boolean;
  source: string | null;
  label: string | null;
  endsAt: number | null;
}

export interface ExtensionInfo {
  profileId: string | null;
  extVersion: string | null;
  compatible: boolean;
  lastSeen: number;
}

export interface Overview {
  version: string;
  protectionEnabled: boolean;
  warningsToday: number;
  exitsToday: number;
  budget: BudgetView;
  study: StudyStatus;
  extensions: ExtensionInfo[];
  hostRegistered: boolean;
  hostMissing: boolean;
  autostart: boolean;
  /** Missing on an older backend: treated as finished. */
  onboarded?: boolean;
}

export interface Badge {
  id: string;
  title: string;
  detail: string;
  have: number;
  need: number;
}

/** get_dam: the reward side (water, electricity, streak, rank, badges). */
export interface DamView {
  usedMinutes: number;
  budgetMinutes: number;
  energyToday: number;
  totalEnergy: number;
  streak: number;
  bestStreak: number;
  exits28: number;
  alternatives28: number;
  studyMinutes28: number;
  /** Seven days, oldest first. */
  week: { day: string; minutes: number }[];
  firstDay: string;
  studyStartedAt: number | null;
  rank: { title: string; from: number; nextTitle: string | null; nextFrom: number | null };
  badges: Badge[];
}

export interface OpenedMost {
  object: string;
  name: string;
  opens: number;
  exits: number;
}

/** A program or site whose gate is open. */
export interface Visit {
  object: string;
  name: string;
  expiresAt: number;
}

export interface Look {
  timer: boolean;
  milestones: boolean;
  effects: boolean;
}

export type HudView =
  | { kind: "notice"; id: number; title: string; body: string; action: string | null }
  | { kind: "pill"; appName: string; endsAt: number; totalMs: number }
  | { kind: "banner"; appName: string; endsAt: number; totalMs: number; minutesLeft: number; line: string }
  | { kind: "final"; appName: string; endsAt: number; totalMs: number };

export interface TimeUpContext {
  appName: string;
  minutes: number;
  line: string;
  budget: BudgetView;
  shownAt: number;
}

export interface PlatformInfo {
  os: "windows" | "linux";
  sessionType: "wayland" | "x11" | null;
  focusBackend: "win32" | "gnome-shell" | "x11" | "none";
  shellExtensionConnected: boolean;
  /** The desktop is GNOME (XDG_CURRENT_DESKTOP). */
  gnome: boolean;
  /** The GNOME Shell extension is in the user's extension folder or a system one. */
  shellExtensionInstalled: boolean;
  /** The user's copy of the extension differs from the one inside the agent. */
  shellExtensionUpdateAvailable: boolean;
}

/** What to assume when get_platform is missing (older backend): the original Windows-only agent. */
export const FALLBACK_PLATFORM: PlatformInfo = {
  os: "windows",
  sessionType: null,
  focusBackend: "win32",
  shellExtensionConnected: false,
  gnome: false,
  shellExtensionInstalled: false,
  shellExtensionUpdateAvailable: false,
};

/** What the GNOME Shell extension needs from the user, for GNOME on Wayland ("none" elsewhere). */
export type ShellExtensionState =
  | "none" // not GNOME on Wayland: no extension involved
  | "missing" // not installed: offer the install button
  | "needs-login" // installed, the Shell has not loaded it yet: log out and in
  | "update" // connected, but the installed copy differs from the embedded one
  | "ok"; // connected and current

export function shellExtensionState(p: PlatformInfo): ShellExtensionState {
  if (p.os !== "linux" || !p.gnome || p.sessionType !== "wayland") return "none";
  if (p.shellExtensionConnected) return p.shellExtensionUpdateAvailable ? "update" : "ok";
  return p.shellExtensionInstalled ? "needs-login" : "missing";
}

/** Result of the install_shell_extension command. */
export interface ShellInstallResult {
  outcome: "installed" | "updated" | "upToDate";
  enabledChanged: boolean;
  needsLogout: boolean;
}

/** The sentence shown after pressing the install or update button. */
export function describeShellInstall(r: ShellInstallResult): string {
  const done =
    r.outcome === "installed" ? "Đã cài tiện ích GNOME." : r.outcome === "updated" ? "Đã cập nhật tiện ích GNOME." : "Tiện ích GNOME đã là bản mới nhất.";
  return r.needsLogout ? `${done} Đăng xuất rồi đăng nhập lại để GNOME nạp tiện ích.` : done;
}

/** One line for the Overview page: where the foreground-window information comes from. */
export function describeFocusSource(p: PlatformInfo): { ok: boolean; text: string } {
  if (p.focusBackend === "gnome-shell") {
    return p.shellExtensionConnected
      ? { ok: true, text: "Đã nối với GNOME Shell qua tiện ích DopaDam. Chương trình giải trí được canh bình thường." }
      : { ok: false, text: "Đang chờ tiện ích DopaDam của GNOME Shell kết nối. Chưa canh được chương trình trên máy tính." };
  }
  if (p.focusBackend === "x11") return { ok: true, text: "Đang theo dõi cửa sổ qua X11. Chương trình giải trí được canh bình thường." };
  if (p.focusBackend === "win32") return { ok: true, text: "Đang theo dõi cửa sổ đang ở phía trước." };
  return { ok: false, text: "Chưa có nguồn nào cho biết cửa sổ đang ở phía trước nên DopaDam chưa canh được chương trình trên máy tính." };
}

export interface AppRow {
  exe: string;
  name: string;
  path: string | null;
  tag: Tag | null;
  delaySeconds: number | null;
  effectiveDelay: number;
}

export interface Rule {
  id: string;
  kind: string;
  pattern: string;
  tag: Tag;
  delaySeconds: number | null;
  updatedAt: number;
}

export interface SitesView {
  domainRules: Rule[];
  allowUrls: AllowEntry[];
}

export interface Settings {
  lockSeconds: number[];
  allowOptionsNormal: number[];
  allowOptionsRestricted: number[];
  budgetMinutes: number;
  tagDelays: Record<string, number>;
}

/** A weekly window with one more friction level (docs 2.5). Days are ISO (1 = Monday ... 7 = Sunday). */
export interface RiskWindow {
  id: string;
  days: number[];
  start: string;
  end: string;
}

export interface RiskCell {
  opens: number;
  enters: number;
}

export interface RiskSuggestion {
  days: number[];
  start: string;
  end: string;
  opens: number;
  enters: number;
}

/** What the "Giờ nguy cơ" card shows; cells[0] is Monday and each row has 24 hours. */
export interface RiskOverview {
  cells: RiskCell[][];
  suggestion: RiskSuggestion | null;
  windows: RiskWindow[];
}

export interface WarningContext {
  eventId: string;
  appName: string;
  object: string;
  level: number;
  lockSeconds: number;
  allowOptions: number[];
  countThisHour: number;
  shownAt: number;
  budget: BudgetView;
  study: StudyStatus;
  activities: string[];
  /** The risk-hours raise applied: the warning explains why the wait is one level longer. */
  risk: boolean;
}

export interface DayStat {
  day: string;
  enter: number;
  exit: number;
  alternative: number;
  exitSecondsSum: number;
  exitCount: number;
  studyWarnings: number;
  minutes: Record<string, number>;
}

export interface AccountStatus {
  configured: boolean;
  google: boolean;
  signedIn: boolean;
  email: string | null;
  lastSync: number | null;
  syncing: boolean;
  lastError: string | null;
}

export interface StudyView {
  status: StudyStatus;
  rules: StudyRule[];
  today: string;
}

export interface DeviceRow {
  platform: string;
  name: string;
  version: string;
  lastSeen: number;
  thisDevice: boolean;
}

export const api = {
  overview: () => invoke<Overview>("get_overview"),
  getPlatform: () => invoke<PlatformInfo>("get_platform"),
  installShellExtension: () => invoke<ShellInstallResult>("install_shell_extension"),
  listApps: () => invoke<AppRow[]>("list_apps"),
  rescanApps: () => invoke<number>("rescan_apps"),
  setAppTag: (exe: string, tag: Tag | null, confirmed: boolean) => invoke<void>("set_app_tag", { exe, tag, confirmed }),
  setAppDelay: (exe: string, delay: number | null, confirmed: boolean) =>
    invoke<void>("set_app_delay", { exe, delay, confirmed }),
  listSites: () => invoke<SitesView>("list_sites"),
  setSiteTag: (pattern: string, tag: Tag | null, confirmed: boolean) =>
    invoke<void>("set_site_tag", { pattern, tag, confirmed }),
  addAllowUrl: (entry: AllowEntry, confirmed: boolean) => invoke<void>("add_allow_url", { entry, confirmed }),
  removeAllowUrl: (entry: AllowEntry) => invoke<void>("remove_allow_url", { entry }),
  settings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings, confirmed: boolean) => invoke<void>("save_settings", { settings, confirmed }),
  riskOverview: () => invoke<RiskOverview>("get_risk_overview"),
  setRiskWindows: (windows: RiskWindow[], confirmed: boolean) => invoke<void>("set_risk_windows", { windows, confirmed }),
  setProtection: (enabled: boolean, confirmed: boolean) => invoke<void>("set_protection", { enabled, confirmed }),
  clearLog: (confirmed: boolean) => invoke<void>("clear_log", { confirmed }),
  setAutostart: (enabled: boolean, confirmed: boolean) => invoke<void>("set_autostart", { enabled, confirmed }),
  registerHost: () => invoke<string>("register_host"),
  warningCurrent: () => invoke<WarningContext | null>("warning_current"),
  warningDecide: (args: {
    eventId: string;
    decision: "enter" | "exit" | "alternative";
    allowMinutes?: number;
    activity?: string;
    activityMinutes?: number;
  }) => invoke<void>("warning_decide", args),
  hudCurrent: () => invoke<HudView | null>("hud_current"),
  hudCloseVisit: () => invoke<void>("hud_close_visit"),
  timeUpCurrent: () => invoke<TimeUpContext | null>("time_up_current"),
  timeUpDone: (focusMinutes: number | null) => invoke<void>("time_up_done", { focusMinutes }),
  dam: () => invoke<DamView>("get_dam"),
  openedMost: () => invoke<OpenedMost[]>("opened_most"),
  visits: () => invoke<Visit[]>("get_visits"),
  closeVisit: (object: string) => invoke<void>("close_visit", { object }),
  look: () => invoke<Look>("get_look"),
  setLook: (look: Look) => invoke<void>("set_look", { look }),
  setOnboarded: () => invoke<void>("set_onboarded"),
  setFirstBudget: (minutes: number) => invoke<void>("set_first_budget", { minutes }),
  toastDismiss: (open: string | null) => invoke<void>("toast_dismiss", { open }),
  quitAgent: (confirmed: boolean) => invoke<void>("quit_agent", { confirmed }),
  stats: (days: number) => invoke<DayStat[]>("get_stats", { days }),
  account: () => invoke<AccountStatus>("account_status"),
  signIn: (email: string, password: string) => invoke<void>("account_sign_in", { email, password }),
  signUp: (email: string, password: string) => invoke<"signed-in" | "confirm-email">("account_sign_up", { email, password }),
  signInGoogle: () => invoke<void>("account_google"),
  signOut: () => invoke<void>("account_sign_out"),
  recover: (email: string) => invoke<void>("account_recover", { email }),
  syncNow: () => invoke<{ pushed: number; pulled: number; changed: number }>("sync_now"),
  devices: () => invoke<DeviceRow[]>("account_devices"),
  deleteServerData: (confirmed: boolean) => invoke<void>("delete_server_data", { confirmed }),
  deleteAccount: (confirmed: boolean) => invoke<void>("delete_account", { confirmed }),
  study: () => invoke<StudyView>("get_study"),
  startStudy: (minutes: number, label: string | null) => invoke<void>("start_study", { minutes, label }),
  stopStudy: (confirmed: boolean) => invoke<void>("stop_study", { confirmed }),
  setStudyRule: (rule: StudyRule, confirmed: boolean) => invoke<void>("set_study_rule", { rule, confirmed }),
  deleteStudyRule: (id: string, confirmed: boolean) => invoke<void>("delete_study_rule", { id, confirmed }),
};

export function onEvent<T>(name: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  return listen<T>(name, (e) => handler(e.payload));
}
