// Navigation, player and long-list checks in Chromium, with demo videos and no network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { FAKE_YT } from "./fake-yt.js";

const ORIGIN = "http://onthisday.test";
const videos = Array.from({ length: 400 }, (_, i) => ({ id: `vid${String(i).padStart(8, "0")}`,
  title: `${2015 + (i % 10)} ${String(1 + (i % 12)).padStart(2, "0")} 15 clip ${i}`, thumb: "", length: 400, short: i % 5 === 0 }));
const library = { playlist: "UU", syncedAt: 9e12, fullAt: 9e12, videos, selectedPlaylist: null };
let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser.close());

async function open(t, hash = "", replies = {}, screen = { viewport: { width: 1280, height: 800 } }) {
  const page = await browser.newPage(screen);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  if (screen.init) await page.addInitScript(screen.init);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (screen.fakeYT && url.href === "https://www.youtube.com/iframe_api") return route.fulfill({ contentType: "text/javascript", body: FAKE_YT });
    if (url.origin !== ORIGIN) return route.abort();
    const reply = { "/api/library": () => ({ json: library }), "/api/settings": () => ({ json: { connected: true } }),
      "/api/channel": () => ({ json: null }), ...replies }[url.pathname];
    if (reply) return route.fulfill(reply(route));
    const path = fileURLToPath(new URL(`../public${url.pathname === "/" ? "/index.html" : url.pathname}`, import.meta.url));
    return url.pathname.startsWith("/api/") || !existsSync(path) ? route.fulfill({ status: 404, json: { error: "Not found" } }) : route.fulfill({ path });
  });
  await page.goto(`${ORIGIN}/${hash}`);
  return page;
}
const rows = (page) => page.locator("#results .video-wrap").count();

test("long lists load in batches and Back restores the place", async (t) => {
  const page = await open(t, "#all");
  await page.waitForSelector(".video-wrap");
  assert.ok(await rows(page) < 400);
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 20000); await page.waitForTimeout(250); }
  const loaded = await rows(page), y = await page.evaluate(() => scrollY);
  assert.ok(loaded > 60);
  await page.click('.side [data-at="history"]');
  await page.goBack();
  await page.waitForTimeout(300);
  assert.ok(await rows(page) >= loaded);
  assert.ok(Math.abs(await page.evaluate(() => scrollY) - y) < 100);
});

