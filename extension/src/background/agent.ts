// Connection to the DopaDam agent through native messaging (docs/thiet-ke-ky-thuat.md, section 3). On Linux,
// where a browser installed as a snap cannot start the host program, the same JSON messages go over a WebSocket
// that the agent serves on 127.0.0.1; it is used only when native messaging is unavailable.
// While connected the agent is the source of truth: counts, allow windows and settings live there,
// and the extension mirrors the agent's configuration so it keeps blocking if the agent goes away.
import type { AllowEntry, DomainRule, Settings, StudyRule, StudyStatus } from "../core";
import type { BudgetView } from "./logic";
import type { AllowWindow } from "./state";
import type { AgentStatus } from "../shared/messages";

declare const __DOPADAM_VERSION__: string;
declare const __DOPADAM_PROTOCOL__: number;

export const HOST_NAME = "com.dang.dopadam";
/** The agent's WebSocket (agent/src-tauri/src/ws.rs). */
export const AGENT_WS_URL = "ws://127.0.0.1:47653/dopadam";
const REQUEST_TIMEOUT_MS = 2500;
/** WebSocket traffic keeps an MV3 service worker alive; without it the worker stops after 30 s. */
const PING_INTERVAL_MS = 20_000;

export interface AgentConfig {
  type: "config";
  domainRules: DomainRule[];
  allowUrls: AllowEntry[];
  settings: Settings;
  allowWindows: AllowWindow[];
  study: StudyStatus;
  /** Sent by agents from 0.1.0 with study mode; absent from older ones. */
  studyRules?: StudyRule[];
  budget: BudgetView;
  protectionEnabled: boolean;
  summary: { warningsToday: number; exitsToday: number };
  /** Electricity figures; absent from agents that do not count them. */
  dam?: { energyToday: number; totalEnergy: number; streak: number };
}

export interface WarningContext {
  type: "warning_context";
  requestId: string;
  skip: boolean;
  eventId?: string;
  level?: number;
  lockSeconds?: number;
  /** Sent by agents that know risk hours: the level was raised by one inside a risk window. Absent from older ones. */
  risk?: boolean;
  allowOptions?: number[];
  n?: number;
  shownAt?: number;
  decision?: "enter" | "exit" | "alternative" | null;
  budget?: BudgetView;
  study?: StudyStatus;
  activities?: string[];
}

export interface AgentResult {
  type: "result";
  requestId: string;
  ok: boolean;
  error?: string;
}

type Incoming =
  | { type: "welcome"; protocol: number; agentVersion: string; compatible: boolean }
  | { type: "agent_offline" }
  | AgentConfig
  | WarningContext
  | AgentResult;

/** An open (or opening) transport to the agent. */
interface Link {
  /** Throws if the message cannot be sent. */
  post(msg: Record<string, unknown>): void;
}

export class AgentBridge {
  private link: Link | null = null;
  /** True between a failed native connection and the decision whether to open the WebSocket instead. */
  private fallingBack = false;
  private os: Promise<string> | null = null;
  private pending = new Map<string, (msg: Incoming | null) => void>();
  status: AgentStatus = { connected: false, incompatible: false, agentVersion: null };
  config: AgentConfig | null = null;

  constructor(private readonly onConfig: (config: AgentConfig) => Promise<void>) {}

  get connected(): boolean {
    return this.status.connected && this.link !== null;
  }

  /** Opens the connection if it is not open; safe to call often. */
  connect(profileId: string): void {
    if (this.link || this.fallingBack) return;
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connectNative(HOST_NAME);
    } catch {
      void this.fallBack(profileId);
      return;
    }
    const link: Link = { post: (msg) => port.postMessage(msg) };
    this.link = link;
    let heard = false;
    port.onMessage.addListener((msg: Incoming) => {
      heard = true;
      void this.handle(msg);
    });
    port.onDisconnect.addListener(() => {
      // Reading lastError marks it as handled (host missing, agent not running…).
      void chrome.runtime.lastError;
      this.closed(link);
      // A port that said something (e.g. agent_offline) has a working host: the WebSocket would not help.
      if (!heard) void this.fallBack(profileId);
    });
    link.post(this.hello(profileId));
  }

  private async fallBack(profileId: string): Promise<void> {
    this.fallingBack = true;
    this.os ??= chrome.runtime.getPlatformInfo().then((info) => info.os);
    const os = await this.os.catch(() => {
      this.os = null;
      return null;
    });
    this.fallingBack = false;
    if (os === "linux" && !this.link) this.openSocket(profileId);
  }

  private openSocket(profileId: string): void {
    let socket: WebSocket;
    try {
      socket = new WebSocket(AGENT_WS_URL);
    } catch {
      return;
    }
    const link: Link = {
      post: (msg) => {
        // send() on a closing socket drops the message without an error.
        if (socket.readyState !== WebSocket.OPEN) throw new Error("socket not open");
        socket.send(JSON.stringify(msg));
      },
    };
    this.link = link;
    let ping: ReturnType<typeof setInterval> | undefined;
    const trySend = (msg: Record<string, unknown>) => {
      try {
        link.post(msg);
      } catch {
        // Closing; onclose follows.
      }
    };
    socket.onopen = () => {
      trySend(this.hello(profileId));
      ping = setInterval(() => trySend({ type: "ping" }), PING_INTERVAL_MS);
    };
    socket.onmessage = (event: MessageEvent) => {
      let msg: Incoming;
      try {
        msg = JSON.parse(String(event.data)) as Incoming;
      } catch {
        return;
      }
      void this.handle(msg);
    };
    socket.onclose = () => {
      clearInterval(ping);
      this.closed(link);
    };
  }

  private hello(profileId: string): Record<string, unknown> {
    return { type: "hello", protocol: __DOPADAM_PROTOCOL__, extVersion: __DOPADAM_VERSION__, profileId };
  }

  private closed(link: Link): void {
    if (this.link !== link) return;
    this.link = null;
    this.status = { connected: false, incompatible: this.status.incompatible, agentVersion: this.status.agentVersion };
    for (const resolve of this.pending.values()) resolve(null);
    this.pending.clear();
  }

  private async handle(msg: Incoming): Promise<void> {
    switch (msg.type) {
      case "welcome":
        this.status = { connected: msg.compatible, incompatible: !msg.compatible, agentVersion: msg.agentVersion };
        return;
      case "agent_offline":
        this.status = { connected: false, incompatible: false, agentVersion: null };
        return;
      case "config":
        this.config = msg;
        await this.onConfig(msg);
        return;
      case "warning_context":
      case "result": {
        const resolve = this.pending.get(msg.requestId);
        if (resolve) {
          this.pending.delete(msg.requestId);
          resolve(msg);
        }
        return;
      }
    }
  }

  send(message: Record<string, unknown>): void {
    if (!this.connected) return;
    try {
      this.link?.post(message);
    } catch {
      // The link closed between the check and the call.
    }
  }

  /** Sends a request and waits for the matching reply; null if the agent is not there or too slow. */
  request<T extends Incoming>(message: Record<string, unknown>, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T | null> {
    if (!this.connected || !this.link) return Promise.resolve(null);
    const requestId = crypto.randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve(null);
      }, timeoutMs);
      this.pending.set(requestId, (msg) => {
        clearTimeout(timer);
        resolve(msg as T | null);
      });
      try {
        this.link!.post({ ...message, requestId });
      } catch {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve(null);
      }
    });
  }
}
