// Screenshots of every screen at every size and theme, with demo data, into shots/.
// Also prints sideways scrolling and touch targets under 44px. `node scripts/shots.mjs watch shorts` limits the screens.
import { mkdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { FAKE_YT } from "../e2e/fake-yt.js";

const ORIGIN = "http://onthisday.test", now = new Date();
const md = `${String(now.getMonth() + 1).padStart(2, "0")} ${String(now.getDate()).padStart(2, "0")}`;
const videos = Array.from({ length: 80 }, (_, i) => ({ id: `vid${String(i).padStart(8, "0")}`,
  title: i % 7 === 0 ? `${2015 + (i % 10)} ${md} A very long title about the afternoon we walked along the whole river and filmed all of it ${i}` : `${2015 + (i % 10)} ${md} clip ${i}`,
  thumb: "", length: 400 + i * 7, short: i % 5 === 0 }));
const lib = (v) => ({ playlist: "UU", syncedAt: 9e12, fullAt: 9e12, videos: v, playlists: v.length ? [{ id: "PLaaaaaaaaaa", title: "Summer holidays", syncedAt: 1, videos: v.slice(1, 6) }] : [] });
const ids = videos.slice(1, 8).map((v) => v.id);
const activity = (on) => on ? { h: Object.fromEntries(ids.map((id, i) => [id, [1000 + i, 1]])), w: Object.fromEntries(ids.map((id) => [id, [1000, 1]])), r: { [ids[0]]: [1, 1] } } : {};
const screens = { home: "#tube", onthisday: "", all: "#all", watch: `#tube/watch/${videos[1].id}`,
  you: "#tube/you", calendar: "#tube/calendar", playlists: "#playlist", history: "#tube/history", later: "#tube/later", liked: "#tube/liked", year: "#tube/calendar/2024" };
const sizes = [[360, 740, true], [390, 844, true], [844, 390, true], [1280, 800, false]];
const only = process.argv.slice(2);
mkdirSync("shots", { recursive: true });
const browser = await chromium.launch();
let problems = 0;
for (const [width, height, touch] of sizes) for (const theme of ["dark", "light"]) for (const data of ["demo", "empty"]) for (const [name, hash] of Object.entries(screens)) {
  if (only.length && !only.includes(name)) continue;
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch, colorScheme: theme, serviceWorkers: "block" });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.href === "https://www.youtube.com/iframe_api") return route.fulfill({ contentType: "text/javascript", body: FAKE_YT });
    if (url.origin !== ORIGIN) return route.abort();
    const json = { "/api/library": lib(data === "demo" ? videos : []), "/api/settings": { connected: true }, "/api/channel": null, "/api/activity": activity(data === "demo") }[url.pathname];
    if (json !== undefined) return route.fulfill({ json });
    const path = fileURLToPath(new URL(`../public${url.pathname === "/" ? "/index.html" : url.pathname}`, import.meta.url));
    return url.pathname.startsWith("/api/") || !existsSync(path) ? route.fulfill({ status: 404, json: { error: "Not found" } }) : route.fulfill({ path });
  });
  await page.goto(`${ORIGIN}/${hash}`);
  await page.waitForTimeout(350);
  const label = `${name}-${width}x${height}-${theme}-${data}`;
  await page.screenshot({ path: `shots/${label}.png` });
  if (touch && theme === "dark") {
    const found = await page.evaluate(() => {
      const bad = [];
      if (document.documentElement.scrollWidth > innerWidth) bad.push(`scrolls sideways (${document.documentElement.scrollWidth}px)`);
      for (const n of document.querySelectorAll("button,a[href],input,select,summary")) {
        const r = n.getBoundingClientRect();
        if (!r.width || n.closest("p,.side-note,[hidden]") || n.type === "checkbox" || getComputedStyle(n).visibility === "hidden") continue;
        if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
        if (r.width < 43.5 || r.height < 43.5) bad.push(`${n.tagName}.${n.className || n.id} "${(n.textContent || n.ariaLabel || "").trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      return [...new Set(bad)].slice(0, 12);
    });
    if (found.length) { problems += found.length; console.log(`${label}: ${found.join("; ")}`); }
  }
  await page.close();
}
await browser.close();
console.log(`${problems} problems reported`);
