// End-to-end test in a real Microsoft Edge (headless) with the built extension loaded.
// A local HTTP server plays the "entertainment site" on localhost, so no network is needed.
// Usage: npm run build && npm run e2e
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { FAKE_WATCH_PAGE, LECTURE_HIDDEN, LECTURE_KEPT, LECTURE_NOTE, requireNoAgent } from "./fixtures.mjs";

await requireNoAgent();

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
// The test loads a copy of the build whose background can also shorten a visit; dist/ itself is left as built.
const dist = mkdtempSync(join(tmpdir(), "dopadam-e2e-dist-"));
cpSync(join(root, "dist"), dist, { recursive: true });
const versions = JSON.parse(readFileSync(join(root, "..", "version.json"), "utf8"));
await build({
  entryPoints: { background: join(root, "test/e2e/background-hooks.ts") },
  bundle: true,
  format: "esm",
  target: "chrome120",
  outdir: dist,
  charset: "utf8",
  logLevel: "warning",
  define: { __DOPADAM_VERSION__: JSON.stringify(versions.version), __DOPADAM_PROTOCOL__: String(versions.protocol) },
});
const EXTENSION_ID = "oaidmfkacjppoliemldjfbpnilmeejid";
const EXT = `chrome-extension://${EXTENSION_ID}`;

/** A page of the visited site: light or dark, with things that try to get in the overlay's way. */
const VISITED_PAGE = (url) => {
  const dark = url.includes("dark");
  return `<!doctype html><meta charset="utf-8"><title>Video</title>
    <style>body{margin:0;font:16px sans-serif;padding:24px;background:${dark ? "#111" : "#fff"};color:${dark ? "#ddd" : "#222"}}
    .tile{display:inline-block;width:220px;height:130px;margin:8px;background:${dark ? "#2a2a2a" : "#e6e6e6"}}
    canvas,div,button{letter-spacing:2px}${url.includes("hostile") ? " *{display:none!important} html{display:block!important} div,canvas,span,b{width:0!important;opacity:0!important}" : ""}</style>
    <h1 id="content">Trang video ${dark ? "tối" : "sáng"}</h1>
    <button id="fs" onclick="document.getElementById('player').requestFullscreen()">Toàn màn hình</button>
    <button id="fsv" onclick="document.querySelector('video').requestFullscreen()">Video toàn màn hình</button>
    <div id="player" style="width:480px;height:120px;background:#000"></div><video width="320" height="100"></video>
    <div>${'<span class="tile"></span>'.repeat(12)}</div>
    ${
      url.includes("remover")
        ? "<script>window.removed=0;new MutationObserver(()=>{for(const n of [...document.documentElement.children])if(!['HEAD','BODY'].includes(n.tagName)){n.remove();window.removed++}}).observe(document.documentElement,{childList:true})</script>"
        : ""
    }`;
};

