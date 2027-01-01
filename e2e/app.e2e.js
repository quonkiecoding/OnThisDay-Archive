// Navigation, player and long-list checks in Chromium (BROWSER=webkit for Safari's engine), with demo videos and no network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import * as engines from "playwright";
import { empty, merge } from "../public/merge.js";
import { FAKE_YT } from "./fake-yt.js";

const ORIGIN = "http://onthisday.test";
const videos = Array.from({ length: 400 }, (_, i) => ({ id: `vid${String(i).padStart(8, "0")}`,
  title: `${2015 + (i % 10)} ${String(1 + (i % 12)).padStart(2, "0")} 15 clip ${i}`, thumb: "", length: 400, short: i % 5 === 0 }));
const library = { playlist: "UU", syncedAt: 9e12, fullAt: 9e12, videos, selectedPlaylist: null };
let browser;
before(async () => { browser = await engines[process.env.BROWSER || "chromium"].launch(); });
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

test("watch page, miniplayer, search and Home all open", async (t) => {
  const page = await open(t, "#all");
  await page.locator("#results .video").first().click();
  await page.waitForSelector(".watch-grid .yt-suggest");
  assert.match(page.url(), /#tube\/watch\//);
  await page.goBack();
  await page.waitForSelector("#dock.mini");
  await page.fill("#search", "clip 7");
  await page.waitForSelector("#results .video-wrap");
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

test("Shorts are regular videos: no Shorts buttons, and old links open the watch page", async (t) => {
  const page = await open(t, `#tube/shorts/${videos[5].id}`, {}, phone);
  await page.waitForSelector(".watch-grid");
  assert.match(await page.locator("#dock iframe").getAttribute("src"), new RegExp(`/embed/${videos[5].id}`));
  assert.equal(await page.locator('[data-at="shorts"], [data-chip="shorts"], .short-card').count(), 0);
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

test("landscape phone: side rail, and the player and calendar fit the height", async (t) => {
  const page = await open(t, `#tube/watch/${videos[1].id}`, mine, landscape);
  await page.waitForSelector("#dock .private-panel");
  assert.equal(await page.locator(".side").isVisible(), false);
  const rail = await page.locator(".tabbar").boundingBox();
  assert.ok(rail.width < 100 && rail.x === 0 && rail.height > 250);
  assert.ok(await inside(page, "#dock"), "player fits");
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
const last = (page) => page.evaluate(() => { const p = window.__yt.findLast((p) => p.frame.closest(".short-slide.active")) || window.__yt.at(-1); return { id: p.id, state: p.state, muted: p.muted }; });
const playing = (page, id) => page.waitForFunction((want) => window.__yt?.some((p) => (!want || p.id === want) && p.state === 1 && p.frame.isConnected), id);
const queueOf = (ids, all = videos) => ({ "/api/library": () => ({ json: { ...library, videos: all, playlists: [{ id: "PLqqqqqqqqqq", title: "Queue", syncedAt: 1, videos: ids.map((i) => all[i]) }] } }) });

test("a video that cannot play offers YouTube and Next, on the watch page", async (t) => {
  const page = await open(t, `#tube/watch/${vid(1)}/list/PLqqqqqqqqqq`, queueOf([1, 2]), fake({ viewport: { width: 1280, height: 800 } }, `window.__errors = { ${vid(1)}: 150, ${vid(5)}: 100 }`));
  await page.waitForSelector("#dock .private-panel a");
  await page.click('#dock .private-panel button:text-is("Next")');
  await playing(page, vid(2));
  assert.equal(await page.locator("#dock .private-panel").count(), 0);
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
  await Promise.all([page.waitForURL(`${origin}/logout`), page.evaluate(() => document.querySelector("#accountMenu .lock-form").submit())]);
  await page.goto(origin);
  await page.waitForFunction(async () => (await caches.keys()).length);
  await page.click("#avatarBtn");
  await page.evaluate(() => document.querySelector("#accountMenu .lock-form").addEventListener("submit", (e) => e.preventDefault()));
  await page.click("#accountMenu .lock-form button");
  await page.waitForFunction(async () => !(await caches.keys()).length);
  stop();
  await page.reload();
  await page.getByText("You’re offline").waitFor();
  assert.ok(await page.getByRole("button", { name: "Try again" }).isVisible());
});

test("clearing watch history can be undone", async (t) => {
  const page = await open(t, "#tube/history", { "/api/activity": () => ({ json: { h: { [videos[1].id]: [1000, 1] } } }) });
  await page.waitForSelector(".hist-row");
  await page.getByText("Clear all watch history").click();
  assert.equal(await page.locator(".hist-row").count(), 0);
  await page.click("#ytToast button");
  await page.waitForSelector(".hist-row");
});

test("the You page shows the last sync and an error", async (t) => {
  const page = await open(t, "#tube/you", { "/api/activity": () => ({ json: {} }) });
  await page.getByText(/Last synced/).waitFor();
  const bad = await open(t, "#tube/you", { "/api/activity": () => ({ status: 500, json: { error: "Storage is down" } }) });
  await bad.getByText(/Sync error: Storage is down/).waitFor();
});

test("Settings exports a file and imports it", async (t) => {
  const puts = [];
  const page = await open(t, "settings.html", { "/api/settings": () => ({ json: { connected: true, saved: true, id: "", redirect: "" } }), "/api/activity": (route) => {
    if (route.request().method() === "PUT") puts.push(route.request().postDataJSON());
    return { json: { w: { [videos[1].id]: [5, 1] } } }; } });
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#export")]);
  await page.setInputFiles("#import", await download.path());
  await page.getByText("Imported.").waitFor();
  assert.deepEqual(puts[0].w, { [videos[1].id]: [5, 1] });
});

// One server copy of the activity, merged the way the Worker does it.
const server = () => {
  let doc = empty();
  return { get doc() { return doc; }, replies: { "/api/activity": (route) => {
    if (route.request().method() === "PUT") doc = merge(doc, route.request().postDataJSON());
    return { json: doc };
  } } };
};
const saveLater = async (page, n) => {
  await page.locator("#results .card-more").nth(n).click();
  await page.click('.card-menu button:text-is("Save to Watch later")');
};
const leave = (page) => page.evaluate(() => dispatchEvent(new Event("pagehide")));
const until = async (check) => { for (let i = 0; i < 50 && !check(); i++) await new Promise((r) => setTimeout(r, 100)); assert.ok(check()); };

test("two devices: what one saves, the other shows", async (t) => {
  const shared = server();
  const a = await open(t, "#all", shared.replies), b = await open(t, "#all", shared.replies, phone);
  await a.waitForSelector("#results .card-more");
  await saveLater(a, 0);
  await leave(a);
  await until(() => Object.keys(shared.doc.w).length === 1);
  await b.goto(`${ORIGIN}/#tube/later`);
  await b.reload();
  await b.waitForSelector(".card-more");
  assert.equal(await b.locator(".card-more").count(), 1);
});

test("two tabs: changes from both reach the server", async (t) => {
  const shared = server(), context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  t.after(() => context.close());
  const tab = async () => {
    const page = await context.newPage();
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== ORIGIN) return route.abort();
      const reply = { "/api/library": () => ({ json: library }), "/api/settings": () => ({ json: { connected: true } }),
        "/api/channel": () => ({ json: null }), ...shared.replies }[url.pathname];
      if (reply) return route.fulfill(reply(route));
      const path = fileURLToPath(new URL(`../public${url.pathname === "/" ? "/index.html" : url.pathname}`, import.meta.url));
      return existsSync(path) ? route.fulfill({ path }) : route.fulfill({ status: 404, json: {} });
    });
    await page.goto(`${ORIGIN}/#all`);
    await page.waitForSelector("#results .card-more");
    return page;
  };
  const a = await tab(), b = await tab();
  await saveLater(a, 0);
  await saveLater(b, 1);
  await leave(a); await leave(b);
  await until(() => Object.keys(shared.doc.w).length === 2);
});

test("card menu: Escape closes it and focus returns to its button", async (t) => {
  const page = await open(t, "#all");
  const button = page.locator("#results .card-more").first();
  await button.click();
  await page.waitForSelector(".card-menu");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".card-menu").count(), 0);
  assert.ok(await button.evaluate((n) => n === document.activeElement));
});

test("popups: Escape and outside clicks close them, and only one is open", async (t) => {
  const page = await open(t, "#all");
  await page.waitForSelector("#results .video-wrap");
  await page.click("#filterBtn");
  await page.click("#avatarBtn");
  assert.equal(await page.locator("#filterPanel").isVisible(), false);
  await page.click("#library .bar", { position: { x: 1, y: 1 } });
  assert.equal(await page.locator("#accountMenu").isVisible(), false);
  await page.click('.side [data-view="playlist"]');
  await page.locator("#playlistModal").waitFor();
  for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
  assert.ok(await page.evaluate(() => !!document.activeElement.closest("#playlistModal")), "Tab stays inside");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#playlistModal").isVisible(), false);
});

test("Filter: order and length limit apply and survive a reload", async (t) => {
  const mixed = videos.slice(0, 6).map((v, i) => ({ ...v, short: false, length: [50, 500, 90, 200, 30, 700][i] }));
  const page = await open(t, "#short", { "/api/library": () => ({ json: { ...library, videos: mixed } }) });
  await page.click("#filterBtn");
  await page.click('.scope [data-scope="all"]');
  await page.selectOption("#shortLimit", "60");
  await page.click('[data-sort="long"]');
  await page.waitForFunction(() => document.querySelectorAll("#results .video-wrap").length === 2);
  await page.reload();
  await page.waitForSelector("#results", { state: "attached" });
  await page.click("#filterBtn");
  assert.equal(await page.locator("#shortLimit").inputValue(), "60");
  assert.equal(await page.locator('[data-sort="long"]').getAttribute("aria-pressed"), "true");
});

test("phone theme: the choice survives a reload and applies to Settings", async (t) => {
  const page = await open(t, "#all", { "/api/settings": () => ({ json: { connected: true, saved: true, id: "", redirect: "" } }) }, { ...phone, colorScheme: "dark" });
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  await page.click("#avatarBtn");
  await page.click("#menuTheme");
  assert.equal(await theme(), "light");
  await page.reload();
  assert.equal(await theme(), "light");
  await page.goto(`${ORIGIN}/settings.html`);
  assert.equal(await theme(), "light");
});

test("phone: autoplay gives up after five videos that cannot play", async (t) => {
  const ids = [1, 2, 3, 4, 6, 7, 8, 9];
  const locked = videos.map((v, i) => i > 1 && ids.includes(i) ? { ...v, private: true } : v);
  const page = await open(t, `#tube/watch/${vid(1)}/list/PLqqqqqqqqqq`, queueOf(ids, locked), fake(phone));
  await playing(page, vid(1));
  await page.evaluate(() => window.__yt[0].set(0));
  await page.waitForFunction((id) => location.hash.includes(id), vid(8));
  await page.waitForTimeout(2500); // a sixth skip would land on vid(9)
  assert.match(page.url(), new RegExp(vid(8)));
});

test("phone: Watch later shows a video that is only in a playlist", async (t) => {
  const only = { ...videos[0], id: "playlistonly", title: "2020 01 01 only in a playlist" };
  const page = await open(t, "#tube/later", { "/api/library": () => ({ json: { ...library, playlists: [{ id: "PLcccccccccc", title: "P", syncedAt: 1, videos: [only] }] } }),
    "/api/activity": () => ({ json: { w: { playlistonly: [5, 1] } } }) }, phone);
  await page.getByText("only in a playlist").first().waitFor();
});

test("10,000 videos: history, Watch later and the watch page stay quick", async (t) => {
  const many = Array.from({ length: 10000 }, (_, i) => ({ ...videos[1], id: `big${String(i).padStart(8, "0")}`, title: `${2015 + (i % 10)} 03 15 clip ${i}` }));
  const marks = Object.fromEntries(many.slice(-200).map((v, i) => [v.id, [1000 + i, 1]]));
  const page = await open(t, "#all", { "/api/library": () => ({ json: { ...library, videos: many } }), "/api/activity": () => ({ json: { h: marks, w: marks } }) });
  await page.waitForSelector("#results .video-wrap");
  for (const [hash, selector] of [["#tube/history", ".hist-row"], ["#tube/later", "#atBody .card-more"], [`#tube/watch/${many[9999].id}`, ".watch-grid .yt-suggest"]]) {
    const start = Date.now();
    await page.evaluate((h) => { history.pushState(null, "", h); dispatchEvent(new PopStateEvent("popstate")); }, hash);
    await page.waitForSelector(selector);
    const ms = Date.now() - start;
    t.diagnostic(`${hash.split("/")[1]}: ${ms} ms`);
    assert.ok(ms < 3000, `${hash} took ${ms} ms`);
  }
});

for (const [device, screen] of [["pc", { viewport: { width: 1280, height: 800 } }], ["phone", phone]])
  test(`${device} device tests: checks run, answers survive a reload, and the report downloads`, async (t) => {
    const page = await open(t, "testlab.html", { "/api/activity": () => ({ json: {} }) }, { ...screen, fakeYT: true });
    assert.equal(await page.locator(`[data-device="${device}"]`).getAttribute("aria-pressed"), "true");
    await page.click("#runAuto");
    await page.waitForFunction(() => !document.querySelector("#runAuto").disabled);
    assert.equal(await page.locator("#auto li").count(), 7);
    await page.locator('[data-item="theme"] label:has-text("Fail")').click();
    await page.fill('[data-item="theme"] .lab-note', "too dim");
    await page.reload();
    assert.ok(await page.locator('[data-item="theme"] input[value="fail"]').isChecked());
    const [download] = await Promise.all([page.waitForEvent("download"), page.click("#download")]);
    assert.match(download.suggestedFilename(), new RegExp(`^onthisday-test-${device}-`));
    const text = readFileSync(await download.path(), "utf8"), report = JSON.parse(text);
    assert.equal(report.manual.find((m) => m.id === "theme").note, "too dim");
    assert.equal(report.sync.server.history, 0);
    assert.doesNotMatch(text, /vid0000|clip \d/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `/tmp/lab-${device}.png` });
  });

test("phone: the Liked videos page lists every like, newest first", async (t) => {
  const likes = Object.fromEntries(videos.slice(0, 40).map((v, i) => [v.id, [100 + i, 1]]));
  const page = await open(t, "#tube/you", { "/api/activity": () => ({ json: { r: likes } }) }, phone);
  await page.locator('section:has(h2:text("Liked videos")) button:text-is("View all")').click();
  await page.waitForSelector("#atBody .at-grid .card-more");
  assert.match(page.url(), /#tube\/liked$/);
  assert.match(await page.locator("#atBody .card-more").first().getAttribute("aria-label"), /clip 39$/);
  await page.reload();
  await page.getByRole("heading", { name: "Liked videos" }).waitFor();
});

const now = new Date(), md = `${String(now.getMonth() + 1).padStart(2, "0")} ${String(now.getDate()).padStart(2, "0")}`;
for (const [name, hash, button] of [["a playlist", "#playlist/PLqqqqqqqqqq", "#playlistShuffle"], ["On this day", "", "#dayShuffle"]])
  test(`phone: shuffle plays ${name} as a queue of the same videos`, async (t) => {
    const all = videos.map((v, i) => i < 6 ? { ...v, title: `2020 ${md} today ${i}` } : v);
    const page = await open(t, hash, queueOf([0, 1, 2, 3, 4, 5], all), fake(phone));
    await page.click(button);
    await page.waitForSelector(".queue-list a");
    assert.match(page.url(), /\/list\/~shuffle$/);
    const titles = await page.locator(".queue-list a").allTextContents();
    assert.equal(titles.length, 6);
    assert.equal(titles.filter((s) => /today \d/.test(s)).length, 6);
    await page.reload();
    await page.waitForSelector(".queue-list a");
    assert.deepEqual((await page.locator(".queue-list a").allTextContents()).map((s) => s.match(/today \d/)[0]), titles.map((s) => s.match(/today \d/)[0]));
  });

test("phone: search keeps the chosen year while typing, and forgives a small typo", async (t) => {
  const page = await open(t, "#all", {}, phone);
  await page.waitForSelector("#results .video-wrap");
  await page.click("#searchOpen");
  await page.keyboard.type("clip");
  await page.keyboard.press("Enter");
  await page.click("#filterBtn");
  await page.selectOption("#year", "2019");
  await page.click("#search");
  await page.keyboard.type(" 4");
  assert.equal(await page.locator("#year").inputValue(), "2019");
  await page.fill("#search", "cilp 14");
  await page.getByText("Showing close matches").waitFor();
  assert.ok(await rows(page) > 0);
});

for (const [name, screen] of [["portrait", { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true }], ["landscape", landscape]])
  test(`phone ${name}: the calendar year view shows 12 months, rings today, and opens a month`, async (t) => {
    const page = await open(t, "#tube/calendar/2024-03", {}, screen);
    await page.click('button:text-is("Year view")');
    await page.waitForSelector(".year-grid button");
    assert.match(page.url(), /#tube\/calendar\/2024$/);
    assert.equal(await page.locator(".year-grid button").count(), 12);
    assert.equal(await page.locator(".year-grid i.now").count(), 1);
    assert.ok(await page.locator(".year-grid i:is(.heat-1,.heat-2,.heat-3)").count() > 0);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `/tmp/year-${screen.viewport.width}.png` });
    await page.click('.year-grid button[aria-label^="March"]');
    assert.match(page.url(), /2024-03$/);
    await page.screenshot({ path: `/tmp/month-${screen.viewport.width}.png` });
  });

test("phone: pick a playlist from your channel and add it", async (t) => {
  let saved = { ...library, playlists: [lists[0]] };
  const page = await open(t, "#playlist", {
    "/api/library": (route) => { if (route.request().method() === "PUT") { saved = route.request().postDataJSON(); return { json: { ok: true } }; } return { json: saved }; },
    "/api/playlists": () => ({ json: { next: "", playlists: [{ id: lists[0].id, title: "First list", count: 3 }, { id: "PLdddddddddd", title: "Trips with a very long name ".repeat(4), count: 2 }] } }),
    "/api/videos": () => ({ json: { playlistTitle: "Trips", next: "", total: 2, videos: videos.slice(10, 12) } }),
  }, phone);
  await page.click(".add-playlist");
  await page.click("#playlistPick");
  assert.ok(await page.locator('button[aria-label="Added First list"]').isDisabled());
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: "/tmp/pick.png" });
  await page.click('button[aria-label^="Add Trips"]');
  await page.waitForFunction(() => location.hash === "#playlist/PLdddddddddd");
  assert.deepEqual(saved.playlists.map((p) => p.title), ["First list", "Trips"]);
});

