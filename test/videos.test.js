import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { SHORT_MAX, LONG_MIN, isShort, isLong, isYouTubeShort, needsShortCheck, durationLabel } from "../public/videos.js";
import worker from "../src/worker.js";

test("short videos and long format are based on duration only", () => {
  assert.equal(SHORT_MAX, 180);
  assert.equal(LONG_MIN, 1200);
  assert.equal(isShort({ length: 0 }), false);       // unknown length belongs to neither
  assert.equal(isShort({ length: 45 }), true);
  assert.equal(isShort({ length: 180 }), true);
  assert.equal(isShort({ length: 181 }), false);
  assert.equal(isShort({ length: 3600 }, 7200), true); // adjustable cutoff
  assert.equal(isLong({ length: 0 }), false);
  assert.equal(isLong({ length: 1199 }), false);
  assert.equal(isLong({ length: 1200 }), true);
  assert.equal(isLong({ length: 900 }, 600), true);    // adjustable cutoff
  assert.equal(durationLabel(45), "45 sec");
  assert.equal(durationLabel(180), "3 min");
  assert.equal(durationLabel(3600), "1 hour");
  assert.equal(durationLabel(7200), "2 hours");
});

test("ArchiveTube Shorts are real YouTube Shorts, never duration-only", () => {
  assert.equal(isYouTubeShort({ short: true, length: 45 }), false); // Shorts are turned off
  assert.equal(isYouTubeShort({ short: false, length: 45 }), false);
  assert.equal(isYouTubeShort({ length: 45 }), false); // unknown is not in Shorts
  assert.equal(needsShortCheck({ length: 45 }), true);
  assert.equal(needsShortCheck({ length: 180 }), true);
  assert.equal(needsShortCheck({ length: 181 }), false); // too long for a Short
  assert.equal(needsShortCheck({ length: 0 }), false);
  assert.equal(needsShortCheck({ length: 45, short: true }), false); // already checked
  assert.equal(needsShortCheck({ length: 45, short: false }), false);
});

test("CSP allows the embedded YouTube player and the password gate still applies", async () => {
  const res = await worker.fetch(new Request("https://site.test/"), { APP_PASSWORD: "pw" });
  const csp = res.headers.get("Content-Security-Policy");
  assert.match(csp, /frame-src https:\/\/www\.youtube\.com https:\/\/www\.youtube-nocookie\.com/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(res.headers.get("Content-Type"), /text\/html/); // locked page, not the app
  assert.doesNotMatch(csp, /frame-src[^;]*\*/);
});

test("page includes embedded player, 4 grid option, short/long tabs and date search", () => {
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  for (const marker of ['data-layout="quad"', 'data-view="short"', 'data-view="long"',
    'data-scope="day"', 'data-scope="all"', 'id="shortLimit"', 'id="longLimit"',
    'id="pick"', 'placeholder="DD-MM-YYYY"', 'MM-DD-YYYY',
    'href="/settings"', '<span>Settings</span>'])
    assert.ok(html.includes(marker), marker);
  assert.ok(!html.includes('href="/admin"'), "Admin link replaced by Settings");
  const settingsHtml = fs.readFileSync(new URL("../public/settings.html", import.meta.url), "utf8");
  const settingsJs = fs.readFileSync(new URL("../public/settings.js", import.meta.url), "utf8");
  assert.match(settingsHtml, /<title>Settings · OnThisDay<\/title>/);
  assert.match(settingsHtml, /class="settings"/);
  assert.match(settingsJs, /\/api\/settings/);
  assert.ok(!fs.existsSync(new URL("../public/admin.html", import.meta.url)), "old admin page removed");
  assert.ok(!fs.existsSync(new URL("../public/admin.js", import.meta.url)), "old admin script removed");
});

test("The sidebar follows YouTube's order, with home, watch, history and Watch later", () => {
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const dir = new URL("../public/", import.meta.url);
  const js = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => fs.readFileSync(new URL(f, dir), "utf8")).join("\n");
  const css = fs.readFileSync(new URL("../public/style.css", import.meta.url), "utf8");
  const order = ['data-at="home"', 'data-group="you"', 'data-at="history"', 'data-view="playlist"',
    'data-at="later"', 'data-group="archive"', 'data-view="day"', 'data-group="more"'].map((m) => html.indexOf(m));
  assert.ok(order.every((at, i) => at > (order[i - 1] ?? 0)), "sidebar order");
  for (const marker of ['id="archiveTube"', 'data-at="home"', 'data-at="history"',
    'id="atChips"', 'data-chip="all"', 'data-chip="videos"', 'data-chip="history"',
    'id="atBody"', 'id="atLoader"', 'id="atSentinel"', 'id="ytProgress"', 'id="ytToast"'])
    assert.ok(html.includes(marker), marker);
  for (const marker of ["#tube/watch/", "#tube/shorts/", "#tube/history", "function tubeRoute", "function renderHome",
    "function renderWatch", "function renderShortsView", "function renderHistory", "function shelfSection",
    "archivetube.history.v1", "archivetube.likes.v1", "IntersectionObserver", "at-shorts", "at-watch",
    "https://www.youtube.com/embed/", "function ytBar", "shortHref", "isYouTubeShort", "function shortStep",
    "parseUserDate", "shorts-feed", 'key.includes("-")', 'tabIndex: "0"'])
    assert.ok(js.includes(marker), marker);
  for (const marker of [".at-grid", ".at-shelf", ".short-card", ".short-slide", ".short-stage", ".short-actions",
    ".short-step", ".shorts-feed", "scroll-snap-type:y mandatory", ".watch-grid", ".yt-player", ".yt-suggest",
    ".hist-row", ".yt-spinner", ".skel", "#ytProgress.on", "#ytProgress.on.done", ".at-arrow", ".settings main"])
    assert.ok(css.includes(marker), marker);
  // Duration Short videos tab stays separate and clearly labelled; ArchiveTube Shorts are the real YouTube Shorts.
  assert.ok(js.includes("not YouTube Shorts"), "duration Short videos hint still clearly separate");
  assert.ok(js.includes("regular uploads under"), "duration Short videos tab stays duration-based");
  assert.ok(js.includes("youtube.com/shorts/"), "Short links use real Shorts URLs");
  // Only read-only YouTube URLs are built client-side.
  assert.doesNotMatch(js, /videos\/(insert|update|delete)|youtube\.googleapis\.com\/youtube\/v3\/videos/i);
});

test("timeAgo counts days, weeks, months and years like YouTube", async () => {
  const { timeAgo } = await import("../public/videos.js");
  const at = (date) => timeAgo(date, "2026-12-24");
  assert.deepEqual(["2026-12-24", "2026-12-23", "2026-12-17", "2026-11-25", "2026-11-24", "2025-12-25", "2025-12-24", "2020-01-01"].map(at),
    ["Today", "1 day ago", "1 week ago", "4 weeks ago", "1 month ago", "11 months ago", "1 year ago", "6 years ago"]);
  assert.equal(timeAgo("2026-01-31", "2026-02-28"), "1 month ago");
  assert.equal(at("2027-01-01"), "");
  assert.equal(at(""), "");
});

test("suggestions put the closest, then the newest, first", async () => {
  const { rankSuggestions } = await import("../public/videos.js");
  const list = ["2020 01 01 beachball", "2019 01 01 at the beach", "2018 01 01 beach", "2021 01 01 at the beach"].map((title) => ({ title }));
  assert.deepEqual(rankSuggestions(list, "beach", (v) => v.title.slice(0, 10)).map((v) => v.title.slice(0, 4)), ["2018", "2020", "2021", "2019"]);
});