test("watch page, miniplayer, search, Shorts and Home all open", async (t) => {
  const page = await open(t, "#all");
  await page.locator("#results .video").first().click();
  await page.waitForSelector(".watch-grid .yt-suggest");
  assert.match(page.url(), /#tube\/watch\//);
  await page.goBack();
  await page.waitForSelector("#dock.mini");
  await page.fill("#search", "clip 7");
  await page.waitForSelector("#results .video-wrap");
  await page.click('.side [data-at="shorts"]');
  await page.waitForSelector(".short-slide");
  assert.ok(await page.locator(".short-slide").count() < 80);
  await page.click('.side [data-at="home"]');
  await page.waitForSelector(".at-wrap");
});

test("a failed sync offers Retry, even for a reply that is not JSON", async (t) => {
  let fail = true;
  const page = await open(t, "#all", { "/api/library": () => fail ? { status: 502, body: "<html>bad gateway</html>" } : { json: library } });
  await page.waitForSelector("#notice-sync button");
  fail = false;
  await page.click("#notice-sync button");
  await page.waitForSelector(".video-wrap");
  assert.equal(await page.locator("#notice-sync").count(), 0);
});

test("a cut library says what was left out", async (t) => {
  const page = await open(t, "#all", { "/api/library": () => ({ json: { ...library, cut: { videos: 12, playlist: 0, examples: ["Left out one"] } } }) });
  await page.waitForSelector("#notice-limit");
  assert.match(await page.textContent("#notice-limit"), /12 videos.*Left out one/s);
});

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const lists = [{ id: "PLaaaaaaaaaa", title: "First list", syncedAt: 1, videos: videos.slice(1, 4) },
  { id: "PLbbbbbbbbbb", title: "Second list", syncedAt: 1, videos: videos.slice(6, 8) }];
const secret = videos.map((v, i) => i === 0 || i === 1 ? { ...v, private: true } : v);
const mine = { "/api/library": () => ({ json: { ...library, videos: secret, playlists: lists } }),
  "/api/activity": () => ({ json: { w: { [videos[2].id]: [5, 1] } } }) };

test("phone: Shorts buttons sit below the video, and a private Short offers YouTube", async (t) => {
  const page = await open(t, `#tube/shorts/${videos[0].id}`, mine, phone);
  await page.waitForSelector(".short-slide.active .private-panel a");
  const video = await page.locator(".short-slide.active .short-player").boundingBox();
  const buttons = await page.locator(".short-slide.active .short-actions").boundingBox();
  assert.ok(buttons.y >= video.y + video.height && buttons.y + buttons.height <= 844 - 62);
  await page.screenshot({ path: "/tmp/shorts.png" });
});

test("phone: private video, labelled buttons, thumbnails with height, and the You page", async (t) => {
  const page = await open(t, `#tube/watch/${videos[1].id}`, mine, phone);
  await page.waitForSelector("#dock .private-panel");
  assert.ok(await page.locator(".yt-actions .lbl").first().isVisible());
  await page.screenshot({ path: "/tmp/watch.png" });
  await page.click("#youTab");
  await page.waitForSelector(".playlist-cards a");
  assert.equal(await page.locator(".playlist-cards a").count(), 2);
  await page.waitForFunction(() => document.querySelector("#atBody").textContent.includes("Liked videos"));
  assert.ok((await page.locator(".at-thumb img").first().boundingBox()).height > 50);
  await page.screenshot({ path: "/tmp/you.png" });
});

test("year and month chips survive Back, and the calendar opens a day", async (t) => {
  const page = await open(t, "#tube", mine);
  await page.click('.period-chips button:text-is("2021")');
  await page.click('.period-chips button:text-is("May")');
  assert.match(page.url(), /#tube\/y\/2021\/05$/);
  await page.locator(".at-card").first().click();
  await page.goBack();
  await page.waitForSelector('.period-chips button[aria-pressed="true"]:text-is("May")');
  await page.click('.side [data-at="calendar"]');
  await page.click(".cal-grid button:not([disabled])");
  assert.match(page.url(), /#date\/\d{4}-\d{2}-15$/);
});

test("search suggestions work by keyboard, and playlists open and remove one by one", async (t) => {
  let saved = { ...library, playlists: lists };
  const page = await open(t, "#all", { "/api/library": (route) => {
    if (route.request().method() === "PUT") { saved = route.request().postDataJSON(); return { json: { ok: true } }; }
    return { json: saved };
  } });
  await page.waitForSelector(".video-wrap");
  await page.keyboard.press("/");
  await page.keyboard.type("clip 123");
  await page.waitForSelector("#suggest li");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.waitForSelector(".watch-grid");
  await page.click("#search");
  await page.fill("#search", "");
  await page.waitForSelector('#suggest li:has-text("clip 123")');
  await page.keyboard.press("Escape");
  await page.locator("#search").blur();
  await page.click("#menu");
  await page.click('.side [data-view="playlist"]');
  await page.click('.playlist-cards a:has-text("Second list")');
  await page.waitForSelector("#results .video-wrap");
  assert.equal(await rows(page), 2);
  await page.click("#playlistRemove");
  await page.waitForSelector(".playlist-cards a");
  assert.deepEqual(saved.playlists.map((p) => p.title), ["First list"]);
});

test("light theme: every duration badge has white text", async (t) => {
  const page = await open(t, "#all", {}, { viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  const white = (selector) => page.locator(selector).first().evaluate((n) => getComputedStyle(n).color);
  await page.waitForSelector(".thumb b");
  assert.equal(await white(".thumb b"), "rgb(255, 255, 255)");
  await page.locator("#results .video").first().click();
  await page.waitForSelector(".yt-s-thumb b");
  assert.equal(await white(".yt-s-thumb b"), "rgb(255, 255, 255)");
  await page.click('.tabbar button, #menu');
  await page.evaluate(() => { location.hash = "#tube/history"; });
  await page.waitForSelector(".hist-thumb b");
  assert.equal(await white(".hist-thumb b"), "rgb(255, 255, 255)");
});

for (const [connected, width] of [[false, 360], [true, 390]]) test(`phone ${width}: search opens full width, and the menu has Theme, Sync, Settings and Lock`, async (t) => {
  const page = await open(t, "#all", { "/api/settings": () => ({ json: { connected } }) }, { viewport: { width, height: 800 }, hasTouch: true, isMobile: true });
  await page.waitForSelector(".video-wrap");
  const fits = () => page.evaluate(() => [...document.querySelectorAll("header button, header a, header input")]
    .filter((n) => n.getClientRects().length && !n.closest(".menu-pop"))
    .every((n) => { const r = n.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 43.5; }));
  assert.ok(await fits());
  await page.click("#searchOpen");
  const box = await page.locator("#searchform").boundingBox();
  assert.ok(box.width >= width - 80 && box.x + box.width <= width);
  assert.ok(await fits());
  await page.keyboard.type("clip 7");
  await page.waitForSelector("#results .video-wrap");
  await page.click("#searchBack");
  await page.waitForSelector("#searchOpen");
  assert.match(page.url(), /#all$/);
  await page.click("#avatarBtn");
  for (const name of ["Theme", "Sync now", "Settings", "Lock"]) assert.ok(await page.locator("#accountMenu").getByText(name).isVisible(), name);
  assert.equal(await page.locator("#accountMenu").getByText("Sign out of YouTube").isVisible(), connected);
  const theme = () => page.evaluate(() => localStorage.getItem("onthisday.theme"));
  await page.click("#menuTheme");
  assert.equal(await theme(), "light");
});

const landscape = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };
const inside = async (page, selector, height = 390, width = 844) => (await page.locator(selector).evaluateAll((all) => all.map((n) => n.getBoundingClientRect().toJSON())))
  .every((r) => r.width > 0 && r.left >= 0 && r.right <= width && r.top >= 0 && r.bottom <= height + 0.5);

test("landscape phone: side rail, and the player, Shorts controls and calendar fit the height", async (t) => {
  const page = await open(t, `#tube/watch/${videos[1].id}`, mine, landscape);
  await page.waitForSelector("#dock .private-panel");
  assert.equal(await page.locator(".side").isVisible(), false);
  const rail = await page.locator(".tabbar").boundingBox();
  assert.ok(rail.width < 100 && rail.x === 0 && rail.height > 250);
  assert.ok(await inside(page, "#dock"), "player fits");
  await page.goto(`${ORIGIN}/#tube/shorts/${videos[5].id}`);
  await page.waitForSelector(".short-slide.active .short-act");
  assert.ok(await inside(page, ".short-slide.active :is(.short-player,.short-act,.short-step)"), "Shorts controls fit");
  await page.goto(`${ORIGIN}/#tube/calendar/2024-12`);
  await page.waitForSelector(".cal-grid button");
  assert.ok(await inside(page, ".cal-grid button"), "a whole month fits");
  await page.click("#menu");
  assert.ok(await page.locator('.side [data-view="all"]').isVisible());
});

for (const [name, screen] of [["portrait", { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }], ["landscape", landscape]])
  test(`phone ${name}: controls are at least 44px and nothing scrolls sideways`, async (t) => {
    const page = await open(t, "#tube", mine, screen);
    for (const hash of ["#tube", "#all", `#tube/watch/${videos[2].id}`, `#tube/shorts/${videos[5].id}`, "#tube/you", "#tube/calendar", "#playlist", "#tube/history", "#tube/later"]) {
      await page.goto(`${ORIGIN}/${hash}`);
      await page.waitForTimeout(250);
      const bad = await page.evaluate(() => [...document.querySelectorAll("button,a[href],input:not([type=checkbox]),select")]
        .filter((n) => { const r = n.getBoundingClientRect(); return r.width && !n.closest("p,.side-note") && getComputedStyle(n).visibility !== "hidden"
          && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && (r.width < 43.5 || r.height < 43.5); })
        .map((n) => `${n.tagName}.${n.className} ${n.textContent.slice(0, 20)}`));
      assert.deepEqual(bad, [], hash);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), hash);
    }
  });

const vid = (i) => videos[i].id;
const fake = (screen, init = "") => ({ ...screen, fakeYT: true, init });
const last = (page) => page.evaluate(() => { const p = window.__yt.at(-1); return { id: p.id, state: p.state, muted: p.muted }; });
const playing = (page, id) => page.waitForFunction((want) => window.__yt?.some((p) => (!want || p.id === want) && p.state === 1 && p.frame.isConnected), id);
const queueOf = (ids, all = videos) => ({ "/api/library": () => ({ json: { ...library, videos: all, playlists: [{ id: "PLqqqqqqqqqq", title: "Queue", syncedAt: 1, videos: ids.map((i) => all[i]) }] } }) });

test("phone Shorts: one tap pauses, own play and sound buttons, and swiping works over the video", async (t) => {
  const page = await open(t, `#tube/shorts/${vid(5)}`, {}, fake(phone));
  await playing(page);
  const stage = await page.locator(".short-slide.active .short-player").boundingBox();
  const x = stage.x + stage.width / 2, y = stage.y + stage.height / 2;
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).closest(".short-touch") !== null, [x, y]), true);
  await page.touchscreen.tap(x, y);
  assert.equal((await last(page)).state, 2);
  await page.click(".short-slide.active .short-play");
  assert.equal((await last(page)).state, 1);
  await page.click(".short-slide.active .short-sound");
  assert.equal((await last(page)).muted, true);
  const before = page.url();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, at) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at === undefined ? [] : [{ x, y: at }] });
  await touch("touchStart", y + 180);
  for (let i = 1; i <= 10; i++) { await touch("touchMove", y + 180 - i * 45); await page.waitForTimeout(16); }
  await touch("touchEnd");
  await page.waitForFunction((url) => location.href !== url, before);
});