test("removing a playlist can be undone", async (t) => {
  let saved = { ...library, playlists: lists };
  const page = await open(t, `#playlist/${lists[0].id}`, { "/api/library": (route) => {
    if (route.request().method() === "PUT") { saved = route.request().postDataJSON(); return { json: { ok: true } }; }
    return { json: saved };
  } });
  await page.click("#playlistRemove");
  await page.click("#ytToast button");
  await page.waitForSelector('.playlist-cards a:has-text("First list")');
  assert.deepEqual(saved.playlists.map((p) => p.title), ["First list", "Second list"]);
});

// A fake Worker that keeps a version, so the page can be refused like the real one does.
const versioned = (start) => {
  const server = { library: { ...start, rev: 1 }, puts: 0 };
  server.route = (route) => {
    if (route.request().method() !== "PUT") return { json: server.library };
    const { base, since, ...body } = route.request().postDataJSON();
    server.puts++;
    if (base !== server.library.rev) return { status: 409, json: { error: "stale" } };
    server.library = { ...body, rev: base + 1 };
    return { json: { ok: true, rev: base + 1 } };
  };
  server.change = (next) => { server.library = { ...server.library, ...next, rev: server.library.rev + 1 }; };
  return server;
};
const back = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
const titles = (library) => library.playlists.map((p) => p.title);

