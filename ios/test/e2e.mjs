// Browser test of the built page (ios/dist) in a phone-sized touch viewport with a mobile Safari user agent.
// A local static server plays GitHub Pages: the page is served from a sub-path, not from the root.
// Usage: node build.mjs && PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 node test/e2e.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, existsSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const { chromium } = createRequire(join(root, "..", "extension", "package.json"))("playwright-core");
const SHOTS = resolve(root, "..", ".toolchain", "scratch", "ios");
mkdirSync(SHOTS, { recursive: true });

const SUBPATH = "/dopadam-ios/";
const STORAGE_KEY = "dopadam-ios:state";
const SAFARI_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
};

const requested = [];
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  requested.push(url.pathname);
  if (!url.pathname.startsWith(SUBPATH)) {
    res.writeHead(404).end("not found");
    return;
  }
  let rel = decodeURIComponent(url.pathname.slice(SUBPATH.length)) || "index.html";
  if (rel.endsWith("/")) rel += "index.html";
  const file = join(dist, rel);
  if (!file.startsWith(dist) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end("not found");
    return;
  }
  res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const ORIGIN = `http://localhost:${server.address().port}`;
const BASE = `${ORIGIN}${SUBPATH}`;

// Linux: a throw-away HOME and XDG folders, so the browser writes nothing into the real ~/.config or ~/.cache.
const browserHome = process.platform === "linux" ? mkdtempSync(join(tmpdir(), "dopadam-ios-e2e-home-")) : null;
const browser = await chromium.launch({
  channel: process.env.DOPADAM_E2E_CHANNEL ?? "chromium",
  headless: true,
  ...(browserHome && {
    env: {
      PATH: process.env.PATH,
      LANG: "C.UTF-8",
      HOME: browserHome,
      XDG_CONFIG_HOME: join(browserHome, ".config"),
      XDG_CACHE_HOME: join(browserHome, ".cache"),
      XDG_DATA_HOME: join(browserHome, ".local/share"),
    },
  }),
});

const problems = []; // console errors and page errors of every page
let failures = 0;
let passed = 0;
// DOPADAM_E2E_ONLY=<regex>: only the tests whose name matches, so parts of the suite can run side by side.
const only = process.env.DOPADAM_E2E_ONLY ? new RegExp(process.env.DOPADAM_E2E_ONLY) : null;
async function test(name, fn) {
  if (only && !only.test(name)) return;
  try {
    await fn();
    passed++;
    console.log(`  ok    ${name}`);
  } catch (err) {
    failures++;
    console.log(`  FAIL  ${name}\n        ${String(err?.stack ?? err).split("\n").slice(0, 6).join("\n        ")}`);
  }
}

async function newContext(extra = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    hasTouch: true,
    isMobile: true,
    userAgent: SAFARI_UA,
    locale: "vi-VN",
    timezoneId: "Asia/Ho_Chi_Minh",
    ...extra,
  });
  ctx.on("page", (page) => {
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("console", (m) => m.type() === "error" && problems.push(`console: ${m.text()}`));
  });
  return ctx;
}

/** Screenshot of the moment, without waiting (the page clock may be faked). */
const shot0 = (page, name) => page.screenshot({ path: join(SHOTS, name) });

/** Screenshot after the short fade-in of a screen has finished. */
async function shot(page, name, fullPage = false) {
  await page.waitForTimeout(350);
  await page.screenshot({ path: join(SHOTS, name), fullPage });
}

const readState = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), STORAGE_KEY);
const writeState = (page, state) => page.evaluate(([k, v]) => localStorage.setItem(k, JSON.stringify(v)), [STORAGE_KEY, state]);
const warnUrl = (app, n = Date.now()) => `${BASE}#/warn?app=${encodeURIComponent(app)}&t=${n}`;

/** Opens the page in a context with the stored state replaced by `state` (partial states are repaired by the page). */
async function openWith(ctx, state, hash = "") {
  const page = await ctx.newPage();
  await page.goto(BASE);
  await writeState(page, state);
  await page.goto(BASE + hash);
  await page.reload();
  return page;
}

async function waitUnlocked(page) {
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent === "Vào");
    return !!b && !b.disabled;
  }, null, { timeout: 40_000 });
}
const enterButton = (page) => page.locator("button.enter");
const metaLine = (page) => page.locator(".meta").textContent();

function sampleEvents(now) {
  const events = [];
  const apps = ["Instagram", "TikTok", "Một ứng dụng có tên rất dài để thử xuống dòng trên màn hình hẹp 320px"];
  for (let i = 0; i < 60; i++) {
    const shownAt = now - (i % 14) * 86_400_000 - (i % 5) * 3_600_000 - i * 60_000;
    events.push({
      id: `s${i}`,
      object: apps[i % 3],
      tag: "entertainment",
      url: "app:x",
      level: 0,
      lockSeconds: 5,
      n: 0,
      shownAt,
      studyLabel: null,
      decision: i % 3 === 0 ? "enter" : "exit",
      decidedAt: shownAt + 9000,
      allowMinutes: i % 3 === 0 ? 15 : null,
      activity: null,
      activityMinutes: null,
    });
  }
  return events;
}