test("phone Shorts: blocked autoplay says Tap to play, and a tap starts it", async (t) => {
  const page = await open(t, `#tube/shorts/${vid(5)}`, {}, fake(phone, "window.__noSound = true"));
  await page.getByText("Tap to play").waitFor();
  await page.locator(".short-slide.active .short-touch").tap();
  await playing(page);
  assert.equal((await last(page)).muted, true);
});

test("a video that cannot play offers YouTube and Next, on the watch page and in Shorts", async (t) => {
  const page = await open(t, `#tube/watch/${vid(1)}/list/PLqqqqqqqqqq`, queueOf([1, 2]), fake({ viewport: { width: 1280, height: 800 } }, `window.__errors = { ${vid(1)}: 150, ${vid(5)}: 100 }`));
  await page.waitForSelector("#dock .private-panel a");
  await page.click('#dock .private-panel button:text-is("Next")');
  await playing(page, vid(2));
  assert.equal(await page.locator("#dock .private-panel").count(), 0);
  await page.goto(`${ORIGIN}/#tube/shorts/${vid(5)}`);
  await page.waitForSelector(".short-slide.active .private-panel a");
});

test("autoplay skips a video that cannot play", async (t) => {
  const page = await open(t, `#tube/watch/${vid(1)}/list/PLqqqqqqqqqq`, queueOf([1, 2, 3]), fake({ viewport: { width: 1280, height: 800 } }, `window.__errors = { ${vid(2)}: 150 }`));
  await playing(page, vid(1));
  await page.evaluate(() => window.__yt[0].set(0));
  await playing(page, vid(3));
  assert.match(page.url(), new RegExp(vid(3)));
});