test("coming back to the tab shows another device's playlists", async (t) => {
  const server = versioned({ ...library, playlists: [lists[0]] });
  const page = await open(t, "#playlist", { "/api/library": server.route });
  await page.waitForSelector('.playlist-cards a:has-text("First list")');
  server.change({ playlists: lists });
  await back(page);
  await page.waitForSelector('.playlist-cards a:has-text("Second list")');
  assert.equal(server.puts, 0);
});

test("a tab with an old list merges its change instead of overwriting", async (t) => {
  const server = versioned({ ...library, playlists: lists });
  const page = await open(t, `#playlist/${lists[0].id}`, { "/api/library": server.route });
  await page.waitForSelector("#results .video-wrap");
  server.change({ playlists: [...lists, { ...lists[0], id: "PLeeeeeeeeee", title: "From the laptop" }] });
  await page.click("#playlistRemove");
  await page.waitForSelector('.playlist-cards a:has-text("From the laptop")');
  assert.deepEqual(titles(server.library), ["Second list", "From the laptop"]);
});

const fifty = Array.from({ length: 50 }, (_, i) => ({ id: `PL${String(i).padStart(10, "0")}`, title: `List ${i}`, syncedAt: 1, videos: [videos[1]] }));
test("phone: a 51st playlist is refused with a reason, from a link and from the channel", async (t) => {
  const server = versioned({ ...library, playlists: fifty });
  let fetched = 0;
  const page = await open(t, "#playlist", { "/api/library": server.route,
    "/api/playlists": () => ({ json: { next: "", playlists: [{ id: "PLdddddddddd", title: "One more", count: 2 }] } }),
    "/api/videos": () => { fetched++; return { json: { playlistTitle: "One more", next: "", total: 0, videos: [] } }; } }, phone);
  await page.click(".add-playlist");
  const why = () => page.locator("#playlistError").filter({ hasText: "50 playlists" }).waitFor();
  await page.fill("#playlistLink", "PLzzzzzzzzzz");
  await page.click("#playlistSubmit");
  await why();
  await page.locator("#playlistError").evaluate((n) => { n.textContent = ""; });
  await page.click("#playlistPick");
  await page.click('button[aria-label="Add One more"]');
  await why();
  assert.deepEqual([fetched, server.puts], [0, 0]);
});

