import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_WS_URL, AgentBridge } from "../src/background/agent";

type Msg = Record<string, unknown>;

class FakePort {
  sent: Msg[] = [];
  private messageListeners: ((msg: Msg) => void)[] = [];
  private disconnectListeners: (() => void)[] = [];
  onMessage = { addListener: (fn: (msg: Msg) => void) => void this.messageListeners.push(fn) };
  onDisconnect = { addListener: (fn: () => void) => void this.disconnectListeners.push(fn) };
  postMessage(msg: Msg) {
    this.sent.push(msg);
  }
  receive(msg: Msg) {
    for (const fn of this.messageListeners) fn(msg);
  }
  disconnect() {
    for (const fn of this.disconnectListeners) fn();
  }
}

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Msg[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data) as Msg);
  }
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  receive(msg: Msg | string) {
    this.onmessage?.({ data: typeof msg === "string" ? msg : JSON.stringify(msg) });
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const WELCOME = { type: "welcome", protocol: 1, agentVersion: "0.1.0", compatible: true };
const CONFIG = { type: "config", protectionEnabled: true };

let ports: FakePort[];
let os: string;
let onConfig: ReturnType<typeof vi.fn<() => Promise<void>>>;
let bridge: AgentBridge;

/** Lets the platform lookup of the fallback finish. */
const settle = () => vi.advanceTimersByTimeAsync(0);

/** The host cannot be started: the port closes without having said anything. */
async function failNative() {
  bridge.connect("p1");
  ports.at(-1)!.disconnect();
  await settle();
}

async function connectSocket(): Promise<FakeSocket> {
  await failNative();
  const socket = FakeSocket.all.at(-1)!;
  socket.open();
  socket.receive(WELCOME);
  socket.receive(CONFIG);
  return socket;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("__DOPADAM_VERSION__", "0.1.0");
  vi.stubGlobal("__DOPADAM_PROTOCOL__", 1);
  ports = [];
  os = "linux";
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("chrome", {
    runtime: {
      lastError: undefined,
      connectNative: () => {
        const port = new FakePort();
        ports.push(port);
        return port;
      },
      getPlatformInfo: () => Promise.resolve({ os }),
    },
  });
  onConfig = vi.fn<() => Promise<void>>(() => Promise.resolve());
  bridge = new AgentBridge(onConfig);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("AgentBridge transports", () => {
  it("uses native messaging when it works and opens no WebSocket", async () => {
    bridge.connect("p1");
    expect(ports[0]!.sent).toEqual([{ type: "hello", protocol: 1, extVersion: "0.1.0", profileId: "p1" }]);
    ports[0]!.receive(WELCOME);
    await settle();
    expect(bridge.connected).toBe(true);
    bridge.connect("p1");
    expect(ports).toHaveLength(1);
    expect(FakeSocket.all).toHaveLength(0);
  });

  it("falls back to the WebSocket on Linux when the host cannot be started", async () => {
    await failNative();
    expect(FakeSocket.all.map((s) => s.url)).toEqual([AGENT_WS_URL]);
    const socket = FakeSocket.all[0]!;
    expect(socket.sent).toEqual([]);
    socket.open();
    expect(socket.sent).toEqual([{ type: "hello", protocol: 1, extVersion: "0.1.0", profileId: "p1" }]);
    socket.receive("not json");
    socket.receive(WELCOME);
    socket.receive(CONFIG);
    await settle();
    expect(bridge.connected).toBe(true);
    expect(onConfig).toHaveBeenCalledWith(CONFIG);
  });

  it("falls back too when connectNative throws", async () => {
    chrome.runtime.connectNative = () => {
      throw new Error("no native messaging");
    };
    bridge.connect("p1");
    bridge.connect("p1");
    await settle();
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("does not fall back on Windows", async () => {
    os = "win";
    await failNative();
    expect(FakeSocket.all).toHaveLength(0);
    bridge.connect("p1");
    expect(ports).toHaveLength(2);
  });

  it("does not fall back when the host answered before closing", async () => {
    bridge.connect("p1");
    ports[0]!.receive({ type: "agent_offline" });
    ports[0]!.disconnect();
    await settle();
    expect(FakeSocket.all).toHaveLength(0);
    expect(bridge.connected).toBe(false);
  });

  it("opens one link for two quick calls", async () => {
    bridge.connect("p1");
    bridge.connect("p1");
    expect(ports).toHaveLength(1);
    ports[0]!.disconnect();
    // The platform lookup is still pending here.
    bridge.connect("p1");
    bridge.connect("p1");
    await settle();
    bridge.connect("p1");
    expect(ports).toHaveLength(1);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("answers requests over the socket and resolves them null when it closes", async () => {
    const socket = await connectSocket();
    const answered = bridge.request({ type: "warning_request" });
    socket.receive({ type: "result", requestId: socket.sent.at(-1)!.requestId, ok: true });
    await expect(answered).resolves.toMatchObject({ ok: true });

    const lost = bridge.request({ type: "warning_request" });
    socket.close();
    await expect(lost).resolves.toBeNull();
    expect(bridge.connected).toBe(false);
    bridge.connect("p1");
    expect(ports).toHaveLength(2);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("resolves a request null when the socket is closing", async () => {
    const socket = await connectSocket();
    socket.readyState = 2;
    await expect(bridge.request({ type: "warning_request" })).resolves.toBeNull();
    expect(() => bridge.send({ type: "usage" })).not.toThrow();
  });

  it("pings every 20 seconds until the socket closes", async () => {
    const socket = await connectSocket();
    const pings = () => socket.sent.filter((m) => m.type === "ping").length;
    await vi.advanceTimersByTimeAsync(19_999);
    expect(pings()).toBe(0);
    await vi.advanceTimersByTimeAsync(20_001);
    expect(pings()).toBe(2);
    socket.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pings()).toBe(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