test("phone: a private video does not halt the queue, and a successful try is remembered", async (t) => {
  const page = await open(t, `#tube/watch/${vid(2)}/list/PLqqqqqqqqqq`, queueOf([2, 1, 3, 0], secret), fake(phone));
  await playing(page, vid(2));
  await page.evaluate(() => window.__yt[0].set(0));
  await playing(page, vid(3));
  await page.goto(`${ORIGIN}/#tube/watch/${vid(1)}`);
  await page.click('#dock .private-panel button:text-is("Try playing here")');
  await playing(page, vid(1));
  await page.goto(`${ORIGIN}/#tube/watch/${vid(0)}`);
  await page.reload();
  await playing(page, vid(0));
  assert.equal(await page.locator(".private-panel").count(), 0);
});

test("offline shows a screen with Try again; only static files are cached, and Lock clears them", async (t) => {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    const replies = { "/api/library": library, "/api/settings": { connected: true }, "/api/channel": null };
    if (path in replies) return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(replies[path]));
    const file = fileURLToPath(new URL(`../public${path === "/" || path === "/logout" ? "/index.html" : path}`, import.meta.url));
    if (path.startsWith("/api/") || !existsSync(file)) return res.writeHead(404).end("{}");
    const type = { html: "text/html", js: "text/javascript", css: "text/css", png: "image/png" }[file.split(".").pop()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type }).end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const context = await browser.newContext(phone), page = await context.newPage();
  const stop = () => { server.closeAllConnections(); server.close(); };
  t.after(async () => { await context.close(); if (server.listening) stop(); });
  await context.route((url) => url.hostname !== "127.0.0.1", (route) => route.abort());
  const origin = `http://127.0.0.1:${server.address().port}`;
  await page.goto(origin);
  const cached = () => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat().sort());
  await page.waitForFunction(async () => navigator.serviceWorker.controller && (await caches.keys()).length);
  await page.waitForTimeout(200);
  assert.deepEqual(await cached(), ["/icon-192.png", "/style.css"]);
  await page.goto(`${origin}/logout`);
  await page.goto(origin);
  await page.waitForFunction(async () => (await caches.keys()).length);
  await page.click("#avatarBtn");
  await page.evaluate(() => document.querySelector('#accountMenu a[href="/logout"]').addEventListener("click", (e) => e.preventDefault()));
  await page.click('#accountMenu a[href="/logout"]');
  await page.waitForFunction(async () => !(await caches.keys()).length);
  stop();
  await page.reload();
  await page.getByText("You’re offline").waitFor();
  assert.ok(await page.getByRole("button", { name: "Try again" }).isVisible());
});