try {
  // ---- The warning -------------------------------------------------------------------------------------------
  const ctxA = await newContext();
  const requestsOfA = [];
  ctxA.on("request", (r) => requestsOfA.push(r.url()));
  let page;

  await test("first warning: level 0, 5 s lock, Vào does nothing while locked", async () => {
    page = await ctxA.newPage();
    await page.goto(warnUrl("Instagram"));
    await page.locator("h1.question").waitFor();
    assert.equal(await page.locator("h1.question").textContent(), "Bạn mở Instagram để làm gì?");
    assert.equal(await metaLine(page), "Lần thứ 1 trong 60 phút qua, nút Vào khóa 5 giây");
    assert.equal(await page.locator(".exit").textContent(), "Thoát");
    assert.equal(await page.locator(".btn-link").textContent(), "Làm việc khác thay vì vào");
    assert.match(await enterButton(page).textContent(), /^Vào \([1-5]\)$/);
    assert.equal(await enterButton(page).isDisabled(), true);
    // A tap and a scripted click while locked: nothing opens.
    await enterButton(page).tap({ force: true }).catch(() => undefined);
    await page.evaluate(() => document.querySelector("button.enter").click());
    assert.equal(await page.locator(".allow-buttons").isVisible(), false);
    assert.match(await page.locator(".footer").textContent(), /Hôm nay: 0 \/ 90 phút giải trí/);
    assert.match(await page.locator(".footer").textContent(), /Tính theo số phút đã cho vào/);
    await shot(page, "warn-locked.png");
  });

  await test("Vào never answers the keyboard, only a tap", async () => {
    await waitUnlocked(page);
    assert.equal(await enterButton(page).textContent(), "Vào");
    assert.equal(await enterButton(page).getAttribute("tabindex"), "-1");
    // Scripted click (no real pointer): ignored.
    await page.evaluate(() => document.querySelector("button.enter").click());
    assert.equal(await page.locator(".allow-buttons").isVisible(), false);
    // Keyboard activation (detail 0): ignored.
    await enterButton(page).focus();
    await page.evaluate(() => {
      const b = document.querySelector("button.enter");
      b.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
    });
    assert.equal(await page.locator(".allow-buttons").isVisible(), false);
  });

  await test("a tap on Vào shows the minute options; choosing one gives exactly the shortcuts:// link", async () => {
    await enterButton(page).tap();
    await page.locator(".allow-buttons").waitFor({ state: "visible" });
    const options = await page.locator(".allow-buttons button").allTextContents();
    assert.deepEqual(options, ["5 phút", "15 phút", "30 phút"]);
    await shot(page, "warn-options.png");
    // The option buttons only react to a tap too.
    await page.evaluate(() => document.querySelectorAll(".allow-buttons button")[1].click());
    assert.equal(await page.locator("#enter-link").count(), 0);
    await page.locator(".allow-buttons button", { hasText: "15 phút" }).tap();
    const link = page.locator("a.big-link");
    await link.waitFor();
    assert.equal(await link.getAttribute("href"), "shortcuts://run-shortcut?name=DopaDam%20V%C3%A0o&input=text&text=Instagram%7C15");
    assert.equal(await link.evaluate((a) => a.tagName), "A");
    assert.match(await page.locator("body").textContent(), /Nếu không có gì xảy ra: mở lại Instagram; lần mở kế tiếp sẽ hỏi lại\./);
    await shot(page, "warn-enter-done.png");
    const state = await readState(page);
    const event = state.events[0];
    assert.equal(event.decision, "enter");
    assert.equal(event.allowMinutes, 15);
    assert.equal(Object.values(state.usage)[0].entertainment, 900);
    assert.equal(state.allowWindows.length, 1);
  });

  await test("reloading after Vào shows the same link and counts nothing twice", async () => {
    await page.reload();
    await page.locator("a.big-link").waitFor();
    assert.equal(await page.locator("a.big-link").getAttribute("href"), "shortcuts://run-shortcut?name=DopaDam%20V%C3%A0o&input=text&text=Instagram%7C15");
    const state = await readState(page);
    assert.equal(state.events.length, 1);
    assert.equal(Object.values(state.usage)[0].entertainment, 900);
  });

  await test("an app name with Vietnamese letters and symbols goes through the link intact", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    const app = "Zalo Việt & Bạn+ #1";
    await p.goto(warnUrl(app));
    await p.locator("h1.question").waitFor();
    assert.equal(await p.locator("h1.question .app-name").textContent(), app);
    await waitUnlocked(p);
    await enterButton(p).tap();
    await p.locator(".allow-buttons button", { hasText: /^5 phút$/ }).tap();
    const href = await p.locator("a.big-link").getAttribute("href");
    assert.equal(href, `shortcuts://run-shortcut?name=DopaDam%20V%C3%A0o&input=text&text=${encodeURIComponent(app + "|5")}`);
    await ctx.close();
  });

  await test("Thoát records an exit and shows the way home", async () => {
    await page.goto(warnUrl("Zalo"));
    await page.locator("h1.question").waitFor();
    assert.equal(await metaLine(page), "Lần thứ 2 trong 60 phút qua, nút Vào khóa 10 giây");
    await page.locator(".exit").tap();
    await page.locator("#done-title").waitFor();
    assert.equal(await page.locator("#done-title").textContent(), "Đã thoát.");
    const link = page.locator("a.big-link");
    assert.equal(await link.getAttribute("href"), "shortcuts://run-shortcut?name=DopaDam%20Tho%C3%A1t");
    assert.equal(await link.textContent(), "Về màn hình chính");
    assert.match(await page.locator("body").textContent(), /Hoặc vuốt lên để về màn hình chính\./);
    await shot(page, "warn-exit-done.png");
    const state = await readState(page);
    assert.equal(state.events.filter((e) => e.decision === "exit").length, 1);
    assert.equal(state.events.find((e) => e.object === "Zalo").decision, "exit");
  });

  await test("the third warning in the hour has the level 1 lock, the fourth level 2", async () => {
    await page.goto(warnUrl("Reddit"));
    await page.locator("h1.question").waitFor();
    assert.equal(await metaLine(page), "Lần thứ 3 trong 60 phút qua, nút Vào khóa 10 giây");
    await page.goto(warnUrl("Reddit"));
    await page.locator("h1.question").waitFor();
    assert.equal(await metaLine(page), "Lần thứ 4 trong 60 phút qua, nút Vào khóa 20 giây");
    assert.match(await enterButton(page).textContent(), /^Vào \((1\d|20)\)$/);
  });

  await test("the Làm việc khác path records the activity, runs a timer and ends as Đã thoát", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(warnUrl("TikTok"));
    await p.locator(".btn-link").tap();
    await p.locator("#start-activity").waitFor();
    // Without a chosen activity nothing starts.
    await p.locator("#start-activity").tap();
    assert.equal((await readState(p)).events[0].decision, null);
    await p.locator("button[role=radio]", { hasText: "Hít đất" }).tap();
    await p.locator("#activity-minutes").selectOption("2");
    await p.locator("#start-activity").tap();
    await p.locator(".clock").waitFor();
    assert.match(await p.locator(".clock").textContent(), /^[0-2]:\d\d$/);
    const e = (await readState(p)).events[0];
    assert.deepEqual([e.decision, e.activity, e.activityMinutes], ["alternative", "Hít đất", 2]);
    // Finish the activity: move its end into the past, then reload.
    const state = await readState(p);
    state.events[0].decidedAt -= 3 * 60_000;
    await writeState(p, state);
    await p.reload();
    await p.locator("#home-link").waitFor();
    assert.equal(await p.locator("#done-title").textContent(), "Đã thoát.");
    assert.equal(await p.locator("#home-link").getAttribute("href"), "shortcuts://run-shortcut?name=DopaDam%20Tho%C3%A1t");
    await ctx.close();
  });

  await test("the page makes no request outside its own folder", async () => {
    const outside = requestsOfA.filter((u) => !u.startsWith(BASE) && !u.startsWith("data:") && !u.startsWith("blob:"));
    assert.deepEqual(outside, []);
    assert.ok(requested.every((p) => p.startsWith(SUBPATH)), requested.filter((p) => !p.startsWith(SUBPATH)).join(", "));
  });

  // ---- Study and risk hours ---------------------------------------------------------------------------------
  await test("a study session gives the 30 s lock and the study line", async () => {
    const ctx = await newContext();
    const now = Date.now();
    const p = await openWith(ctx, { study: { manual: [{ id: "m", start: now - 60_000, end: now + 25 * 60_000, label: "Ôn Hệ điều hành" }], rules: [] } }, warnUrl("Zalo").slice(BASE.length));
    await p.locator("h1.question").waitFor();
    assert.equal(await metaLine(p), "Lần thứ 1 trong 60 phút qua, nút Vào khóa 30 giây");
    assert.match(await p.locator(".chip").textContent(), /^Đang học: Ôn Hệ điều hành, còn 2[45] phút$/);
    assert.match(await enterButton(p).textContent(), /^Vào \((29|30)\)$/);
    await ctx.close();
  });

  await test("in a study session only the short options are offered", async () => {
    const ctx = await newContext();
    const now = Date.now();
    const p = await openWith(
      ctx,
      {
        settings: { lockSeconds: [5, 10, 20, 1], budgetMinutes: 90, allowOptionsNormal: [5, 15, 30], allowOptionsRestricted: [5, 10] },
        study: { manual: [{ id: "m", start: now - 60_000, end: now + 25 * 60_000, label: "Học" }], rules: [] },
      },
      warnUrl("Zalo").slice(BASE.length),
    );
    await waitUnlocked(p);
    await enterButton(p).tap();
    assert.deepEqual(await p.locator(".allow-buttons button").allTextContents(), ["5 phút", "10 phút"]);
    await ctx.close();
  });

  await test("a risk window covering now raises the level and shows the line", async () => {
    const ctx = await newContext();
    const p = await openWith(
      ctx,
      { riskWindows: [{ id: "r1", days: [1, 2, 3, 4, 5, 6, 7], start: "00:00", end: "23:59" }] },
      warnUrl("Zalo").slice(BASE.length),
    );
    await p.locator("h1.question").waitFor();
    assert.equal(await metaLine(p), "Lần thứ 1 trong 60 phút qua, nút Vào khóa 10 giây");
    assert.equal(
      await p.locator(".screen p.muted", { hasText: "khung giờ bạn hay mở" }).textContent(),
      "Đây là khung giờ bạn hay mở giải trí nên thời gian chờ dài hơn một cấp.",
    );
    await ctx.close();
  });

  await test("with the daily budget granted there is no Vào any more", async () => {
    const ctx = await newContext();
    const p = await openWith(ctx, { settings: { lockSeconds: [5, 10, 20, 30], budgetMinutes: 30, allowOptionsNormal: [5, 15, 30], allowOptionsRestricted: [5, 10] } }, "");
    await p.goto(warnUrl("Zalo"));
    await waitUnlocked(p);
    await enterButton(p).tap();
    await p.locator(".allow-buttons button", { hasText: "30 phút" }).tap();
    await p.locator("a.big-link").waitFor();
    await p.goto(warnUrl("Zalo"));
    await p.locator("h1.question").waitFor();
    assert.equal(await metaLine(p), "Lần thứ 2 trong 60 phút qua");
    assert.match(await p.locator(".footer").textContent(), /Hôm nay: 30 \/ 30 phút giải trí/);
    assert.equal(await p.locator("button.enter").count(), 0);
    assert.match(await p.locator(".enter-area").textContent(), /mở lại lúc 4 giờ sáng/);
    await ctx.close();
  });

  // ---- Abandoned warnings ------------------------------------------------------------------------------------
  await test("a reload of an undecided warning continues the same warning", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(warnUrl("Zalo"));
    await p.locator("h1.question").waitFor();
    await p.waitForTimeout(1200);
    await p.reload();
    await p.locator("h1.question").waitFor();
    assert.equal(await metaLine(p), "Lần thứ 1 trong 60 phút qua, nút Vào khóa 5 giây");
    assert.equal((await readState(p)).events.length, 1);
    // The visible time survives the reload: the countdown did not start again from 5.
    assert.match(await enterButton(p).textContent(), /^Vào \([1-4]\)$/);
    await ctx.close();
  });

  await test("leaving a warning undecided and coming back later records it as Thoát", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(warnUrl("Zalo"));
    await p.locator("h1.question").waitFor();
    // The tab goes to the background (as when the user switches apps).
    await p.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    let state = await readState(p);
    assert.equal(state.pendingCloses.length, 1);
    assert.equal(state.events[0].decision, null);
    // The tab is left (pagehide), 20 s pass, then the same tab comes back and the page loads again.
    await p.goto("about:blank");
    const other = await ctx.newPage();
    await other.goto(BASE);
    state = await readState(other);
    state.pendingCloses[0].closedAt -= 20_000;
    state.events[0].shownAt -= 20_000;
    await writeState(other, state);
    await other.close();
    await p.goBack();
    await p.locator("h1.question").waitFor();
    state = await readState(p);
    assert.equal(state.events.length, 2);
    assert.equal(state.events[0].decision, "exit");
    assert.equal(state.events[1].decision, null);
    assert.equal(state.pendingCloses.length, 0);
    assert.equal(await metaLine(p), "Lần thứ 2 trong 60 phút qua, nút Vào khóa 10 giây");
    await ctx.close();
  });

  await test("closing the tab on a warning, then opening the page much later, counts it as Thoát", async () => {
    const ctx = await newContext();
    const a = await ctx.newPage();
    await a.goto(warnUrl("Zalo"));
    await a.locator("h1.question").waitFor();
    await a.goto("about:blank"); // pagehide
    const b = await ctx.newPage();
    await b.goto(BASE);
    let state = await readState(b);
    assert.equal(state.pendingCloses.length, 1, "the page going away is noted");
    assert.equal(state.events[0].decision, null);
    state.pendingCloses[0].closedAt -= 20_000;
    await writeState(b, state);
    await b.goto(`${BASE}#/thong-ke`);
    await b.reload();
    await b.locator("#today").waitFor();
    state = await readState(b);
    assert.equal(state.events[0].decision, "exit");
    assert.match(await b.locator("#today").textContent(), /1\s*lần cảnh báo/);
    await ctx.close();
  });

  // ---- Settings and the confirmation -------------------------------------------------------------------------
  await test("lowering a lock time asks for the 60-second confirmation; raising it does not", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.clock.install({ time: Date.now() });
    await p.goto(`${BASE}#/toi/can-tro`);
    await p.locator("#friction").waitFor();
    const level0 = p.locator("#friction input[data-level='0']");
    const level1 = p.locator("#friction input[data-level='1']");
    assert.equal(await level0.inputValue(), "5");

    // Raising: saved at once.
    await level1.fill("12");
    await p.locator("#friction button[type=submit]").tap();
    await p.waitForFunction(([k]) => JSON.parse(localStorage.getItem(k)).settings.lockSeconds[1] === 12, [STORAGE_KEY]);
    assert.equal(await p.locator(".modal").count(), 0);

    // Lowering: the confirmation, nothing changes until it is completed.
    await p.locator("#friction input[data-level='0']").fill("2");
    await p.locator("#friction button[type=submit]").tap();
    await p.locator(".modal").waitFor();
    assert.match(await p.locator(".modal").textContent(), /Chờ 60 giây/);
    assert.equal(await p.locator(".modal input").isDisabled(), true);
    assert.equal((await readState(p)).settings.lockSeconds[0], 5);
    await shot(p, "home-confirm.png");
    await p.clock.runFor(30_000);
    assert.equal(await p.locator(".modal input").isDisabled(), true, "still waiting after 30 s");
    await p.clock.runFor(31_000);
    assert.equal(await p.locator(".modal input").isDisabled(), false);
    await p.locator(".modal input").fill("tôi chọn giảm bảo vệ");
    await p.locator(".modal button", { hasText: "Xác nhận" }).tap();
    await p.waitForFunction(([k]) => JSON.parse(localStorage.getItem(k)).settings.lockSeconds[0] === 2, [STORAGE_KEY]);
    assert.equal(await p.locator(".modal").count(), 0);
    await ctx.close();
  });

  await test("cancelling the confirmation keeps the protection", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(`${BASE}#/toi/can-tro`);
    await p.locator("#friction input[data-level='2']").fill("3");
    await p.locator("#friction button[type=submit]").tap();
    await p.locator(".modal").waitFor();
    await p.locator(".modal button", { hasText: "Giữ nguyên bảo vệ" }).tap();
    assert.equal(await p.locator(".modal").count(), 0);
    assert.equal((await readState(p)).settings.lockSeconds[2], 20);
    assert.equal(await p.locator("#friction input[data-level='2']").inputValue(), "20");
    await ctx.close();
  });

  await test("study session: settings and the log are locked, ending early needs the confirmation", async () => {
    const ctx = await newContext();
    const now = Date.now();
    const p = await openWith(ctx, { study: { manual: [{ id: "m", start: now - 60_000, end: now + 25 * 60_000, label: "Học" }], rules: [] }, riskWindows: [{ id: "r", days: [1], start: "20:00", end: "22:00" }] }, "#/toi/can-tro");
    await p.locator("#friction").waitFor();
    assert.equal(await p.locator("#friction input[data-level='0']").isDisabled(), true);
    await p.goto(`${BASE}#/toi/nhat-ky`);
    assert.equal(await p.locator("#clear-log").isDisabled(), true);
    await p.goto(`${BASE}#/canh-giu`);
    assert.equal(await p.locator("#risk-list button").isDisabled(), true);
    await p.locator(".tabbar a[data-tab=focus]").tap();
    await p.locator("#study-stop").tap();
    await p.locator(".modal").waitFor();
    assert.match(await p.locator(".modal").textContent(), /Kết thúc giờ học/);
    await ctx.close();
  });

  await test("starting a study session and a weekly rule from the focus tab", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(`${BASE}#/tap-trung`);
    assert.equal(await p.locator("#focus-clock").textContent(), "25:00");
    await p.locator("#study-buttons button", { hasText: "90 phút" }).tap();
    assert.equal(await p.locator("#focus-clock").textContent(), "90:00");
    await p.locator("#study-buttons button", { hasText: "25 phút" }).tap();
    await p.locator("#study-label").fill("Ôn thi");
    await shot(p, "focus.png", true);
    await p.locator("#study-start").tap();
    await p.locator("#study-stop").waitFor();
    assert.match(await p.locator("#study-status").textContent(), /^Đang học: Ôn thi \(bật tay\), đến \d\d:\d\d\.$/);
    assert.match(await p.locator("#focus-clock").textContent(), /^2[45]:\d\d$/);
    await shot(p, "focus-running.png");
    await p.locator("#add-rule button[type=submit]").tap();
    await p.waitForFunction(([k]) => JSON.parse(localStorage.getItem(k)).study.rules.length === 1, [STORAGE_KEY]);
    assert.match(await p.locator("#study-rules").textContent(), /19:30–22:00/);
    await p.locator("#study-rules button", { hasText: "Xóa" }).tap();
    // Studying now: deleting a rule is a weakening change and is locked.
    await p.locator("#error").waitFor();
    assert.equal((await readState(p)).study.rules.length, 1);
    await ctx.close();
  });

  await test("a refused form keeps what was typed; the error goes away with a tap", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(`${BASE}#/toi/can-tro`);
    await p.locator("#budget-input").fill("30");
    await p.locator("#options-normal").fill("5; 10, 20p");
    await p.locator("#friction button[type=submit]").tap();
    await p.locator("#error").waitFor();
    assert.equal(await p.locator("#budget-input").inputValue(), "30");
    assert.equal(await p.locator("#options-normal").inputValue(), "5; 10, 20p");
    await p.locator("#error").tap();
    assert.equal(await p.locator("#error").count(), 0);
    assert.equal(await p.locator("#budget-input").inputValue(), "30");
    await p.locator("#options-normal").fill("5, 10");
    await p.locator("#friction button[type=submit]").tap();
    await p.waitForFunction(([k]) => JSON.parse(localStorage.getItem(k)).settings.budgetMinutes === 30, [STORAGE_KEY]);
    await ctx.close();
  });

  await test("starting a session does not wipe a half-filled weekly rule", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(`${BASE}#/tap-trung`);
    await p.locator("#rule-label").fill("Ôn thi");
    await p.locator("#add-rule .weekdays input").first().uncheck();
    await p.locator("#study-start").tap();
    await p.locator("#study-stop").waitFor();
    assert.equal(await p.locator("#rule-label").inputValue(), "Ôn thi");
    assert.equal(await p.locator("#add-rule .weekdays input").first().isChecked(), false);
    await p.locator("#add-rule button[type=submit]").tap();
    await p.waitForFunction(([k]) => JSON.parse(localStorage.getItem(k)).study.rules.length === 1, [STORAGE_KEY]);
    assert.equal(await p.locator("#rule-label").inputValue(), "", "saved: the form starts afresh");
    await ctx.close();
  });

  await test("study ends while a weekly rule is being typed: the clock card changes, the form stays", async () => {
    const ctx = await newContext();
    const now = Date.now();
    const p = await openWith(ctx, { study: { manual: [{ id: "m", start: now - 60_000, end: now + 6000, label: "Học" }], rules: [] } }, "#/tap-trung");
    await p.locator("#study-stop").waitFor();
    await p.locator("#rule-label").fill("Ôn thi");
    await p.locator("#study-start").waitFor({ timeout: 10_000 });
    assert.equal(await p.locator("#study-stop").count(), 0);
    assert.equal(await p.locator("#rule-label").inputValue(), "Ôn thi");
    await ctx.close();
  });

  await test("a day over the budget breaks the streak although the dam was never opened that day", async () => {
    const ctx = await newContext();
    const p = await openWith(ctx, { settings: { lockSeconds: [0, 0, 0, 0], budgetMinutes: 5 } });
    const day = 86_400_000;
    await p.evaluate((d) => localStorage.setItem("dopadam-ios:energy", JSON.stringify({ first: new Date(Date.now() - 5 * d).toISOString().slice(0, 10), days: {}, over: [] })), day);
    // More than the budget can only come from a day on which the budget was lowered.
    const state = await readState(p);
    state.usage[new Date(Date.now() - new Date().getTimezoneOffset() * 60_000 - 4 * 3_600_000).toISOString().slice(0, 10)] = { entertainment: 15 * 60 };
    await writeState(p, state);
    await p.goto(warnUrl("TikTok"));
    await p.locator(".exit").waitFor();
    await p.locator(".exit").tap();
    await p.locator("#home-link").waitFor();
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem("dopadam-ios:energy")).over.length), 1);
    await ctx.close();
  });

  await test("a question another tab closed is asked again, not left with dead buttons", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(warnUrl("TikTok"));
    await p.locator(".exit").waitFor();
    await p.evaluate(([k]) => {
      const s = JSON.parse(localStorage.getItem(k));
      s.events[0].decision = "exit";
      s.events[0].decidedAt = Date.now();
      localStorage.setItem(k, JSON.stringify(s));
      document.dispatchEvent(new Event("visibilitychange"));
    }, [STORAGE_KEY]);
    await p.getByText("Lần thứ 2 trong 60 phút qua").waitFor();
    await p.locator(".btn-link").focus();
    await p.keyboard.press("Enter");
    await p.locator("#start-activity").waitFor();
    await p.locator(".activities button").first().tap();
    await p.locator("#start-activity").tap();
    await p.locator(".clock").waitFor();
    await ctx.close();
  });

  // ---- Home with data ----------------------------------------------------------------------------------------
  const dataCtx = await newContext();
  const now = Date.now();
  const rich = {
    events: sampleEvents(now),
    riskWindows: [{ id: "r1", days: [1, 2, 3, 4, 5], start: "22:00", end: "00:00" }],
    study: { manual: [], rules: [{ id: "u1", days: [1, 2, 3, 4, 5], start: "19:30", end: "22:00", label: "Ôn thi", exceptions: [] }] },
    allowWindows: [{ object: "Instagram", expiresAt: now + 10 * 60_000, headsUpSent: false }],
  };

  const goTab = async (p, hash) => {
    await p.goto(BASE + hash);
    await p.locator(".tabbar").waitFor();
  };
  const HASHES = ["#/", "#/canh-giu", "#/tap-trung", "#/thong-ke", "#/toi", "#/toi/can-tro", "#/toi/nhat-ky", "#/toi/cai-dat-may", "#/toi/gioi-thieu"];

  await test("tabs: the dam, what is guarded, statistics and the install note each have their place", async () => {
    const p = await openWith(dataCtx, rich);
    await p.locator("#today-status").waitFor();
    assert.match(await p.locator("#today-status").textContent(), /^Hôm nay \d+ \/ 90 phút$/);
    assert.match(await p.locator("#energy-today").textContent(), /kWh/);
    assert.match(await p.locator("#streak").textContent(), /ngày/);
    assert.match(await p.locator("#running").textContent(), /Instagram/);
    assert.equal(await p.locator("#friction, #risk, #weekly, #gate").count(), 0, "nothing else on the first tab");
    await shot(p, "tab-dam.png");
    await goTab(p, "#/canh-giu");
    assert.match(await p.locator("#risk-list").textContent(), /22:00–24:00 · thứ 2 đến thứ 6/);
    assert.match(await p.locator("#risk-suggestion-text").textContent(), /Hay mở nhất:|Chưa có khung giờ nào nổi bật/);
    await shot(p, "tab-guard.png", true);
    await goTab(p, "#/thong-ke");
    assert.match(await p.locator("#apps").textContent(), /Instagram/);
    assert.match(await p.locator("#apps").textContent(), /đã cho vào đến \d\d:\d\d/);
    assert.match(await p.locator("#progress").textContent(), /Tiến bộ tuần này/);
    assert.match(await p.locator("#today").textContent(), /Tính theo số phút đã cho vào/);
    assert.equal(await p.locator("#heatmap .heat-cell").count(), 7 * 24);
    assert.ok((await p.locator("#heatmap .heat-cell[data-shade='4']").count()) >= 1);
    await shot(p, "tab-stats.png", true);
    await goTab(p, "#/toi/cai-dat-may");
    assert.equal(await p.locator("#base-url").textContent(), BASE);
    assert.match(await p.locator("#install").textContent(), /HUONG-DAN\.md/);
    await shot(p, "me-install.png");
  });

  await test("tabs: every tab and sub-screen is reachable by tapping, with back buttons", async () => {
    const ctx = await newContext();
    const p = await openWith(ctx, rich);
    for (const [tab, title] of [["guard", "Canh giữ"], ["focus", "Tập trung"], ["stats", "Thống kê"], ["me", "Tôi"]]) {
      await p.locator(`.tabbar a[data-tab=${tab}]`).tap();
      await p.locator(".page-header h1", { hasText: title }).waitFor();
      assert.equal(await p.locator(`.tabbar a[data-tab=${tab}]`).getAttribute("aria-current"), "page");
      assert.equal(await p.locator(".tabbar a[aria-current]").count(), 1);
    }
    await shot(p, "tab-me.png");
    for (const [page, id] of [["can-tro", "#friction"], ["nhat-ky", "#log"], ["cai-dat-may", "#install"], ["gioi-thieu", "#about"]]) {
      await p.locator(`.menu a[data-page=${page}]`).tap();
      await p.locator(id).waitFor();
      if (page === "can-tro") await shot(p, "me-friction.png", true);
      await p.locator("a.back").tap();
      await p.locator(".menu").waitFor();
    }
    await p.locator(".tabbar a[data-tab=dam]").tap();
    await p.locator("#today-status").waitFor();
    assert.equal(await p.locator("canvas.scene").count(), 1);
    await ctx.close();
  });

  await test("canh giữ: removing a risk window goes through the confirmation", async () => {
    const p = dataCtx.pages().at(-1);
    await goTab(p, "#/canh-giu");
    await p.locator("#risk-list button", { hasText: "Gỡ" }).tap();
    await p.locator(".modal").waitFor();
    assert.match(await p.locator(".modal").textContent(), /Gỡ khung giờ nguy cơ 22:00–24:00/);
    assert.equal((await readState(p)).riskWindows.length, 1);
    await p.locator(".modal button", { hasText: "Giữ nguyên bảo vệ" }).tap();
    assert.equal((await readState(p)).riskWindows.length, 1);
  });

  await test("nhật ký: clearing the log goes through the confirmation", async () => {
    const p = dataCtx.pages().at(-1);
    await goTab(p, "#/toi/nhat-ky");
    await p.locator("#clear-log").tap();
    await p.locator(".modal").waitFor();
    assert.equal((await readState(p)).events.length, 60);
    await p.locator(".modal button", { hasText: "Giữ nguyên bảo vệ" }).tap();
  });

  // ---- The wall ------------------------------------------------------------------------------------------------
  await test("Thoát is usable within 100 ms of opening the warning, while the wall is still falling", async () => {
    const ctx = await newContext();
    await ctx.addInitScript(() => {
      new MutationObserver((_, observer) => {
        const b = document.querySelector(".exit");
        if (!b) return;
        observer.disconnect();
        const shownAt = performance.now();
        const r = b.getBoundingClientRect();
        window.__exit = {
          delay: performance.now() - shownAt,
          onTop: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b,
          disabled: b.disabled,
          wall: document.querySelector(".wall-canvas")?.dataset.state,
          top: r.top,
        };
      }).observe(document, { childList: true, subtree: true });
    });
    const p = await ctx.newPage();
    await p.goto(warnUrl("Zalo"), { waitUntil: "commit" });
    await p.waitForFunction(() => window.__exit);
    const found = await p.evaluate(() => window.__exit);
    assert.ok(found.onTop && !found.disabled && found.delay < 100, JSON.stringify(found));
    assert.equal(found.wall, "falling");
    await p.waitForTimeout(450);
    await shot0(p, "warn-falling.png");
    await p.waitForFunction(() => document.querySelector(".wall-canvas").dataset.state === "standing", null, { timeout: 4000 });
    assert.equal(await p.locator(".exit").evaluate((b) => b.getBoundingClientRect().top), found.top, "Thoát never moves");
    assert.match(await p.locator(".breath").textContent(), /^(Hít vào|Thở ra)…$/);
    await p.locator(".exit").tap();
    await p.waitForFunction(() => document.querySelector(".wall-canvas")?.dataset.state === "lifting", null, { polling: 20 });
    assert.equal((await readState(p)).events[0].decision, "exit", "recorded before the wall has gone");
    await p.locator("#done-title").waitFor();
    await ctx.close();
  });

  await test("Vào opens the gate, and when the time is over on the open page the dam bursts", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.clock.install({ time: Date.now() });
    await p.goto(warnUrl("Zalo"));
    await p.clock.runFor(6000);
    await waitUnlocked(p);
    await enterButton(p).tap();
    await shot0(p, "warn-options-standing.png");
    await p.locator(".allow-buttons button", { hasText: /^5 phút$/ }).tap();
    assert.equal(await p.locator(".wall-canvas").getAttribute("data-state"), "opening");
    await p.clock.runFor(700);
    await p.locator("a.big-link").waitFor();
    assert.equal(await p.locator(".wall-canvas").getAttribute("data-state"), "open");
    await p.clock.runFor(5 * 60_000);
    await p.waitForFunction(() => document.querySelector(".wall-canvas")?.dataset.state !== "open");
    await p.clock.runFor(2000);
    await p.locator("#burst-line").waitFor();
    assert.equal(await p.locator("#done-title").textContent(), "Vỡ đập! Hết giờ rồi.");
    assert.equal(await p.locator(".wall-canvas").getAttribute("data-state"), "burst");
    assert.equal(await p.locator("#enter-link").count(), 0);
    await shot0(p, "warn-burst.png");
    await ctx.close();
  });

  await test("reduced motion: the wall and its exits are at their final state at once", async () => {
    const ctx = await newContext({ reducedMotion: "reduce" });
    const p = await ctx.newPage();
    await p.goto(warnUrl("Zalo"));
    await p.locator(".wall-canvas").waitFor();
    assert.equal(await p.locator(".wall-canvas").getAttribute("data-state"), "standing");
    await p.locator(".exit").tap();
    await p.locator("#done-title").waitFor({ timeout: 300 });
    await p.goto(BASE);
    await p.locator("canvas.scene").waitFor();
    await ctx.close();
  });

  // ---- The drag back from the left edge ------------------------------------------------------------------------
  /** A sub-screen of "Tôi" opened by tapping, with real touch input; `standalone` as if added to the home screen. */
  async function subScreen({ standalone = true, extra = {} } = {}) {
    const ctx = await newContext(extra);
    if (standalone) await ctx.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
    const p = await openWith(ctx, {}, "#/toi");
    await p.locator(".menu a[data-page=gioi-thieu]").tap();
    await p.locator("#about").waitFor();
    await p.waitForTimeout(400);
    const cdp = await ctx.newCDPSession(p);
    const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
    /** Moves slowly, so the release is judged by the distance alone. */
    const drag = async (from, to, y = 500, endY = y) => {
      await touch("touchStart", from, y);
      for (let i = 1; i <= 8; i++) {
        await p.waitForTimeout(40);
        await touch("touchMove", from + ((to - from) * i) / 8, y + ((endY - y) * i) / 8);
      }
      await p.waitForTimeout(150);
      await touch("touchMove", to, endY);
    };
    const look = () =>
      p.evaluate(() => {
        const main = document.querySelector("main.page:not(.underlay)");
        const m = new DOMMatrix(getComputedStyle(main).transform);
        const behind = document.querySelector(".underlay");
        return {
          x: Math.round(m.m41),
          scale: m.a,
          opacity: Number(main.style.opacity || 1),
          blur: Number(/blur\(([\d.]+)px\)/.exec(main.style.filter)?.[1] ?? 0),
          under: !!behind?.querySelector(".menu"),
          behind: behind ? [Number(behind.style.opacity), getComputedStyle(behind).filter] : null,
        };
      });
    return { ctx, p, drag, release: () => touch("touchEnd"), look };
  }

  await test("back drag: the screen shrinks in place over the previous one and goes back past 35 %", async () => {
    const s = await subScreen();
    await s.drag(8, 208);
    const mid = await s.look();
    assert.ok(mid.under, "the list shows behind");
    assert.ok(mid.scale < 0.92 && mid.scale > 0.84 && mid.opacity < 0.8 && mid.blur > 3 && mid.blur <= 10, JSON.stringify(mid));
    assert.ok(mid.behind[0] > 0.7 && mid.behind[1] === "none", "the list behind stays sharp");
    assert.ok(mid.x > 5 && mid.x < 30, `shrinks in place, leaning towards the finger: ${mid.x}`);
    await shot0(s.p, "swipe-back.png");
    await s.release();
    await s.p.locator("#about").waitFor({ state: "detached" });
    assert.equal(await s.p.evaluate(() => location.hash), "#/toi");
    assert.equal(await s.p.locator(".underlay").count(), 0);
    assert.equal(await s.p.locator(".menu").count(), 1);
    await s.ctx.close();
  });

  await test("what is typed but not saved survives the regular refresh, and leaving cancels an open confirmation", async () => {
    const ctx = await newContext();
    const p = await openWith(ctx, {}, "#/toi/can-tro");
    const budget = p.getByLabel("Ngân sách mỗi ngày", { exact: false });
    await budget.fill("30");
    await budget.blur();
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    assert.equal(await budget.inputValue(), "30");
    await p.goto(`${BASE}#/toi/nhat-ky`);
    await p.getByRole("button", { name: "Xóa nhật ký" }).tap();
    await p.locator(".modal").waitFor();
    await p.evaluate(() => (location.hash = "#/toi"));
    await p.locator(".modal").waitFor({ state: "detached" });
    await ctx.close();
  });

  await test("back drag: released early it springs home; a vertical swipe and a browser tab are left alone", async () => {
    const s = await subScreen();
    await s.drag(8, 90);
    assert.ok((await s.look()).under);
    await s.release();
    await s.p.waitForTimeout(400);
    assert.deepEqual(await s.look(), { x: 0, scale: 1, opacity: 1, blur: 0, under: false, behind: null });
    assert.equal(await s.p.locator("#about").count(), 1);
    // Mostly vertical from the edge, and a horizontal one from the middle.
    for (const [from, to, y, endY] of [[8, 30, 600, 300], [120, 330, 500, 500]]) {
      await s.drag(from, to, y, endY);
      assert.equal((await s.look()).under, false);
      await s.release();
    }
    assert.equal(await s.p.locator("#about").count(), 1);
    await s.ctx.close();
    const inBrowser = await subScreen({ standalone: false });
    await inBrowser.drag(8, 250);
    assert.equal((await inBrowser.look()).under, false, "the browser's own gesture is not touched");
    await inBrowser.release();
    await inBrowser.ctx.close();
  });

  await test("back drag with reduced motion: only the opacity changes, and it still goes back", async () => {
    const s = await subScreen({ extra: { reducedMotion: "reduce" } });
    await s.drag(8, 250);
    const mid = await s.look();
    assert.ok(mid.under && mid.scale === 1 && mid.x === 0 && mid.blur === 0 && mid.opacity < 0.6, JSON.stringify(mid));
    await s.release();
    await s.p.locator("#about").waitFor({ state: "detached" });
    assert.equal(await s.p.evaluate(() => location.hash), "#/toi");
    await s.ctx.close();
  });

  await test("back drag works from the right edge too, and the back button plays the same way out", async () => {
    const s = await subScreen();
    await s.drag(382, 182);
    const mid = await s.look();
    assert.ok(mid.under && mid.x < -5 && mid.x > -30 && mid.scale < 0.92 && mid.blur > 3, JSON.stringify(mid));
    await s.release();
    await s.p.locator("#about").waitFor({ state: "detached" });
    await s.p.locator(".menu a[data-page=gioi-thieu]").tap();
    await s.p.locator("#about").waitFor();
    await s.p.waitForTimeout(400);
    await s.p.locator("a.back").tap();
    await s.p.waitForTimeout(100);
    const going = await s.look();
    assert.ok(going.under && going.behind[1] === "none", JSON.stringify(going));
    await shot0(s.p, "back-button.png");
    await s.p.locator("#about").waitFor({ state: "detached" });
    assert.equal(await s.p.evaluate(() => location.hash), "#/toi");
    assert.equal(await s.p.locator(".underlay").count(), 0);
    await s.ctx.close();
  });

  // ---- Layout ------------------------------------------------------------------------------------------------
  for (const width of [320, 390]) {
    await test(`no horizontal overflow at ${width} px on every tab and on the warning`, async () => {
      const ctx = await newContext({ viewport: { width, height: 700 } });
      const p = await openWith(ctx, rich);
      const check = (where) =>
        p.evaluate(() => ({
          doc: document.documentElement.scrollWidth,
          body: document.body.scrollWidth,
          client: document.documentElement.clientWidth,
          wide: [...document.querySelectorAll("body *")]
            .filter((e) => !e.closest("svg") && e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5)
            .map((e) => e.tagName + "." + e.className)
            .slice(0, 5),
        })).then((r) => {
          assert.ok(r.doc <= r.client && r.body <= r.client, `${where} at ${width}: ${JSON.stringify(r)}`);
          assert.deepEqual(r.wide, [], `${where} at ${width}`);
        });
      for (const hash of HASHES) {
        await goTab(p, hash);
        await check(hash);
        if (width === 320) await shot(p, `narrow-${hash.replace(/[#/]+/g, "-") || "dam"}.png`);
      }
      const longApp = rich.events[2].object;
      await p.goto(warnUrl(longApp));
      await p.locator("h1.question").waitFor();
      await check("warning");
      // Also with the minute options and after the choice.
      await waitUnlocked(p);
      await enterButton(p).tap();
      await check("warning options");
      await p.locator(".allow-buttons button").first().tap();
      await p.locator("a.big-link").waitFor();
      await check("warning result");
      if (width === 320) await shot(p, "warn-enter-done-320.png");
      await ctx.close();
    });
  }

  await test("tap targets are at least 44 px and fields at least 16 px", async () => {
    const ctx = await newContext();
    const p = await openWith(ctx, rich);
    for (const hash of HASHES) {
      await goTab(p, hash);
      const small = await p.evaluate(() =>
        [...document.querySelectorAll("button, a.big-link, a.btn-link, a.btn-secondary, .tabbar a, .menu a, a.back, input:not([type=checkbox]), select")]
          .filter((e) => e.getBoundingClientRect().height > 0)
          .map((e) => ({ tag: e.tagName, text: (e.textContent || e.id || e.type).slice(0, 20), h: e.getBoundingClientRect().height, font: parseFloat(getComputedStyle(e).fontSize) }))
          .filter((e) => e.h < 43.5 || (["INPUT", "SELECT"].includes(e.tag) && e.font < 16)),
      );
      assert.deepEqual(small, [], hash);
    }
    await ctx.close();
  });

  // ---- Offline -----------------------------------------------------------------------------------------------
  await test("the app shell loads with the network disabled after the first visit", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(BASE);
    await p.locator("#today-status").waitFor();
    await p.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error("service worker never became ready")), 10_000))]));
    // The service worker takes control of the page on the next load.
    await p.reload();
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    const cached = await p.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).length);
    assert.ok(cached >= 10, `cached files: ${cached}`);
    await ctx.setOffline(true);
    await p.reload();
    await p.locator("#today-status").waitFor();
    await p.goto(warnUrl("Offline App"));
    await p.locator("h1.question").waitFor();
    assert.equal(await p.locator("h1.question .app-name").textContent(), "Offline App");
    // A page opened from scratch (not a reload) works offline too.
    const fresh = await ctx.newPage();
    await fresh.goto(BASE + "#/warn?app=Fresh");
    await fresh.locator("h1.question").waitFor();
    assert.equal(await fresh.locator("h1.question .app-name").textContent(), "Fresh");
    await ctx.setOffline(false);
    await ctx.close();
  });

  await test("the manifest and icons are reachable from the sub-path", async () => {
    const ctx = await newContext();
    const p = await ctx.newPage();
    await p.goto(BASE);
    const manifest = await p.evaluate(async () => (await fetch(document.querySelector("link[rel=manifest]").href)).json());
    assert.equal(manifest.start_url, "./");
    for (const icon of manifest.icons) {
      const res = await p.request.get(new URL(icon.src, BASE).href);
      assert.equal(res.status(), 200);
    }
    const touch = await p.locator("link[rel=apple-touch-icon]").getAttribute("href");
    assert.equal((await p.request.get(new URL(touch, BASE).href)).status(), 200);
    await ctx.close();
  });

  // ---- Android: the page is the gate -------------------------------------
  const ANDROID = {
    viewport: { width: 393, height: 851 },
    userAgent: "Mozilla/5.0 (Linux; Android 14; 23049PCD8G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36",
  };

  await test("Android: installable, asks before opening, and Vào leads to the app's intent link", async () => {
    const ctx = await newContext(ANDROID);
    const p = await ctx.newPage();
    await p.goto(BASE);
    const manifest = await p.evaluate(async () => (await fetch(document.querySelector("link[rel=manifest]").href)).json());
    assert.equal(manifest.display, "standalone");
    assert.ok(manifest.shortcuts.some((s) => s.url.endsWith("#/warn?app=TikTok")));
    assert.ok(!(await p.locator("body").innerText()).includes("iPhone"), "no iPhone wording on Android");
    await shot(p, "android-1-home.png");
    await p.locator('.gate-app[data-app="YouTube"]').tap();
    await p.locator(".enter:disabled").waitFor();
    await shot(p, "android-2-warning.png");
    await p.locator(".enter:not([disabled])").waitFor({ timeout: 8000 });
    await p.locator(".enter").tap();
    await p.getByRole("button", { name: "5 phút", exact: true }).tap();
    const href = await p.locator("#enter-link").getAttribute("href");
    assert.match(href, /^intent:.*package=com\.google\.android\.youtube;S\.browser_fallback_url=https/);
    await shot(p, "android-3-open.png");
    // Within the 5 minutes: the tile and the icon shortcut open directly and count nothing.
    await p.goto(BASE);
    assert.match(await p.locator('.gate-app[data-app="YouTube"]').getAttribute("href"), /^intent:/);
    const icon = await ctx.newPage();
    await icon.goto(`${BASE}#/warn?app=YouTube`);
    await icon.locator("#enter-link").waitFor();
    assert.equal((await readState(icon)).events.length, 1);
    // The time runs out: the link goes away by itself, and the next open asks again.
    const state = await readState(icon);
    state.allowWindows[0].expiresAt = Date.now() + 1500;
    await writeState(icon, state);
    await icon.reload();
    await icon.locator("#enter-link").waitFor();
    await icon.getByText("Vỡ đập! Hết giờ rồi.").waitFor({ timeout: 6000 });
    assert.equal(await icon.locator("#enter-link").count(), 0);
    await icon.locator("#home-link").tap();
    await icon.locator('.gate-app[data-app="YouTube"]').tap();
    await icon.getByText("Lần thứ 2 trong 60 phút qua").waitFor();
    await ctx.close();
  });

  await test("Android: a running time shown again without a question ends in Hết giờ, not in a new opening", async () => {
    const ctx = await newContext(ANDROID);
    const p = await openWith(ctx, { allowWindows: [{ object: "TikTok", expiresAt: Date.now() + 5000, headsUpSent: false }] });
    await p.goto(warnUrl("TikTok"));
    await p.locator("#enter-link").waitFor();
    await p.getByText("Vỡ đập! Hết giờ rồi.").waitFor({ timeout: 12_000 });
    await p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await p.waitForTimeout(300);
    assert.equal(await p.getByText("Vỡ đập! Hết giờ rồi.").count(), 1);
    assert.equal((await readState(p)).events.length, 0);
    await ctx.close();
  });

  await test("Android: Thoát goes back to DopaDam without a shortcuts:// link", async () => {
    const ctx = await newContext(ANDROID);
    const p = await ctx.newPage();
    await p.goto(BASE);
    await p.locator('.gate-app[data-app="TikTok"]').tap();
    await p.locator(".exit").tap();
    await p.locator("#home-link").waitFor();
    assert.equal(await p.locator("#home-link").getAttribute("href"), "#/");
    await p.locator("#home-link").tap();
    await p.locator("#gate").waitFor();
    assert.equal((await readState(p)).events[0].decision, "exit");
    await ctx.close();
  });

  await test("Android: a site can be added, refused when unsafe, and removed; nothing overflows at 320 px", async () => {
    const ctx = await newContext({ ...ANDROID, viewport: { width: 320, height: 640 } });
    const p = await ctx.newPage();
    await p.goto(`${BASE}#/canh-giu`);
    const add = async (name, url) => {
      await p.locator("#gate-name").fill(name);
      await p.locator("#gate-url").fill(url);
      await p.locator("#gate-add button").tap();
    };
    // Picking from the list needs no typing, and leads to the app itself.
    await p.getByRole("button", { name: "+ Reddit", exact: true }).tap();
    await p.locator("#gate-own li", { hasText: "Reddit" }).waitFor();
    // It shows up among the tiles of the first tab, and back here it can be removed.
    await p.locator(".tabbar a[data-tab=dam]").tap();
    await p.locator('.gate-app[data-app="Reddit"]').waitFor();
    await p.locator(".tabbar a[data-tab=guard]").tap();
    assert.equal(await p.getByRole("button", { name: "+ Reddit", exact: true }).count(), 0);
    await shot(p, "android-4-add.png");
    await p.locator("#gate-own button").tap();
    assert.equal(await p.locator("#gate-own li").count(), 0);
    await add("Xấu", "javascript:alert(1)");
    await p.locator("#error").waitFor();
    await add("Báo", "vnexpress.net");
    await p.locator("#gate-own li", { hasText: "Báo" }).waitFor();
    assert.equal(await p.locator("#error").count(), 0);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "horizontal overflow");
    await p.locator("#gate-own button").tap();
    assert.equal(await p.locator("#gate-own li").count(), 0);
    await ctx.close();
  });

  // ---- reset.html: the landing page of the password e-mail -----------------------------------------------------
  const FAKE = "https://fake-project.supabase.co";
  /** reset.html with a faked app-config.json and a faked PUT that answers `status`; `calls` collects the PUTs. */
  async function openReset(hash, status = 200, body = {}) {
    // Its own context without the console check: a refused PUT is logged by the browser as an error.
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, locale: "vi-VN", serviceWorkers: "block" });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    const calls = [];
    await p.route("**/app-config.json", (route) => route.fulfill({ json: { supabaseUrl: FAKE, supabaseAnonKey: "anon-key", google: false } }));
    await p.route(`${FAKE}/**`, (route) => {
      const request = route.request();
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "PUT" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      calls.push({ method: request.method(), url: request.url(), headers: request.headers(), body: request.postDataJSON() });
      return route.fulfill({ status, headers: cors, json: body });
    });
    await p.goto(`${BASE}reset.html${hash}`);
    return { ctx, p, calls };
  }
  const EXPIRED = "Liên kết đã hết hạn hoặc không đúng. Mở app DopaDam, bấm Quên mật khẩu để nhận thư mới.";
  const fillReset = async (p, a, b) => {
    await p.locator("#password").fill(a);
    await p.locator("#repeat").fill(b);
    await p.locator("button[type=submit]").tap();
  };

  await test("Reset: the token leaves the address bar, the passwords are checked, then the PUT changes the password", async () => {
    const { ctx, p, calls } = await openReset("#access_token=tok.en-1&type=recovery");
    await p.locator("#password").waitFor();
    assert.equal(p.url(), `${BASE}reset.html`);
    await fillReset(p, "12345", "12345");
    assert.equal(await p.locator("#notice").textContent(), "Mật khẩu cần ít nhất 6 ký tự.");
    await fillReset(p, "secret123", "secret124");
    assert.equal(await p.locator("#notice").textContent(), "Hai lần nhập chưa giống nhau.");
    assert.equal(calls.length, 0);
    assert.equal(await p.locator("#password").getAttribute("type"), "password");
    await p.locator("#show").tap();
    assert.equal(await p.locator("#password").getAttribute("type"), "text");
    assert.equal(await p.locator("#repeat").getAttribute("type"), "text");
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "horizontal overflow");
    await shot(p, "reset-form.png");
    await fillReset(p, "secret123", "secret123");
    await p.locator("#result").waitFor();
    assert.equal(await p.locator("#result").textContent(), "Đã đổi mật khẩu. Quay lại DopaDam và đăng nhập bằng mật khẩu mới.");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].method, "PUT");
    assert.equal(calls[0].url, `${FAKE}/auth/v1/user`);
    assert.equal(calls[0].headers.apikey, "anon-key");
    assert.equal(calls[0].headers.authorization, "Bearer tok.en-1");
    assert.deepEqual(calls[0].body, { password: "secret123" });
    assert.deepEqual(await p.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie]), [0, 0, ""]);
    await ctx.close();
  });

  await test("Reset: a missing, expired or refused link says so; another error shows the server's text", async () => {
    for (const hash of ["", "#error=access_denied&error_description=Email+link+is+invalid"]) {
      const { ctx, p } = await openReset(hash);
      await p.locator("#result").waitFor();
      assert.equal(await p.locator("#result").textContent(), EXPIRED);
      assert.equal(await p.locator("#password").count(), 0);
      assert.equal(p.url(), `${BASE}reset.html`);
      await ctx.close();
    }
    const refused = await openReset("#access_token=old&type=recovery", 403, { msg: "token is expired" });
    await fillReset(refused.p, "secret123", "secret123");
    await refused.p.locator("#result").waitFor();
    assert.equal(await refused.p.locator("#result").textContent(), EXPIRED);
    await refused.ctx.close();

    const failed = await openReset("#access_token=abc&type=recovery", 422, { msg: "<b>should be different</b>" });
    await fillReset(failed.p, "secret123", "secret123");
    await failed.p.locator("#detail").waitFor();
    assert.equal(await failed.p.locator("#notice").textContent(), "Chưa đổi được mật khẩu, thử lại sau ít phút.");
    assert.equal(await failed.p.locator("#detail").textContent(), "<b>should be different</b>");
    assert.equal(await failed.p.locator("#detail b").count(), 0);
    assert.equal(await failed.p.locator("button[type=submit]").isDisabled(), false);
    await failed.ctx.close();
  });

  await test("no console errors or uncaught exceptions on any page", async () => {
    assert.deepEqual(problems, []);
  });

  await dataCtx.close();
  await ctxA.close();
} finally {
  await browser.close();
  if (browserHome) rmSync(browserHome, { recursive: true, force: true });
  server.close();
}

console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