test("empty Watch later and History pages say they sync between devices", async (t) => {
  const page = await open(t, "#tube/later");
  await page.getByText("synced between your devices").waitFor();
  assert.match(await page.textContent("#atBody"), /Nothing saved yet/);
  await page.evaluate(() => { location.hash = "#tube/history"; });
  await page.getByText("Videos you watch show up here, synced between your devices.").waitFor();
});

test("each card shows its date once", async (t) => {
  const dated = videos.slice(0, 40).map((v, i) => ({ ...v, title: `clip number ${i}` })).map((v, i) => i < 20 ? { ...v, title: `2019-03-15 ${v.title}` } : v);
  const page = await open(t, "#all", { "/api/library": () => ({ json: { ...library, videos: dated } }) });
  await page.waitForSelector("#results .video-wrap");
  const once = async (cards) => {
    const texts = await page.locator(cards).allInnerTexts();
    assert.ok(texts.some((text) => text.includes("15 Mar 2019")));
    for (const text of texts) assert.ok(text.split("15 Mar 2019").length <= 2, text);
  };
  await once("#results .video-wrap");
  await page.evaluate(() => { location.hash = "#tube"; });
  await page.waitForSelector("#atBody .at-wrap");
  await once("#atBody .at-wrap");
});

test("Settings imports playlists and adds to what is already there", async (t) => {
  const server = versioned({ ...library, playlists: [lists[0]] });
  let restored;
  const page = await open(t, "", {
    "/settings": () => ({ contentType: "text/html", body: readFileSync(new URL("../public/settings.html", import.meta.url), "utf8") }),
    "/api/settings": () => ({ json: { connected: true, saved: true, id: "x", redirect: "r" } }),
    "/api/library": server.route,
    "/api/activity": (route) => { restored = route.request().url(); return { json: {} }; } });
  await page.goto(`${ORIGIN}/settings`);
  await page.setInputFiles("#import", { name: "e.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ app: "onthisday", version: 1, playlists: lists, activity: empty() })) });
  await page.locator("#toast").filter({ hasText: "Imported." }).waitFor();
  assert.deepEqual(titles(server.library), ["First list", "Second list"]);
  assert.match(restored, /\?restore$/);
});

test("Settings: every section starts open, stays closed when closed, and finished steps are ticked", async (t) => {
  const page = await open(t, "settings.html", { "/api/settings": () => ({ json: { connected: false, saved: true, id: "x", redirect: "r" } }) }, phone);
  await page.locator("#keys.done").waitFor();
  assert.equal(await page.locator("details").count(), 10);
  assert.equal(await page.locator("details:not([open])").count(), 0);
  assert.equal(await page.locator("#connect.done").count(), 0);
  await page.click("#project summary");
  assert.equal(await page.locator("#project").getAttribute("open"), null);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test("the date order set in Settings changes search, and European is the default", async (t) => {
  const page = await open(t, "", { "/api/settings": () => ({ json: { connected: true, saved: true, redirect: "", id: "" } }) });
  await page.goto(`${ORIGIN}/settings.html`);
  const page2 = () => page.goto(`${ORIGIN}/#all`);
  await page.locator('#dates [data-order="dmy"][aria-pressed="true"]').waitFor();
  await page.click('#dates [data-order="mdy"]');
  await page2();
  assert.equal(await page.getAttribute("#pick", "placeholder"), "MM-DD-YYYY");
});

test("phone: Home has a 4 grid choice that is remembered", async (t) => {
  const page = await open(t, "#tube", {}, { viewport: { width: 390, height: 844 }, hasTouch: true });
  const columns = () => page.evaluate(() => getComputedStyle(document.querySelector("#atBody .at-grid")).gridTemplateColumns.split(" ").length);
  await page.waitForSelector(".home-layout");
  assert.equal(await columns(), 1);
  await page.getByRole("button", { name: "4 grid", exact: true }).click();
  assert.equal(await columns(), 2);
  await page.reload();
  await page.waitForSelector(".home-layout");
  assert.equal(await columns(), 2);
  await page.screenshot({ path: "/tmp/home-quad.png" });
});

test("PC: the video stays 16:9 and on its frame when only the frame changes size", async (t) => {
  const page = await open(t, "#all", {}, { viewport: { width: 1754, height: 900 }, fakeYT: true });
  await page.locator("#results .video").first().click();
  await page.waitForSelector("#atBody .yt-suggest");
  const gap = () => page.evaluate(() => {
    const a = document.querySelector("#atBody .yt-player").getBoundingClientRect(), b = document.querySelector("#dock").getBoundingClientRect();
    return { off: Math.round(Math.max(...["x", "y", "width", "height"].map((k) => Math.abs(a[k] - b[k])))), ratio: +(a.width / a.height).toFixed(2) };
  });
  await page.waitForTimeout(400);
  assert.deepEqual(await gap(), { off: 0, ratio: 1.78 });
  // The long suggestions column keeps the page the same height, so only the frame changes here.
  for (const side of ["900px", "360px"]) {
    await page.evaluate((w) => { document.querySelector(".watch-grid").style.gridTemplateColumns = `minmax(0,1fr) ${w}`; }, side);
    await page.waitForTimeout(400);
    assert.deepEqual(await gap(), { off: 0, ratio: 1.78 }, side);
  }
  await page.setViewportSize({ width: 1754, height: 600 });
  await page.waitForTimeout(400);
  assert.deepEqual(await gap(), { off: 0, ratio: 1.78 }, "short window");
});

test("the total video time counter is off until turned on in Settings", async (t) => {
  const page = await open(t, "#all", { "/api/settings": () => ({ json: { connected: true, saved: true, redirect: "", id: "" } }) });
  await page.waitForSelector(".video-wrap");
  assert.equal(await page.locator("#totalTime").isVisible(), false);
  await page.goto(`${ORIGIN}/settings.html`);
  await page.click('[data-total="on"]');
  await page.goto(`${ORIGIN}/#all`);
  await page.locator("#totalTime").waitFor();
  assert.equal(await page.locator("#totalTime strong").textContent(), "44 h 26 min");
});
