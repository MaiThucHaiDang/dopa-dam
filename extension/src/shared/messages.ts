// Messages between extension pages (warning, options, popup) and the background service worker.
import type {
  AllowEntry,
  DomainRule,
  RiskHeatmap,
  RiskSuggestion,
  RiskWindow,
  Settings,
  StudyRule,
  StudyStatus,
  Tag,
} from "../core";
import type { BudgetView, ErrorCode, WeeklyProgress } from "../background/logic";
import type { DamFigures } from "../background/ledger";
import type { Decision } from "../background/state";

export type Request =
  | { type: "warning:init"; eventId: string; url: string }
  | {
      type: "warning:decide";
      eventId: string;
      decision: Decision;
      allowMinutes?: number;
      activity?: string;
      activityMinutes?: number;
    }
  | { type: "options:get" }
  | { type: "options:setDomainRule"; pattern: string; tag: Tag | null; confirmed: boolean }
  | { type: "options:addAllowUrl"; text: string; confirmed: boolean }
  | { type: "options:removeAllowUrl"; entry: AllowEntry }
  | { type: "options:setFriction"; lockSeconds: number[]; budgetMinutes: number; confirmed: boolean }
  | { type: "options:setProtection"; enabled: boolean; confirmed: boolean }
  | { type: "options:clearLog"; confirmed: boolean }
  /** Standalone mode only: replaces the whole list of risk windows. */
  | { type: "options:setRiskWindows"; windows: RiskWindow[]; confirmed: boolean }
  | { type: "study:start"; minutes: number; label: string | null }
  | { type: "study:stop"; confirmed: boolean }
  | { type: "study:setRule"; rule: StudyRule; confirmed: boolean }
  | { type: "study:deleteRule"; id: string; confirmed: boolean }
  | { type: "popup:get" }
  /** "Đóng" in the popup: the running visit of this site ends now. */
  | { type: "visit:close"; object: string }
  /** The time-up page: what ran out. */
  | { type: "timeup:get"; url: string }
  /** This tab goes as with Thoát: back to the last page that is not blocked, closed if there is none. No event is recorded. */
  | { type: "tab:leave" }
  /** From the YouTube content script: is this page open through an allowed link (lecture mode)? */
  | { type: "lecture:check"; url: string };

export type Failure = { ok: false; error: ErrorCode | "agent" };

export type WarningInit =
  | { ok: true; skip: true }
  | {
      ok: true;
      skip: false;
      eventId: string;
      host: string;
      object: string;
      tag: Tag;
      level: number;
      lockSeconds: number;
      /** True when the level was raised by one because the warning came inside a risk window. */
      risk: boolean;
      allowOptions: number[];
      /** How many times this hour, counting this one. */
      countThisHour: number;
      /** Milliseconds since the warning was first shown (non-zero after a reload). */
      elapsedMs: number;
      budget: BudgetView;
      study: StudyStatus;
      activities: string[];
      /** Set when this warning was already decided (the page was reloaded). */
      decision: Decision | null;
      activity: string | null;
      activityEndsAt: number | null;
    };

export type DecideResponse =
  | { ok: true; action: "navigate"; url: string }
  | { ok: true; action: "closed" }
  | { ok: true; action: "timer"; endsAt: number }
  | Failure;

export interface OptionsView {
  ok: true;
  protectionEnabled: boolean;
  domainRules: DomainRule[];
  allowUrls: AllowEntry[];
  settings: Settings;
  suggestions: string[];
  study: StudyStatus;
  studyRules: StudyRule[];
  /** Standalone risk hours: the windows, the last 14 days as a heat map, and the suggested window if any. */
  risk: { windows: RiskWindow[]; heatmap: RiskHeatmap; suggestion: RiskSuggestion | null };
  agent: AgentStatus;
}

export interface AgentStatus {
  connected: boolean;
  /** Set when the agent answered but speaks an incompatible protocol version. */
  incompatible: boolean;
  agentVersion: string | null;
}

export interface TimeUpView {
  ok: true;
  /** The length of the visit that ran out; 0 if unknown. */
  minutes: number;
  budget: BudgetView;
  motion: boolean;
}

export interface PopupView {
  ok: true;
  /** Running visits. */
  visits: { object: string; expiresAt: number }[];
  /** Electricity, rank and days kept; absent when a connected agent does not send them. */
  dam?: DamFigures;
  protectionEnabled: boolean;
  warningsToday: number;
  exitsToday: number;
  budget: BudgetView;
  study: StudyStatus;
  agent: AgentStatus;
  /** Standalone mode only: this week against last week. Absent while the agent is connected. */
  progress?: WeeklyProgress;
}

export type SimpleResponse = { ok: true } | Failure;

export function sendRequest<T>(request: Request): Promise<T> {
  return chrome.runtime.sendMessage(request) as Promise<T>;
}

export const ERROR_TEXT: Record<ErrorCode | "agent", string> = {
  invalid: "Giá trị không hợp lệ.",
  "needs-confirm": "Thay đổi này làm yếu bảo vệ nên cần xác nhận.",
  "study-locked": "Đang trong phiên học nên không chỉnh được.",
  "budget-over": "Hết giờ giải trí hôm nay nên không nới được. Đợi tới 4 giờ sáng.",
  "unknown-event": "Không tìm thấy lần chặn này.",
  storage: "Ứng dụng DopaDam trên máy không ghi được dữ liệu.",
  "already-decided": "Lần chặn này đã có quyết định.",
  locked: "Nút Vào vẫn đang bị khóa.",
  agent: "Agent DopaDam không phản hồi.",
};