const server = createServer((req, res) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  if (req.url?.startsWith("/learn")) {
    res.end(`<!doctype html><title>Bài học</title><h1>Bài học</h1>
      <button id="spa" onclick="history.pushState({}, '', '/feed')">Sang feed (SPA)</button>`);
  } else if (req.url?.startsWith("/chat")) {
    res.end(`<!doctype html><title>Tin nhắn</title><h1>Tin nhắn</h1><textarea id="draft"></textarea>
      <a id="photo" href="http://blocked.test:${PORT}/photo">Ảnh</a>
      <button id="script" onclick="location.href='http://blocked.test:${PORT}/photo'">Ảnh</button>
      <a id="tab" target="_blank" href="http://blocked.test:${PORT}/photo">Ảnh ở tab mới</a>
      <a id="short" href="http://short.test:${PORT}/short">Link rút gọn</a>
      <a id="shortTab" target="_blank" href="http://short.test:${PORT}/short">Link rút gọn ở tab mới</a>
      <button id="popup" onclick="window.open('http://blocked.test:${PORT}/photo','p','width=400,height=300')">Cửa sổ</button>
      <a id="visit" href="http://visit.test:${PORT}/page-light">Trang</a>`);
  } else if (req.url?.startsWith("/short")) {
    res.end(`<!doctype html><script>location.replace("http://blocked.test:${PORT}/photo")</script>`);
  } else if (req.url?.startsWith("/page")) {
    res.end(VISITED_PAGE(req.url));
  } else if (req.url?.startsWith("/watch") || req.url?.startsWith("/playlist")) {
    res.end(FAKE_WATCH_PAGE(req.url));
  } else {
    res.end(`<!doctype html><title>Trang thử nghiệm</title><h1 id="content">Nội dung giải trí ${req.url}</h1>`);
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const PORT = server.address().port;
const SITE = `http://localhost:${PORT}`;

const profile = mkdtempSync(join(tmpdir(), "dopadam-e2e-"));
// Linux: the browser gets a throw-away HOME and XDG folders, so it writes nothing (crash-report settings,
// fontconfig cache, ...) into the real ~/.config or ~/.cache of whoever runs the test.
const browserHome = process.platform === "linux" ? mkdtempSync(join(tmpdir(), "dopadam-e2e-home-")) : null;
const context = await chromium.launchPersistentContext(profile, {
  channel: process.env.DOPADAM_E2E_CHANNEL ?? "msedge",
  headless: true,
  args: [
    `--disable-extensions-except=${dist}`,
    `--load-extension=${dist}`,
    "--no-first-run",
    // youtube.com hosts resolve to the local fake site, so YouTube rules can be exercised without a network.
    "--host-resolver-rules=MAP youtube.com 127.0.0.1, MAP *.youtube.com 127.0.0.1, MAP test.facebook.com 127.0.0.1, MAP blocked.test 127.0.0.1, MAP visit.test 127.0.0.1, MAP other.test 127.0.0.1, MAP chat.test 127.0.0.1, MAP short.test 127.0.0.1",
  ],
  ...(browserHome && {
    env: {
      PATH: process.env.PATH,
      LANG: "C.UTF-8",
      ...(process.env.TZ && { TZ: process.env.TZ }),
      HOME: browserHome,
      XDG_CONFIG_HOME: join(browserHome, ".config"),
      XDG_CACHE_HOME: join(browserHome, ".cache"),
      XDG_DATA_HOME: join(browserHome, ".local/share"),
    },
  }),
});

let failures = 0;
// DOPADAM_E2E_ONLY=<regex>: only the tests whose name matches (and the set-up ones), so parts can run side by side.
const only = process.env.DOPADAM_E2E_ONLY ? new RegExp(process.env.DOPADAM_E2E_ONLY) : null;
const SET_UP = /^adds localhost|^visit: the warning speaks|set-up/;
async function test(name, fn) {
  if (only && !only.test(name) && !SET_UP.test(name)) return;
  try {
    await fn();
    console.log(`  ok    ${name}`);
  } catch (err) {
    failures++;
    console.log(`  FAIL  ${name}\n        ${String(err?.message ?? err).split("\n").join("\n        ")}`);
    if (process.env.DOPADAM_E2E_STACK) console.log(String(err?.stack ?? ""));
  }
}

/** Sends a runtime message from an extension page (same as the options page does). */
async function send(message) {
  const page = await context.newPage();
  await page.goto(`${EXT}/popup.html`);
  const result = await page.evaluate((m) => chrome.runtime.sendMessage(m), message);
  await page.close();
  return result;
}

async function openBlocked(path) {
  const page = await context.newPage();
  await page.goto(`${SITE}${path}`).catch(() => undefined);
  await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
  await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
  return page;
}

try {
  // The service worker must be up before we talk to it.
  if (!context.serviceWorkers().length) await context.waitForEvent("serviceworker", { timeout: 15_000 });
  console.log(`Edge ${context.browser()?.version() ?? ""} · extension ${EXTENSION_ID}`);

  await test("adds localhost as an entertainment site", async () => {
    const res = await send({ type: "options:setDomainRule", pattern: "localhost", tag: "entertainment", confirmed: false });
    assert.deepEqual(res, { ok: true });
  });

  await test("redirects to the warning page before the site loads", async () => {
    const page = await openBlocked("/video");
    assert.equal(page.url(), `${EXT}/warning.html#${SITE}/video`);
    assert.equal(await page.locator("#host").textContent(), "localhost");
    assert.match(await page.locator("#meta").textContent(), /Lần thứ 1 trong 60 phút qua, nút Vào khóa 5 giây/);
    assert.equal(await page.locator("#enter").isDisabled(), true);
    assert.match(await page.locator("#enter").textContent(), /^Vào \(\d\)$/);
    assert.equal(await page.evaluate(() => document.activeElement?.id), "exit");
    await page.close();
  });

  await test("Enter means Thoát and closes the tab", async () => {
    const page = await openBlocked("/enter-key");
    const closed = page.waitForEvent("close", { timeout: 5000 });
    await page.keyboard.press("Enter");
    await closed;
    const popup = await send({ type: "popup:get" });
    assert.ok(popup.exitsToday >= 1, `exitsToday = ${popup.exitsToday}`);
  });

  await test("level rises with repeated opens (3rd open in the hour = 10 s)", async () => {
    const page = await openBlocked("/third");
    assert.match(await page.locator("#meta").textContent(), /Lần thứ 3 .* khóa 10 giây/);
    await page.close();
  });

  await test("a rule for a subdomain cannot lift blocking without confirmation", async () => {
    const res = await send({ type: "options:setDomainRule", pattern: "m.youtube.com", tag: "work", confirmed: false });
    assert.deepEqual(res, { ok: false, error: "needs-confirm" });
    const page = await context.newPage();
    await page.goto(`http://m.youtube.com:${PORT}/watch?v=sub`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await page.close();
  });

  await test("Enter still exits after the countdown, even with focus moved", async () => {
    const res = await send({ type: "options:setFriction", lockSeconds: [1, 1, 1, 1], budgetMinutes: 90, confirmed: true });
    assert.deepEqual(res, { ok: true });
    const page = await openBlocked("/after-countdown");
    await page.waitForFunction(() => !document.querySelector("#enter").disabled, null, { timeout: 5000 });
    await page.locator("#show-alternative").focus();
    const closed = page.waitForEvent("close", { timeout: 5000 });
    await page.keyboard.press("Enter");
    await closed;
  });

  await test("a mouse click on Vào then an allow option opens the site", async () => {
    const page = await openBlocked("/allowed");
    await page.waitForFunction(() => !document.querySelector("#enter").disabled, null, { timeout: 5000 });
    await page.locator("#enter").click();
    await page.locator("#allow-buttons").getByRole("button", { name: "5 phút", exact: true }).click();
    await page.waitForURL(`${SITE}/allowed`, { timeout: 5000 });
    assert.match(await page.locator("#content").textContent(), /Nội dung giải trí \/allowed/);
    // Inside the allow window the site opens directly.
    await page.goto(`${SITE}/other-page`);
    assert.equal(page.url(), `${SITE}/other-page`);
    await page.close();
  });

  await test("keyboard cannot activate Vào", async () => {
    // Close the allow window by switching protection off and on (allow windows survive, so use a new host).
    await send({ type: "options:setDomainRule", pattern: "127.0.0.1", tag: "entertainment", confirmed: false });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/kbd`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`));
    await page.waitForFunction(() => !document.querySelector("#enter").disabled, null, { timeout: 5000 });
    // Programmatic keyboard-style activation (detail === 0) must be ignored.
    await page.evaluate(() => document.querySelector("#enter").dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })));
    assert.equal(await page.locator("#allow-options").isHidden(), true);
    await page.close();
  });

  await test("an allowed link opens directly, in-page navigation away from it is caught", async () => {
    const add = await send({ type: "options:addAllowUrl", text: "127.0.0.1/learn", confirmed: true });
    assert.deepEqual(add, { ok: true });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/learn`);
    assert.equal(await page.title(), "Bài học");
    await page.locator("#spa").click();
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 5000 });
    assert.ok(page.url().endsWith(`#http://127.0.0.1:${PORT}/feed`), page.url());
    await page.close();
  });

  await test("an allowed YouTube link with a #fragment opens without looping", async () => {
    const add = await send({ type: "options:addAllowUrl", text: "https://www.youtube.com/watch?v=A", confirmed: true });
    assert.deepEqual(add, { ok: true });
    const page = await context.newPage();
    const url = `http://www.youtube.com:${PORT}/watch?v=A#t=5`;
    await page.goto(url);
    await page.waitForTimeout(1500);
    assert.equal(page.url(), url);
    assert.match(await page.locator("#content").textContent(), /Nội dung giải trí \/watch\?v=A/);
    // Only the first v counts: another video first is still blocked.
    await page.goto(`http://www.youtube.com:${PORT}/watch?v=B&v=A`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await page.close();
  });

  await test("a Messenger call opens on a blocked facebook.com, the rest of the site does not", async () => {
    assert.deepEqual(await send({ type: "options:setDomainRule", pattern: "facebook.com", tag: "entertainment", confirmed: false }), { ok: true });
    const page = await context.newPage();
    const call = `http://test.facebook.com:${PORT}/groupcall/ROOM:123/?call_id=1&has_video=true&users_to_ring[0]=2`;
    await page.goto(call);
    await page.waitForTimeout(1500);
    assert.equal(page.url(), call);
    // From the call to the feed without a page load.
    await page.evaluate(() => history.pushState({}, "", "/"));
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 5000 });
    await page.goto(`http://test.facebook.com:${PORT}/messages/t/1`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await page.close();
  });

  await test("an allowed playlist does not stop later rule updates", async () => {
    const add = await send({ type: "options:addAllowUrl", text: "https://www.youtube.com/playlist?list=PL1", confirmed: true });
    assert.deepEqual(add, { ok: true });
    const sw = context.serviceWorkers()[0];
    const before = await sw.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length);
    assert.deepEqual(await send({ type: "options:setDomainRule", pattern: "blocked.test", tag: "entertainment", confirmed: false }), {
      ok: true,
    });
    const after = await sw.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length);
    assert.ok(after > before, `dynamic rules ${before} -> ${after}`);
    const blocked = await context.newPage();
    await blocked.goto(`http://blocked.test:${PORT}/x`).catch(() => undefined);
    await blocked.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await blocked.close();
    const page = await context.newPage();
    const url = `http://www.youtube.com:${PORT}/playlist?list=PL1`;
    await page.goto(url);
    await page.waitForTimeout(1500);
    assert.equal(page.url(), url);
    await page.close();
  });

  await test("a very long allowed link opens, and does not stop the other rules", async () => {
    const path = `/${"mot-duong-dan-rat-dai/".repeat(8)}bai-1`;
    assert.deepEqual(await send({ type: "options:addAllowUrl", text: `https://blocked.test${path}`, confirmed: true }), { ok: true });
    assert.deepEqual(await send({ type: "options:setDomainRule", pattern: "other.test", tag: "entertainment", confirmed: false }), { ok: true });
    const page = await context.newPage();
    await page.goto(`http://other.test:${PORT}/x`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await page.goto(`http://blocked.test:${PORT}${path}?t=1`);
    await page.waitForTimeout(500);
    assert.equal(page.url(), `http://blocked.test:${PORT}${path}?t=1`);
    await page.goto(`http://blocked.test:${PORT}${path}x`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await page.close();
    assert.deepEqual(await send({ type: "options:setDomainRule", pattern: "other.test", tag: null, confirmed: true }), { ok: true });
  });

  await test("a copy of a wall that was answered elsewhere asks anew", async () => {
    const page = await context.newPage();
    assert.deepEqual(await send({ type: "options:setDomainRule", pattern: "blocked.test", tag: "entertainment", confirmed: false }), { ok: true });
    await page.goto(`http://blocked.test:${PORT}/copy`).catch(() => undefined);
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    const id = await page.evaluate(() => history.state.eventId);
    await send({ type: "warning:decide", eventId: id, decision: "exit" });
    await page.locator("#show-alternative").click();
    await page.locator("#activities button").first().click();
    await page.locator("#start-activity").click();
    await page.waitForFunction((old) => history.state?.eventId && history.state.eventId !== old, id);
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    await page.close();
  });

  const watchUrl = (query) => `http://www.youtube.com:${PORT}/watch?${query}`;
  async function assertVisible(page, selectors, visible) {
    for (const selector of selectors) {
      assert.equal(await page.locator(selector).first().isVisible(), visible, `${selector} should be ${visible ? "visible" : "hidden"}`);
    }
  }

  await test("lecture mode: an allowed video hides the distractions and keeps the lecture", async () => {
    const page = await context.newPage();
    await page.goto(watchUrl("v=A"));
    await page.locator("#dopadam-lecture-note").waitFor({ state: "visible", timeout: 5000 });
    assert.equal(await page.locator("#dopadam-lecture-note").textContent(), LECTURE_NOTE);
    await assertVisible(page, LECTURE_HIDDEN, false);
    await assertVisible(page, LECTURE_KEPT, true);
    // No allowed playlist covers this page, so the playlist panel and next button go too.
    await assertVisible(page, ["ytd-playlist-panel-renderer", ".ytp-next-button"], false);
    assert.equal(await page.evaluate(() => document.documentElement.className), "dopadam-lecture dopadam-lecture-no-playlist");
    await page.close();
  });

  await test("lecture mode: an allowed playlist keeps its panel", async () => {
    const page = await context.newPage();
    await page.goto(watchUrl("v=Z&list=PL1"));
    await page.locator("#dopadam-lecture-note").waitFor({ state: "visible", timeout: 5000 });
    await assertVisible(page, LECTURE_HIDDEN, false);
    await assertVisible(page, [...LECTURE_KEPT, "ytd-playlist-panel-renderer", ".ytp-next-button"], true);
    assert.equal(await page.evaluate(() => document.documentElement.className), "dopadam-lecture");
    await page.close();
  });

  await test("lecture mode: follows in-page navigation between allowed videos, and a removed link", async () => {
    assert.deepEqual(await send({ type: "options:addAllowUrl", text: "https://www.youtube.com/watch?v=A2", confirmed: true }), { ok: true });
    const page = await context.newPage();
    await page.goto(watchUrl("v=A"));
    await page.locator("#dopadam-lecture-note").waitFor({ state: "visible", timeout: 5000 });
    await page.locator("#go-a2").click();
    await page.waitForFunction(() => location.search === "?v=A2");
    await page.waitForTimeout(800);
    assert.equal(page.url(), watchUrl("v=A2"));
    assert.equal(await page.locator("#dopadam-lecture-note").isVisible(), true);
    await assertVisible(page, LECTURE_HIDDEN, false);
    // The link is removed while the page is open: the page goes back to what YouTube made it.
    assert.deepEqual(await send({ type: "options:removeAllowUrl", entry: { kind: "video", id: "A2" } }), { ok: true });
    await page.waitForFunction(() => !document.documentElement.classList.contains("dopadam-lecture"), null, { timeout: 5000 });
    assert.equal(await page.locator("#dopadam-lecture-note").count(), 0);
    await assertVisible(page, [...LECTURE_HIDDEN.filter((s) => s !== ".html5-endscreen" && s !== ".ytp-ce-element"), ...LECTURE_KEPT], true);
    await page.close();
  });

  await test("lecture mode: a video entered through Vào is left as YouTube made it", async () => {
    const page = await context.newPage();
    await page.goto(watchUrl("v=NotAllowed")).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await page.waitForFunction(() => !document.querySelector("#enter").disabled, null, { timeout: 5000 });
    await page.locator("#enter").click();
    await page.locator("#allow-buttons").getByRole("button", { name: "5 phút", exact: true }).click();
    await page.waitForURL(watchUrl("v=NotAllowed"), { timeout: 5000 });
    await page.waitForTimeout(1200);
    assert.equal(await page.evaluate(() => document.documentElement.className), "");
    assert.equal(await page.locator("#dopadam-lecture-note").count(), 0);
    await assertVisible(page, [...LECTURE_HIDDEN.filter((s) => s !== ".html5-endscreen" && s !== ".ytp-ce-element"), ...LECTURE_KEPT], true);
    await page.close();
  });

  await test("reloading a warning does not count it twice", async () => {
    const page = await openBlocked2("/reload");
    const before = (await send({ type: "popup:get" })).warningsToday;
    await page.reload();
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    const after = (await send({ type: "popup:get" })).warningsToday;
    assert.equal(after, before);
    await page.close();
  });

  await test("Làm việc khác starts a timer", async () => {
    const page = await openBlocked2("/alternative");
    await page.locator("#show-alternative").click();
    await page.locator("#activities button", { hasText: "Hít đất" }).click();
    await page.locator("#activity-minutes").selectOption("3");
    await page.locator("#start-activity").click();
    await page.locator("#timer").waitFor({ state: "visible" });
    assert.equal(await page.locator("#timer-title").textContent(), "Hít đất");
    assert.match(await page.locator("#clock").textContent(), /^[23]:\d\d$/);
    await page.close();
  });

  await test("removing a blocked site asks for the 60-second confirmation", async () => {
    const page = await context.newPage();
    await page.goto(`${EXT}/options.html`);
    const row = page.locator("#domain-list tr", { hasText: "youtube.com" });
    await row.locator("button", { hasText: "Gỡ" }).click();
    const modal = page.locator(".modal");
    await modal.waitFor({ state: "visible" });
    assert.match(await modal.textContent(), /Chờ \d+ giây/);
    assert.equal(await modal.locator("input").isDisabled(), true);
    await modal.locator("button", { hasText: "Giữ nguyên bảo vệ" }).click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator("#domain-list tr", { hasText: "youtube.com" }).count(), 1);
    await page.close();
  });

  await test("the options page shows one section at a time, picked from the side", async () => {
    const page = await context.newPage();
    await page.goto(`${EXT}/options.html`);
    for (const view of ["sites", "study", "friction", "risk", "data", "fx"]) {
      await page.locator(`[data-nav=${view}]`).click();
      await page.locator(`.view[data-view=${view}]`).waitFor({ state: "visible" });
      assert.equal(await page.locator(".view:visible").count(), 1);
      assert.equal(await page.locator(`[data-nav=${view}]`).getAttribute("aria-current"), "page");
      if (process.env.DOPADAM_E2E_SHOTS) await page.screenshot({ path: join(process.env.DOPADAM_E2E_SHOTS, `options-${view}.png`) });
    }
    await page.close();
  });

  await test("Thoát is ready on the first frame, over the wall", async () => {
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/first-frame`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    const box = await page.locator("#exit").boundingBox();
    assert.ok(box, "visible at once");
    assert.equal(await page.locator("#exit").isEnabled(), true);
    await page.locator("#choice[data-ready]").waitFor();
    assert.deepEqual(await page.locator("#exit").boundingBox(), box, "Thoát does not move");
    assert.ok(await page.locator("#wall").getAttribute("data-state"));
    await page.close();
  });

  await test("the popup starts a study session and the warning shows it", async () => {
    const popup = await context.newPage();
    await popup.goto(`${EXT}/popup.html`);
    await popup.locator("#study-label").fill("Ôn Hệ điều hành");
    await popup.locator("#study-buttons button", { hasText: "Học 25 phút" }).click();
    await popup.locator("#study").waitFor({ state: "visible" });
    assert.match(await popup.locator("#study").textContent(), /Đang học: Ôn Hệ điều hành, còn 2[45] phút/);
    assert.equal(await popup.locator("#study-start").isHidden(), true);
    await popup.close();
    const page = await openBlocked2("/during-study");
    assert.match(await page.locator("#study").textContent(), /Đang học: Ôn Hệ điều hành/);
    await page.waitForFunction(() => !document.querySelector("#enter").disabled, null, { timeout: 5000 });
    await page.locator("#enter").click();
    const options = await page.locator("#allow-buttons button").allTextContents();
    assert.deepEqual(options, ["5 phút", "10 phút"]);
    await page.close();
  });

  await test("tags are locked during study and ending early needs the confirmation", async () => {
    const res = await send({ type: "options:setDomainRule", pattern: "reddit.com", tag: "entertainment", confirmed: true });
    assert.deepEqual(res, { ok: false, error: "study-locked" });
    const page = await context.newPage();
    await page.goto(`${EXT}/options.html#study`);
    assert.match(await page.locator("#study-status").textContent(), /Đang học: Ôn Hệ điều hành \(bật tay\)/);
    await page.locator("#study-stop").click();
    const modal = page.locator(".modal");
    await modal.waitFor({ state: "visible" });
    assert.match(await modal.textContent(), /Kết thúc giờ học/);
    await modal.locator("button", { hasText: "Giữ nguyên bảo vệ" }).click();
    assert.equal((await send({ type: "popup:get" })).study.active, true);
    assert.deepEqual(await send({ type: "study:stop", confirmed: true }), { ok: true });
    assert.equal((await send({ type: "popup:get" })).study.active, false);
    await page.close();
  });

  await test("the options page adds and lists a weekly study rule", async () => {
    const page = await context.newPage();
    await page.goto(`${EXT}/options.html#study`);
    await page.locator("#rule-start").fill("06:00");
    await page.locator("#rule-end").fill("06:30");
    await page.locator("#rule-label").fill("Từ vựng");
    await page.locator("#add-rule button[type=submit]").click();
    const row = page.locator("#study-rules tr", { hasText: "Từ vựng" });
    await row.waitFor({ state: "visible" });
    assert.match(await row.textContent(), /T2–T6, 06:00–06:30/);
    const view = await send({ type: "options:get" });
    assert.equal(view.studyRules.length, 1);
    assert.deepEqual(view.studyRules[0].days, [1, 2, 3, 4, 5]);
    await page.close();
  });

  await test("protection off lets sites through; back on blocks again", async () => {
    assert.deepEqual(await send({ type: "options:setProtection", enabled: false, confirmed: true }), { ok: true });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${PORT}/free`);
    assert.equal(page.url(), `http://127.0.0.1:${PORT}/free`);
    assert.deepEqual(await send({ type: "options:setProtection", enabled: true, confirmed: false }), { ok: true });
    await page.goto(`http://127.0.0.1:${PORT}/blocked-again`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 5000 });
    await page.close();
  });

  // ---- The running visit -----------------------------------------------------------------------------------
  const VISIT = `http://visit.test:${PORT}`;
  const SHOTS_DIR = process.env.DOPADAM_E2E_SHOTS ?? "";
  if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });
  const shot = async (page, name) => {
    if (!SHOTS_DIR) return;
    await page.waitForTimeout(700);
    await page.screenshot({ path: join(SHOTS_DIR, `${name}.png`) });
  };
  const worker = () => context.serviceWorkers()[0];
  const setRemaining = (ms) => worker().evaluate((left) => globalThis.__dopadamTest.setRemaining("visit.test", left), ms);
  const setFx = async (fx) => {
    const page = await context.newPage();
    await page.goto(`${EXT}/popup.html`);
    await page.evaluate((value) => chrome.storage.local.set({ fx: value }), { pill: true, milestones: true, motion: true, ...fx });
    await page.close();
  };
  const warnings = async () => (await send({ type: "popup:get" })).warningsToday;

  /** Reads the closed shadow root through the DevTools protocol; the page itself cannot. */
  async function overlay(page) {
    const cdp = await context.newCDPSession(page);
    try {
      const { root: doc } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
      const find = (node, test) =>
        test(node) ? node : [...(node.children ?? []), ...(node.shadowRoots ?? [])].reduce((hit, n) => hit ?? find(n, test), null);
      const host = find(doc, (n) => n.localName === "dopadam-visit");
      if (!host) return { html: "", box: async () => null };
      const classed = (name) => (n) => {
        const at = n.attributes?.indexOf("class") ?? -1;
        return at >= 0 && n.attributes[at + 1].split(" ").includes(name);
      };
      const layer = find(host, classed("layer"));
      const { outerHTML } = await cdp.send("DOM.getOuterHTML", { nodeId: layer.nodeId });
      const box = async (name) => {
        const node = find(layer, classed(name));
        if (!node) return null;
        const c = await context.newCDPSession(page);
        const d = await c.send("DOM.getDocument", { depth: -1, pierce: true });
        const again = find(d.root, (n) => n.backendNodeId === node.backendNodeId);
        const model = await c.send("DOM.getBoxModel", { nodeId: again.nodeId }).catch(() => null);
        await c.detach();
        if (!model) return null;
        const [x, y, , , x2, y2] = model.model.border;
        return { x, y, width: x2 - x, height: y2 - y };
      };
      return { html: outerHTML, box };
    } finally {
      await cdp.detach().catch(() => undefined);
    }
  }
  async function untilOverlay(page, predicate, what, timeout = 8000) {
    const end = Date.now() + timeout;
    let last = "";
    while (Date.now() < end) {
      const view = await overlay(page).catch(() => null);
      if (view && predicate(view.html)) return view;
      last = view?.html ?? last;
      await page.waitForTimeout(150);
    }
    throw new Error(`overlay: ${what} not seen; last: ${last.slice(0, 400)}`);
  }
  const hasPill = (html) => html.includes('class="pill');
  const center = (b) => [b.x + b.width / 2, b.y + b.height / 2];

  /** A new visit of `minutes` on visit.test, through the warning page. */
  async function openVisit(path, minutes = 15) {
    await setFx({});
    const page = await context.newPage();
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto(`${VISIT}${path}`).catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    await page.waitForFunction(() => !document.querySelector("#enter").disabled, null, { timeout: 5000 });
    await page.locator("#enter").click();
    const options = page.locator("#allow-buttons button");
    await options.first().waitFor();
    const wanted = page.locator("#allow-buttons").getByRole("button", { name: `${minutes} phút`, exact: true });
    await ((await wanted.count()) ? wanted : options.last()).click();
    await page.waitForURL(`${VISIT}${path}`, { timeout: 5000 });
    return page;
  }
  const endAll = async () => {
    for (const v of (await send({ type: "popup:get" })).visits) await send({ type: "visit:close", object: v.object });
  };

  await test("visit: the warning speaks in Hải Ly's lines", async () => {
    assert.deepEqual(await send({ type: "options:setDomainRule", pattern: "visit.test", tag: "entertainment", confirmed: false }), { ok: true });
    assert.deepEqual(await send({ type: "options:setFriction", lockSeconds: [1, 1, 1, 1], budgetMinutes: 90, confirmed: true }), { ok: true });
    const page = await context.newPage();
    await page.goto(`${VISIT}/page-line`).catch(() => undefined);
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    const line = await page.locator("#guard-line").textContent();
    assert.ok(line.length > 10 && !line.includes("Dành vài giây"), line);
    await page.waitForTimeout(800);
    await shot(page, "warning");
    await page.reload();
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    assert.equal(await page.locator("#guard-line").textContent(), line, "the same line after a reload");
    await page.close();
  });

  await test("visit: the pill appears on the opened site only, not on other pages or study links", async () => {
    assert.deepEqual(await send({ type: "options:addAllowUrl", text: "visit.test/page-study", confirmed: true }), { ok: true });
    const page = await openVisit("/page-light");
    const view = await untilOverlay(page, hasPill, "pill");
    assert.match(view.html, /class="time">1?\d:\d\d</);
    await shot(page, "pill-light");
    const other = await context.newPage();
    await other.goto(`http://other.test:${PORT}/page-other`);
    await other.waitForTimeout(800);
    assert.equal(await other.locator("dopadam-visit").count(), 0);
    await other.goto(`${VISIT}/page-study`);
    await other.waitForTimeout(800);
    assert.equal(await other.locator("dopadam-visit").count(), 0, "allowed study link");
    await other.goto(`${VISIT}/page-dark`);
    await untilOverlay(other, hasPill, "pill on another page of the site");
    await shot(other, "pill-dark");
    // In-page navigation to the study link and back.
    await other.evaluate(() => history.pushState({}, "", "/page-study"));
    await untilOverlay(other, (h) => !hasPill(h), "pill gone on the study link");
    await other.evaluate(() => history.pushState({}, "", "/page-dark"));
    await untilOverlay(other, hasPill, "pill back");
    await other.close();
    // The host page: no layout, no focus, no keys.
    assert.equal(await page.evaluate(() => document.activeElement === document.body), true);
    assert.deepEqual(await page.locator("dopadam-visit").evaluate((n) => [n.offsetWidth, n.offsetHeight, n.shadowRoot]), [0, 0, null]);
    await page.close();
  });

  await test("visit: the pill follows a drag, settles against an edge and keeps its place", async () => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto(`${VISIT}/page-light`);
    const start = await (await untilOverlay(page, hasPill, "pill")).box("pill");
    await page.waitForTimeout(400);
    await page.mouse.move(...center(start));
    await page.mouse.down();
    await page.mouse.move(120, 400, { steps: 8 });
    const held = await (await overlay(page)).box("pill");
    assert.ok(Math.abs(held.x + held.width / 2 - 120) < 3 && Math.abs(held.y + held.height / 2 - 400) < 3, JSON.stringify(held));
    await page.mouse.up();
    await page.waitForTimeout(500);
    const settled = await (await overlay(page)).box("pill");
    assert.ok(Math.abs(settled.x - 8) < 2, `settled at ${settled.x}`);
    await page.reload();
    await untilOverlay(page, hasPill, "pill");
    await page.waitForTimeout(500);
    const again = await (await overlay(page)).box("pill");
    assert.ok(Math.abs(again.x - 8) < 2 && Math.abs(again.y - settled.y) < 3, JSON.stringify(again));
    await page.close();
  });

  await test("visit: a banner at the milestone, the dam in the last seconds, then time-up with no new event", async () => {
    await endAll();
    const page = await openVisit("/page-light");
    await untilOverlay(page, hasPill, "pill");
    await setRemaining(61_500);
    await untilOverlay(page, (h) => h.includes("Còn 1 phút"), "1-minute banner");
    await shot(page, "banner-light");
    await untilOverlay(page, (h) => h.includes('class="pill urgent') && !h.includes('class="banner'), "banner gone, red pill", 10_000);
    await shot(page, "pill-urgent");
    await setRemaining(7500);
    const view = await untilOverlay(page, (h) => h.includes('class="final'), "last seconds");
    assert.match(view.html, /class="num pulse\d">\d</);
    assert.ok(!hasPill(view.html));
    await shot(page, "final-light");
    assert.equal(await page.evaluate(() => document.elementFromPoint(500, 690)?.tagName !== "DOPADAM-VISIT"), true, "clicks pass through");
    const before = await warnings();
    await page.waitForURL((u) => u.href === `${EXT}/timeup.html#${VISIT}/page-light`, { timeout: 15_000 });
    assert.match(await page.locator("h1").textContent(), /Vỡ đập!\s+Hết giờ visit\.test/);
    await page.waitForFunction(() => /phút|lên bờ|Đập/.test(document.querySelector("#line").textContent));
    await page.waitForTimeout(900);
    await shot(page, "timeup");
    assert.equal(await warnings(), before, "time-up records nothing");
    await page.reload();
    assert.match(page.url(), /timeup\.html/);
    // Back meets the wall again.
    await page.goBack().catch(() => undefined);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    assert.equal(await warnings(), before + 1);
    await page.close();
  });

  /** Lets the time that Stay buys run out. */
  const dueNow = () =>
    worker().evaluate(async () => {
      for (const [key, due] of Object.entries(await chrome.storage.session.get(null))) {
        if (key.startsWith("due|")) await chrome.storage.session.set({ [key]: { ...due, at: 0 } });
      }
      chrome.alarms.create("due", { when: Date.now() + 300 });
    });

  await test("visit: Đóng closes every tab, also behind a Leave site? question answered with Stay", async () => {
    await endAll();
    const page = await openVisit("/page-light");
    await page.evaluate(() => window.addEventListener("beforeunload", (e) => e.preventDefault()));
    await page.mouse.click(300, 300);
    const second = await context.newPage();
    await second.goto(`${VISIT}/page-dark`);
    const stayed = new Promise((r) => page.once("dialog", (d) => void d.dismiss().then(() => r(true))));
    const gone = second.waitForEvent("close", { timeout: 5000 });
    assert.deepEqual(await send({ type: "visit:close", object: "visit.test" }), { ok: true });
    await Promise.all([gone, stayed]);
    page.on("dialog", (d) => void d.dismiss());
    const closed = page.waitForEvent("close", { timeout: 8000 });
    await dueNow();
    await closed;
  });

  await test("visit: Stay in a page's Leave site? question only puts the end off", async () => {
    await endAll();
    const page = await openVisit("/page-light");
    await page.evaluate(() => {
      window.addEventListener("beforeunload", (e) => e.preventDefault());
      window.onbeforeunload = () => "nháp";
    });
    await page.mouse.click(300, 300);
    const stayed = new Promise((r) => page.once("dialog", (d) => void d.dismiss().then(() => r(true))));
    await setRemaining(1000);
    assert.equal(await stayed, true);
    await page.waitForTimeout(500);
    assert.ok(page.url().startsWith(VISIT), "still there after Stay");
    let asked = 0;
    page.on("dialog", (d) => (asked++, void d.dismiss()));
    await dueNow();
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/timeup.html`), { timeout: 10_000 });
    assert.equal(asked, 0);
    await page.close();
  });

  await test("visit: on the time-up page Enter leaves, and Tập trung 25 phút starts study first", async () => {
    await endAll();
    const page = await openVisit("/page-dark");
    await setRemaining(1500);
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/timeup.html`), { timeout: 10_000 });
    let closed = page.waitForEvent("close", { timeout: 5000 });
    // The tab may be gone before the key comes up again.
    await page.keyboard.press("Escape").catch(() => undefined);
    await closed;
    const second = await openVisit("/page-dark");
    await setRemaining(1500);
    await second.waitForURL((u) => u.href.startsWith(`${EXT}/timeup.html`), { timeout: 10_000 });
    closed = second.waitForEvent("close", { timeout: 5000 });
    await second.locator("#study").click();
    await closed;
    assert.equal((await send({ type: "popup:get" })).study.active, true);
    assert.deepEqual(await send({ type: "study:stop", confirmed: true }), { ok: true });
  });

  await test("visit: Đóng đập ends it now, and so does Đóng in the popup", async () => {
    await endAll();
    const page = await openVisit("/page-light");
    let view = await untilOverlay(page, hasPill, "pill");
    await page.waitForTimeout(400);
    await page.mouse.click(...center(await view.box("pill")));
    view = await untilOverlay(page, (h) => h.includes("pill open") || /class="pill[^"]* open/.test(h), "open pill");
    await page.waitForTimeout(300);
    await shot(page, "pill-open");
    const closed = page.waitForEvent("close", { timeout: 5000 });
    await page.mouse.click(...center(await view.box("close")));
    await closed;
    assert.deepEqual((await send({ type: "popup:get" })).visits, []);

    const second = await openVisit("/page-light");
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 340, height: 600 });
    await popup.goto(`${EXT}/popup.html`);
    const row = popup.locator("#visit-list li", { hasText: "visit.test" });
    await row.waitFor();
    assert.match(await row.locator("b").textContent(), /^1?\d:\d\d$/);
    assert.match(await popup.locator("#energy").textContent(), /^\d+ kWh$/);
    assert.match(await popup.locator("#streak").textContent(), /^\d+ ngày$/);
    await shot(popup, "popup");
    const gone = second.waitForEvent("close", { timeout: 5000 });
    await row.locator("button").click();
    await gone;
    await popup.locator("#visits").waitFor({ state: "hidden" });
    await popup.close();
  });

  const CHAT = `http://chat.test:${PORT}/chat`;
  const isWall = (u) => u.href.startsWith(`${EXT}/warning.html`);
  async function openChat() {
    await send({ type: "options:setDomainRule", pattern: "blocked.test", tag: "entertainment", confirmed: false });
    const page = await context.newPage();
    await page.goto(CHAT);
    await page.locator("#draft").fill("đang gõ dở");
    return page;
  }
  /** At the wall: Thoát, and no second wall on the way. */
  async function exitWall(page) {
    await page.waitForURL(isWall, { timeout: 10_000 });
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    const before = (await send({ type: "popup:get" })).warningsToday;
    await page.bringToFront();
    await page.keyboard.press("Enter").catch(() => undefined);
    return async () => assert.equal((await send({ type: "popup:get" })).warningsToday, before, "another wall on the way back");
  }

  for (const how of ["photo", "script", "short"]) {
    await test(`back: Thoát returns to the chat the link (${how}) was clicked in, twice in a row`, async () => {
      const page = await openChat();
      for (let i = 0; i < 2; i++) {
        await page.locator(`#${how}`).click({ noWaitAfter: true });
        const calm = await exitWall(page);
        await page.waitForURL(CHAT, { timeout: 5000 });
        await page.waitForTimeout(1800);
        assert.equal(page.url(), CHAT);
        await calm();
      }
      await page.close();
    });
  }

  await test("back: in-page navigation from an allowed page returns to that page", async () => {
    await send({ type: "options:setDomainRule", pattern: "127.0.0.1", tag: "entertainment", confirmed: false });
    await send({ type: "options:addAllowUrl", text: "127.0.0.1/learn", confirmed: true });
    const page = await context.newPage();
    const learn = `http://127.0.0.1:${PORT}/learn`;
    await page.goto(learn);
    await page.waitForTimeout(300);
    await page.locator("#spa").click();
    const calm = await exitWall(page);
    await page.waitForURL(learn, { timeout: 5000 });
    await page.waitForTimeout(1800);
    assert.equal(page.url(), learn);
    await calm();
    await page.close();
  });

  for (const how of ["tab", "shortTab", "popup"]) {
    await test(`back: a link in a tab of its own (${how}) closes that tab only, and the chat is in front`, async () => {
      const page = await openChat();
      const [opened] = await Promise.all([context.waitForEvent("page"), page.locator(`#${how}`).click()]);
      const closed = opened.waitForEvent("close", { timeout: 8000 });
      await exitWall(opened);
      await closed;
      assert.equal(await page.locator("#draft").inputValue(), "đang gõ dở");
      const active = await context.serviceWorkers()[0].evaluate(async () => (await chrome.tabs.query({ active: true })).map((t) => t.url));
      assert.ok(active.includes(CHAT), active.join(" "));
      await page.close();
    });
  }

  for (const end of ["Đóng đập", "the end of the time"]) {
    await test(`back: after ${end} the tab returns to the chat from before the site`, async () => {
      await endAll();
      const page = await openChat();
      await page.locator("#visit").click({ noWaitAfter: true });
      await page.waitForURL(isWall);
      await page.waitForFunction(() => document.querySelector("#choice[data-ready]") && !document.querySelector("#enter").disabled, null, { timeout: 8000 });
      await page.locator("#enter").click();
      await page.locator("#allow-buttons button").first().click();
      await page.waitForURL(`${VISIT}/page-light`, { timeout: 5000 });
      await page.goto(`${VISIT}/page-dark`);
      await page.waitForTimeout(500);
      if (end === "Đóng đập") assert.deepEqual(await send({ type: "visit:close", object: "visit.test" }), { ok: true });
      else {
        await setRemaining(1500);
        await page.waitForURL((u) => u.href.startsWith(`${EXT}/timeup.html`), { timeout: 10_000 });
        await page.keyboard.press("Enter");
      }
      await page.waitForURL(CHAT, { timeout: 5000 });
      await page.close();
    });
  }

  await test("back: a video clicked during a visit to another site returns to that site", async () => {
    await endAll();
    const page = await openVisit("/page-light");
    await page.evaluate((u) => void (location.href = u), `http://blocked.test:${PORT}/photo`);
    await exitWall(page);
    await page.waitForURL(`${VISIT}/page-light`, { timeout: 5000 });
    await endAll();
    await page.close().catch(() => undefined);
  });

  await test("budget: less left than the shortest visit offers only what is left", async () => {
    await endAll();
    await worker().evaluate(() => globalThis.__dopadamTest.setUsed(87.4));
    const page = await openVisit("/page-light", 3);
    assert.ok(page.url().startsWith(VISIT));
    await endAll();
    await page.close().catch(() => undefined);
  });

  await test("budget: a running visit ends when the day's budget is used up", async () => {
    await endAll();
    await worker().evaluate(() => globalThis.__dopadamTest.setUsed(10));
    const page = await openVisit("/page-light");
    await worker().evaluate(async () => {
      await globalThis.__dopadamTest.setUsed(90);
      chrome.alarms.create("tick", { when: Date.now() + 200 });
    });
    await page.waitForURL((u) => u.href.startsWith(`${EXT}/timeup.html`), { timeout: 15_000 });
    await page.close();
  });

  await test("budget: used up, there is no Vào, and nothing opens the day again", async () => {
    await worker().evaluate(() => globalThis.__dopadamTest.setUsed(91));
    const page = await context.newPage();
    await page.goto(`${VISIT}/page-light`).catch(() => undefined);
    await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
    await page.waitForTimeout(1500);
    assert.equal(await page.locator("#enter").isVisible(), false);
    assert.match(await page.locator("#no-entry").textContent(), /4 giờ sáng/);
    assert.doesNotMatch(await page.locator("#meta").textContent(), /nút Vào/);
    await shot(page, "no-entry");
    const id = await page.evaluate(() => history.state?.eventId);
    if (id) assert.deepEqual(await send({ type: "warning:decide", eventId: id, decision: "enter", allowMinutes: 5 }), { ok: false, error: "budget-over" });
    const refused = { ok: false, error: "budget-over" };
    assert.deepEqual(await send({ type: "options:setFriction", lockSeconds: [1, 1, 1, 1], budgetMinutes: 300, confirmed: true }), refused);
    assert.deepEqual(await send({ type: "options:setProtection", enabled: false, confirmed: true }), refused);
    assert.deepEqual(await send({ type: "options:setDomainRule", pattern: "visit.test", tag: null, confirmed: true }), refused);
    assert.deepEqual(await send({ type: "options:clearLog", confirmed: true }), refused);
    await page.bringToFront();
    const closed = page.waitForEvent("close", { timeout: 5000 });
    await page.keyboard.press("Enter").catch(() => undefined);
    await closed;
    await worker().evaluate(() => globalThis.__dopadamTest.setUsed(0));
  });

  await test("visit: the overlay goes into full screen and back", async () => {
    await endAll();
    const page = await openVisit("/page-dark");
    await untilOverlay(page, hasPill, "pill");
    // Seen, not only present: the picture changes when it is made transparent.
    const seen = async (what) => {
      await page.waitForTimeout(1300);
      const withIt = await page.screenshot({ animations: "disabled" });
      await page.evaluate(() => document.querySelector("dopadam-visit").style.setProperty("opacity", "0", "important"));
      const without = await page.screenshot({ animations: "disabled" });
      assert.ok(!withIt.equals(without), `the overlay is not visible ${what}`);
    };
    await page.locator("#fs").click();
    await page.waitForFunction(() => document.fullscreenElement !== null);
    await seen("over a full-screen player");
    await page.evaluate(() => document.exitFullscreen());
    await page.locator("#fsv").click();
    await page.waitForFunction(() => document.fullscreenElement !== null);
    await seen("over a full-screen video");
    await page.evaluate(() => document.exitFullscreen());
    await page.evaluate(() => {
      const dialog = document.body.appendChild(document.createElement("dialog"));
      dialog.style.cssText = "width:100vw;height:100vh;max-width:none;max-height:none;margin:0;border:0";
      dialog.showModal();
    });
    await seen("over a modal dialog of the page");
    await page.evaluate(() => {
      document.querySelector("dialog").close();
      document.documentElement.style.transform = "translateZ(0)";
      document.documentElement.style.zoom = "1.5";
      window.scrollTo(0, 400);
    });
    await seen("on a zoomed and transformed page");
    await page.close();
  });

  await test("visit: switched off in the settings, the pill and the banner stay away at once", async () => {
    await endAll();
    const page = await openVisit("/page-light");
    await untilOverlay(page, hasPill, "pill");
    const options = await context.newPage();
    await options.goto(`${EXT}/options.html#fx`);
    await options.locator('.view[data-view=fx]').waitFor({ state: "visible" });
    await shot(options, "options-fx");
    await options.locator("[data-fx=pill]").uncheck();
    await options.locator("[data-fx=milestones]").uncheck();
    await untilOverlay(page, (h) => !hasPill(h), "pill off");
    await setRemaining(61_000);
    await page.waitForTimeout(2000);
    assert.ok(!(await overlay(page)).html.includes('class="banner'));
    await options.locator("[data-fx=pill]").check();
    await untilOverlay(page, hasPill, "pill on again");
    await options.locator("[data-fx=motion]").uncheck();
    await untilOverlay(page, (h) => h.includes('class="layer still"'), "still");
    await options.close();
    await page.close();
  });

  await test("visit: the page's CSS does not reach the overlay, and a script that throws it out is not fought forever", async () => {
    await endAll();
    const page = await openVisit("/page-hostile");
    const view = await untilOverlay(page, hasPill, "pill on a hostile page");
    await page.waitForTimeout(400);
    const box = await view.box("pill");
    assert.ok(box && box.width > 60 && box.height > 25, JSON.stringify(box));
    await page.goto(`${VISIT}/page-remover`);
    await page.waitForTimeout(3000);
    const removed = await page.evaluate(() => window.removed);
    assert.ok(removed >= 2 && removed <= 6, `removed ${removed} times`);
    await page.close();
    await endAll();
    await setFx({});
  });

  // ---- Risk hours ----------------------------------------------------------------------------------
  const SHOTS = process.env.DOPADAM_E2E_SHOTS ?? "";
  const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const DAY_MS = 86_400_000;

  /** Writes events straight into the extension's storage, then stops its worker so the next message re-reads them. */
  async function seedEvents(events) {
    let seen = "no answer";
    // A slow machine can leave a stale worker handle or a pending write of the old state: try the whole sequence again.
    for (let attempt = 0; attempt < 5; attempt++) {
      // Written from an extension page (a service worker handle can die under us on a slow machine), then the
      // workers are stopped so that the next message makes a fresh one read the stored state.
      const page = await context.newPage();
      try {
        await page.goto(`${EXT}/popup.html`);
        await page.evaluate(async (list) => {
          const { state } = await chrome.storage.local.get("state");
          state.events = list;
          await chrome.storage.local.set({ state });
        }, events);
        const cdp = await context.newCDPSession(page);
        await cdp.send("ServiceWorker.enable");
        await cdp.send("ServiceWorker.stopAllWorkers");
      } catch (err) {
        seen = String(err?.message ?? err);
        continue;
      } finally {
        await page.close().catch(() => undefined);
      }
      for (let i = 0; i < 50; i++) {
        const view = await send({ type: "options:get" }).catch(() => null);
        const total = view?.ok ? view.risk.heatmap.flat().reduce((a, c) => a + c.opens, 0) : -1;
        seen = `${total} of ${events.length} events in the heat map`;
        if (total === events.length) return;
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    throw new Error(`the extension did not load the seeded events (${seen})`);
  }

  await test("risk hours: set-up (no study rule, default friction, empty log)", async () => {
    const view = await send({ type: "options:get" });
    for (const rule of view.studyRules) assert.deepEqual(await send({ type: "study:deleteRule", id: rule.id, confirmed: true }), { ok: true });
    assert.deepEqual(await send({ type: "options:setFriction", lockSeconds: [5, 10, 20, 30], budgetMinutes: 90, confirmed: true }), { ok: true });
    assert.deepEqual(await send({ type: "options:clearLog", confirmed: true }), { ok: true });
    assert.deepEqual((await send({ type: "options:get" })).risk.windows, []);
  });

  await test("risk hours: without a window the first warning is level 0 and has no risk line", async () => {
    const page = await openBlocked2("/risk-off");
    assert.match(await page.locator("#meta").textContent(), /Lần thứ 1 .* khóa 5 giây/);
    assert.equal(await page.locator("#risk-note").isHidden(), true);
    await page.close();
  });

  await test("risk hours: the heat map and the suggestion render from seeded events, and the button adds the window", async () => {
    assert.deepEqual(await send({ type: "options:clearLog", confirmed: true }), { ok: true });
    // Weekday evenings of the last 13 days: 21:30 (Vào) and 22:30 (Thoát); a few afternoon opens on any day.
    const events = [];
    let weekdays = 0;
    let tuesdays = 0;
    for (let k = 1; k <= 13; k++) {
      const day = new Date(Date.now() - k * DAY_MS);
      const at = (h, m) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
      const dow = day.getDay(); // 0 = Sunday
      const add = (shownAt, decision) =>
        events.push({
          id: `seed-${events.length}`, object: "youtube.com", tag: "entertainment", url: "https://www.youtube.com/", level: 0,
          lockSeconds: 5, n: 0, shownAt, studyLabel: null, decision, decidedAt: shownAt + 8000, allowMinutes: null, activity: null, activityMinutes: null,
        });
      if (dow >= 1 && dow <= 5) {
        weekdays++;
        if (dow === 2) tuesdays++;
        add(at(21, 30), "enter");
        add(at(22, 30), "exit");
      }
      if (k % 3 === 0) add(at(13, 10), "exit");
    }
    await seedEvents(events);

    const page = await context.newPage();
    await page.setViewportSize({ width: 1000, height: 900 });
    await page.goto(`${EXT}/options.html#risk`);
    const risk = page.locator("#risk");
    await risk.locator("#heatmap .heat-cell").first().waitFor();
    assert.equal(await risk.locator("#heatmap .heat-cell").count(), 7 * 24);
    assert.equal(await risk.locator("#risk-subtitle").textContent(), "2 tuần gần nhất. Ô càng đậm, bạn càng hay mở giải trí vào giờ đó.");
    const tuesday22 = risk.locator(`#heatmap .heat-cell[aria-label="Thứ 3, 22 giờ: ${tuesdays} lần mở, 0 lần Vào"]`);
    assert.equal(await tuesday22.count(), 1);
    assert.equal(await tuesday22.getAttribute("title"), `Thứ 3, 22 giờ: ${tuesdays} lần mở, 0 lần Vào`);
    assert.equal(await risk.locator('#heatmap .heat-cell[data-shade="4"]').count() > 0, true);
    assert.equal(await risk.locator('#heatmap .heat-cell[data-shade="0"]').count() > 100, true);
    assert.equal(
      await risk.locator("#risk-suggestion-text").textContent(),
      `Hay mở nhất: 21:00–23:00, thứ 2 đến thứ 6 (${2 * weekdays} lần mở, ${weekdays} lần Vào).`,
    );
    assert.equal(await risk.locator("#risk-list li").textContent(), "Chưa có khung nào.");
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await risk.screenshot({ path: join(SHOTS, "options-risk-desktop.png") });
    }
    await page.setViewportSize({ width: 360, height: 800 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "the options page scrolls sideways at 360 px");
    assert.equal(await page.evaluate(() => document.querySelector("#heatmap").scrollWidth <= document.querySelector("#heatmap").clientWidth), true);
    if (SHOTS) await risk.screenshot({ path: join(SHOTS, "options-risk-360.png") });
    await page.setViewportSize({ width: 1000, height: 900 });

    await risk.locator("#risk-add").click();
    await risk.locator("#risk-list li", { hasText: "21:00–23:00 · thứ 2 đến thứ 6 · thời gian chờ dài hơn một cấp" }).waitFor();
    assert.equal((await send({ type: "options:get" })).risk.windows.length, 1);
    // Every other block with enough opens (20:00-22:00, 22:00-24:00) touches the new window, so nothing is left to suggest.
    assert.equal(await risk.locator("#risk-suggestion-text").textContent(), "Chưa có khung giờ nào nổi bật.");
    await page.close();
  });

  await test("risk hours: a window covering now locks the first warning for the level-1 time and shows the line", async () => {
    const now = new Date();
    const windows = [
      { id: "e2e", days: [1, 2, 3, 4, 5, 6, 7], start: hhmm(new Date(now.getTime() - 3_600_000)), end: hhmm(new Date(now.getTime() + 3_600_000)) },
    ];
    // Replacing the seeded window may or may not drop coverage (it depends on the time of day), so confirm.
    assert.deepEqual(await send({ type: "options:setRiskWindows", windows, confirmed: true }), { ok: true });
    assert.deepEqual(await send({ type: "options:clearLog", confirmed: true }), { ok: true });
    const page = await openBlocked2("/risk-on");
    assert.match(await page.locator("#meta").textContent(), /Lần thứ 1 .* khóa 10 giây/);
    assert.equal(await page.locator("#risk-note").isVisible(), true);
    assert.equal(
      await page.locator("#risk-note").textContent(),
      "Đây là khung giờ bạn hay mở giải trí nên thời gian chờ dài hơn một cấp.",
    );
    assert.match(await page.locator("#enter").textContent(), /^Vào \(\d+\)$/);
    await page.close();
  });

  await test("risk hours: removing a window asks for the 60-second confirmation", async () => {
    const page = await context.newPage();
    await page.goto(`${EXT}/options.html#risk`);
    const item = page.locator("#risk-list li");
    assert.equal(await item.count(), 1);
    await item.locator("button", { hasText: "Gỡ" }).click();
    const modal = page.locator(".modal");
    await modal.waitFor({ state: "visible" });
    assert.match(await modal.textContent(), /Chờ \d+ giây/);
    assert.match(await modal.textContent(), /Gỡ khung giờ nguy cơ/);
    assert.equal(await modal.locator("input").isDisabled(), true);
    await modal.locator("button", { hasText: "Giữ nguyên bảo vệ" }).click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator("#risk-list li").count(), 1);
    assert.equal((await send({ type: "options:get" })).risk.windows.length, 1);
    await page.close();
  });

  await test("risk hours: the last window can be removed once confirmed, and the level drops back", async () => {
    assert.deepEqual(await send({ type: "options:setRiskWindows", windows: [], confirmed: false }), { ok: false, error: "needs-confirm" });
    assert.deepEqual(await send({ type: "options:setRiskWindows", windows: [], confirmed: true }), { ok: true });
    assert.deepEqual(await send({ type: "options:clearLog", confirmed: true }), { ok: true });
    const page = await openBlocked2("/risk-gone");
    assert.match(await page.locator("#meta").textContent(), /Lần thứ 1 .* khóa 5 giây/);
    assert.equal(await page.locator("#risk-note").isHidden(), true);
    await page.close();
  });
} finally {
  await context.close();
  server.close();
  rmSync(profile, { recursive: true, force: true });
  rmSync(dist, { recursive: true, force: true });
  if (browserHome) rmSync(browserHome, { recursive: true, force: true });
}

async function openBlocked2(path) {
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${PORT}${path}`).catch(() => undefined);
  await page.waitForURL((u) => u.href.startsWith(`${EXT}/warning.html`), { timeout: 10_000 });
  await page.locator("#choice[data-ready]").waitFor({ state: "visible" });
  return page;
}

console.log(failures ? `\n${failures} test(s) failed` : "\nAll end-to-end tests passed");
process.exit(failures ? 1 : 0);
