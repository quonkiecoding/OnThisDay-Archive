import { formatUserDate, matchVideo, parseUserDate, seconds, titleDate } from "./dates.js";
import { LONG_MIN, SHORT_MAX, isYouTubeShort, needsShortCheck, rankSuggestions } from "./videos.js";
import { createDock, paintProgress, step } from "./player.js";
import { sync, syncDue, upgrade } from "./sync.js";
import { onMark, syncActivity } from "./store.js";
import { createSearch } from "./suggest.js";
import { renderCalendar, renderYou } from "./pages.js";
import { closePopup, openPopup, popupIs } from "./popup.js";
import { $, el, readLS, toast, writeLS } from "./dom.js";
import { HISTORY_PATH, MORE_PATH, PLAY_PATH, SHORTS_PATH, svgIcon } from "./icons.js";
import { addHistory, historyItems, laterIds, liked, refreshActivity, watchHistory } from "./activity.js";
import { ago, atCard, atEmpty, avatarContent, renderTubeSkeleton, shelfSection, shortCard } from "./cards.js";
import { relate, renderWatch } from "./watch.js";
import { renderShortsView, shortStep } from "./shorts.js";
import { renderHistory, renderLater } from "./lists.js";
import { renderArchive } from "./archive.js";
import { api } from "./api.js";
import { mount, queueCards } from "./batch.js";
import { notice, paintLimit } from "./notices.js";

export const MONTHS = "January February March April May June July August September October November December".split(" ");
export let now = new Date();
const isoDay = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
export let today = isoDay(now);
export const state = { view: "day", sort: "date", layout: "grid", picked: "",
  shortScope: "day", longScope: "day", shortMax: SHORT_MAX, longMin: LONG_MIN,
  playingId: null, playingShort: null, list: "", playlistId: "", homeYear: "", homeMonth: "", calMonth: "", shortsObserver: null, atChip: "all", upChip: "all", atId: null, shortId: null };
export let videos = [], saved = null, loading = false, status = "", connected = false, playlistBusy = false;
const FILTER_KEY = "onthisday.filters.v1", CHAN_KEY = "onthisday.channel.v1";
try {
  const kept = JSON.parse(localStorage.getItem(FILTER_KEY) || "{}");
  for (const k of ["sort", "layout", "shortMax", "longMin"]) if (kept[k]) state[k] = kept[k];
} catch {}
const keepFilters = () => writeLS(FILTER_KEY, { sort: state.sort, layout: state.layout, shortMax: state.shortMax, longMin: state.longMin });
export let channel = { title: "OnThisDay", avatar: "" };
try { channel = { ...channel, ...JSON.parse(localStorage.getItem(CHAN_KEY) || "{}") }; } catch {}
export let currentPlaylistIds = new Set(), currentArchiveIds = new Set();
// Every video opens on the same watch page. From the Playlists view it keeps the playlist as its queue.
export function openWatch(v) {
  const list = state.view === "playlist" ? state.playlistId : "";
  if (!list && isYouTubeShort(v)) tubeRoute("at-shorts", { id: v.id });
  else tubeRoute("at-watch", { id: v.id, list });
}
export const playlists = () => saved?.playlists || [];
export const playlistOf = (id) => playlists().find((p) => p.id === id) || (id === "*" ? playlists()[0] : undefined); // "*": old links
export const queue = (id = dockList) => playlistOf(id)?.videos || [];
export function findVideo(id) {
  const own = videos.find((v) => v.id === id);
  if (own) return own;
  const other = playlists().flatMap((p) => p.videos).find((v) => v.id === id);
  return other && { ...other, date: titleDate(other.title) };
}
export const openPlaylist = (id) => go({ view: "playlist", playlistId: id });
export function openDay(iso) { state.year = ""; $("#pick").value = formatUserDate(iso); go({ view: "picked", picked: iso }); }
export function showMonth(month) {
  state.calMonth = month;
  history.replaceState(history.state, "", address());
  tubeKey = ""; render();
}

// 9 to 12: one player, with next and previous, autoplay and a miniplayer.
export const AUTO_KEY = "onthisday.autoplay";
export let dockList = "", trail = [];
const dock = createDock({
  onEnded: () => { if (readLS(AUTO_KEY, true)) { dock.advance(); playStep(1); } },
  onNext: () => playStep(1),
  hasNext: () => !!neighbour(1),
  onExpand: () => tubeRoute("at-watch", { id: dock.id, list: dockList }),
});
export function related(v) {
  const score = (x) => relate(x, v) * 0.35 + random(v.id + x.id);
  return regularFeed().filter((x) => x.id !== v.id).sort((a, b) => score(b) - score(a));
}
export function neighbour(by) {
  if (dockList) return step(queue().map((v) => v.id), dock.id, by);
  if (by < 0) return trail.at(-2) || "";
  const v = findVideo(dock.id);
  if (!v) return "";
  const next = related(v);
  return (next.find((x) => !trail.includes(x.id)) || next[0])?.id || "";
}
export function playStep(by) {
  const id = neighbour(by), v = id && findVideo(id);
  if (!v) return;
  if (by < 0 && !dockList) trail.pop();
  if (state.view === "at-watch") return tubeRoute("at-watch", { id, list: dockList });
  startVideo(v, dockList); // in the miniplayer: change video without leaving the page
  addHistory(id);
}
export function startVideo(v, list) {
  dockList = list;
  if (trail.at(-1) !== v.id) trail = [...trail, v.id].slice(-50);
  dock.play(v);
}
function placeDock() {
  // A private video that never started is not worth a miniplayer.
  if (state.view === "at-shorts" || (dock.blocked && state.view !== "at-watch")) dock.close();
  else if (dock.id) dock.place(state.view === "at-watch" ? $("#atBody .yt-player") : null);
  paintProgress();
}

function pickDay(raw) {
  const typed = String(raw ?? "").trim();
  const pick = $("#pick");
  if (!typed) {
    pick.removeAttribute("aria-invalid");
    pick.value = "";
    go({ view: "day", picked: "" });
    return;
  }
  const iso = parseUserDate(typed);
  if (!iso) {
    pick.setAttribute("aria-invalid", "true");
    toast("Enter a date as DD-MM-YYYY or MM-DD-YYYY, for example 24-12-2024.");
    return;
  }
  pick.removeAttribute("aria-invalid");
  pick.value = formatUserDate(iso);
  state.year = "";
  go({ view: "picked", picked: iso });
}

// ======================= ArchiveTube (YouTube-style category) =======================
// Everything here is client-side and read-only: watch history and likes live in localStorage only.
const TUBE_VIEWS = new Set(["at", "at-watch", "at-shorts", "at-history", "at-later", "at-you", "at-cal"]);
const SEED_KEY = "archivetube.seed", GROUP_KEY = "onthisday.groups.v1";
const isTubeView = () => TUBE_VIEWS.has(state.view);
export const AT_BATCH = 8;
const MONTHS_SHORT = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
// Shuffle: the same order until you ask for a new one, so a reload or sync never reorders the page.
let seed = "";
try { seed = sessionStorage.getItem(SEED_KEY) || ""; } catch {}
function reshuffle() { seed = String(Math.random()).slice(2); try { sessionStorage.setItem(SEED_KEY, seed); } catch {} }
if (!seed) reshuffle();
export function random(text) {
  let h = 2166136261;
  for (const c of seed + text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); // spread out ids that differ by one character
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// "A little" shuffled: newer videos still tend to come first.
const mix = (list) => list.map((v, i) => [i / list.length * 0.6 + random(v.id), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
export const details = new Map(); // descriptions already read in this page
export let atShown = AT_BATCH, tubeKey = "", dataVersion = 0, dataSig = "", barDoneTimer = 0, barHideTimer = 0;

const ytHref = (v) => `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`;
export const shortHref = (v) => `https://www.youtube.com/shorts/${encodeURIComponent(v.id)}`;
export const youtubeHref = (v) => isYouTubeShort(v) ? shortHref(v) : ytHref(v);
export const thumbOf = (v) => v.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/mqdefault.jpg`;
export const shortThumbOf = (v) => isYouTubeShort(v) ? `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/oardefault.jpg` : thumbOf(v);
export const thumbFallback = (v) => (e) => {
  const img = e.currentTarget;
  if (img.dataset.fallback) { img.onerror = null; return; }
  img.dataset.fallback = "1"; img.src = thumbOf(v);
};
export const embedUrl = (id, extra = "") => `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0${extra}`;
export const ALLOW = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
const searchQ = () => $("#search").value.trim();
const byNewest = (a, b) => (!a.date - !b.date) || b.date.localeCompare(a.date) || a.title.localeCompare(b.title, "en", { numeric: true });
// Home's video grid keeps every regular upload (including short-duration ones); only real YouTube Shorts move to Shorts.
export const regularFeed = () => videos.filter((v) => !isYouTubeShort(v)).sort(byNewest);
export const shortsFeed = () => mix(videos.filter((v) => isYouTubeShort(v)).sort(byNewest));
const inPeriod = (v) => !state.homeYear || v.date.startsWith(state.homeMonth ? `${state.homeYear}-${state.homeMonth}` : state.homeYear);
const homeFeed = () => mix(regularFeed().filter(inPeriod));
// Columns the grid has right now, so that Home only ever shows whole rows.
function columns() {
  const probe = el("div", { className: "at-grid" });
  $("#atBody").append(probe);
  const n = getComputedStyle(probe).gridTemplateColumns.split(" ").length;
  probe.remove();
  return n || 1;
}
const wholeRows = (n, cols) => Math.ceil(n / cols) * cols;
export function fmtDate(d) { if (!d) return "No date"; const [y, m, day] = d.split("-"); return `${+day} ${MONTHS_SHORT[+m - 1]} ${y}`; }
export function relTime(ts) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) { const n = Math.max(1, Math.round(s / 60)); return `${n} minute${n === 1 ? "" : "s"} ago`; }
  if (s < 86400) { const n = Math.round(s / 3600); return `${n} hour${n === 1 ? "" : "s"} ago`; }
  if (s < 86400 * 30) { const n = Math.round(s / 86400); return `${n} day${n === 1 ? "" : "s"} ago`; }
  return new Date(ts).toLocaleDateString();
}
export async function copyLink(url) {
  try { await navigator.clipboard.writeText(url); toast("Link copied to clipboard"); }
  catch { toast("Could not copy the link"); }
}

// Red YouTube-style loading bar under the top edge.
function ytBar(ms = 420) {
  const bar = $("#ytProgress");
  clearTimeout(barDoneTimer); clearTimeout(barHideTimer);
  bar.classList.remove("on", "done");
  void bar.offsetWidth;
  bar.classList.add("on");
  barDoneTimer = setTimeout(() => {
    bar.classList.add("done");
    barHideTimer = setTimeout(() => bar.classList.remove("on", "done"), 280);
  }, Math.max(120, ms));
}

// ArchiveTube routes, mirrored in the URL hash so Back/Forward work.
export function tubeHash() {
  if (state.view === "at") return state.homeYear ? `#tube/y/${state.homeYear}${state.homeMonth ? `/${state.homeMonth}` : ""}` : "#tube";
  if (state.view === "at-you") return "#tube/you";
  if (state.view === "at-cal") return `#tube/calendar${state.calMonth ? `/${state.calMonth}` : ""}`;
  if (state.view === "playlist" && state.playlistId) return `#playlist/${encodeURIComponent(state.playlistId)}`;
  if (state.view === "at-watch") return `#tube/watch/${encodeURIComponent(state.atId || "")}${state.list ? `/list/${encodeURIComponent(state.list)}` : ""}`;
  if (state.view === "at-shorts") return state.shortId ? `#tube/shorts/${encodeURIComponent(state.shortId)}` : "#tube/shorts";
  if (state.view === "at-history") return "#tube/history";
  if (state.view === "at-later") return "#tube/later";
  if (state.view === "picked") return `#date/${state.picked}`;
  if (state.view === "search") return `#search/${encodeURIComponent(searchQ())}`;
  return state.view === "day" ? "" : `#${state.view}`;
}
const ARCHIVE_VIEWS = ["all", "dates", "short", "long", "undated", "playlist"];
const address = () => tubeHash() || location.pathname + location.search;
function parseTubeHash(h = location.hash) {
  const home = h.match(/^#tube(?:\/y\/(\d{4})(?:\/(\d{2}))?)?$/);
  if (home) return { view: "at", year: home[1] || "", month: home[2] || "" };
  if (h === "#tube/you") return { view: "at-you" };
  const cal = h.match(/^#tube\/calendar(?:\/(\d{4}-\d{2}))?$/);
  if (cal) return { view: "at-cal", month: cal[1] || "" };
  if (h === "#tube/history") return { view: "at-history" };
  if (h === "#tube/later") return { view: "at-later" };
  // Old Shorts links open as regular videos.
  if (h === "#tube/shorts") return { view: "at" };
  if (h.startsWith("#tube/shorts/")) return { view: "at-watch", id: decodeURIComponent(h.slice("#tube/shorts/".length)), list: "" };
  if (h.startsWith("#tube/watch/")) {
    const [id, list, playlist] = h.slice("#tube/watch/".length).split("/");
    return { view: "at-watch", id: decodeURIComponent(id), list: list === "list" ? decodeURIComponent(playlist || "*") : "" };
  }
  return null;
}
// Each history entry keeps its own scroll position, so Back returns to the same place.
history.scrollRestoration = "manual";
const savePlace = () => history.replaceState({ ...history.state, y: scrollY, shown: atShown, chip: state.atChip, year: state.year,
  rows: Number($(isTubeView() ? "#atBody [data-rows]:not(.queue-list)" : "#results[data-rows]")?.dataset.rows) || 0 }, "");
// Saved while scrolling too, because a reload does not keep a change made as the page closes.
let placeTimer;
addEventListener("scroll", () => { clearTimeout(placeTimer); placeTimer = setTimeout(savePlace, 150); }, { passive: true });
export function tubeRoute(view, opts = {}) {
  clearTimeout(placeTimer);
  savePlace();
  state.view = view;
  if (view === "at") { if (opts.chip) state.atChip = opts.chip; state.homeYear = opts.year || ""; state.homeMonth = opts.month || ""; atShown = AT_BATCH; }
  if (view === "at-cal") state.calMonth = opts.month || "";
  if (view === "at-watch") { state.list = opts.list || ""; state.atId = opts.id || state.atId; if (state.atId) addHistory(state.atId); }
  if (view === "at-shorts") state.shortId = opts.id || null;
  $("#search").value = "";
  if (opts.push === false) history.replaceState(null, "", address());
  else if (location.hash !== tubeHash()) history.pushState({ inside: true }, "", address());
  tubeKey = ""; state.playingId = null; state.playingShort = null;
  render();
  if (!opts.keepScroll) scrollTo({ top: 0 });
  ytBar();
}
// Opens an archive view (or search results) at its own address.
function go(changes, replace = false) {
  clearTimeout(placeTimer);
  if (!replace) savePlace();
  Object.assign(state, changes);
  if (state.view !== "search") $("#search").value = "";
  history[replace ? "replaceState" : "pushState"](replace ? history.state : { inside: true }, "", address());
  tubeKey = ""; state.playingId = null; state.playingShort = null;
  render();
  if (!replace) scrollTo({ top: 0 });
}
// Sets the screen from the address: on first load, and on Back or Forward.
function applyAddress() {
  const h = location.hash, tube = parseTubeHash(h), place = history.state;
  const rest = (prefix) => { try { return decodeURIComponent(h.slice(prefix.length)); } catch { return ""; } };
  let query = "";
  state.playingId = null; state.playingShort = null; tubeKey = "";
  atShown = place?.shown || AT_BATCH;
  state.year = place?.year || "";
  if (tube) {
    state.view = tube.view;
    if (tube.view === "at") { state.atChip = place?.chip || "all"; state.homeYear = tube.year; state.homeMonth = tube.month; }
    if (tube.view === "at-cal") state.calMonth = tube.month;
    if (tube.view === "at-watch") { state.list = tube.list; state.atId = tube.id; addHistory(tube.id); }
    if (tube.view === "at-shorts") state.shortId = tube.id || null;
  } else if (h.startsWith("#search/")) { state.view = "search"; query = rest("#search/"); }
  else if (h.startsWith("#date/") && formatUserDate(rest("#date/"))) { state.view = "picked"; state.picked = rest("#date/"); }
  else if (h === "#playlist" || h.startsWith("#playlist/")) { state.view = "playlist"; state.playlistId = rest("#playlist/"); }
  else state.view = ARCHIVE_VIEWS.includes(h.slice(1)) ? h.slice(1) : "day";
  $("#search").value = query;
  $("#pick").value = state.view === "picked" ? formatUserDate(state.picked) : "";
}
function restorePlace() { const y = history.state?.y || 0; requestAnimationFrame(() => scrollTo({ top: y, behavior: "instant" })); }
function onBack() {
  closePopup(false);
  applyAddress(); render(); restorePlace();
}

function paintChannel() {
  $("#avatarBtn").replaceChildren(connected ? avatarContent() : svgIcon(MORE_PATH, 24));
  $("#accountMenu .menu-head b").textContent = channel.title;
}
async function loadChannel() {
  const found = await api("/api/channel").catch(() => null);
  if (!found?.title || (found.title === channel.title && found.avatar === channel.avatar)) return;
  channel = found; writeLS(CHAN_KEY, channel);
  paintChannel(); tubeKey = ""; render();
}
let atObserver = null;
if ("IntersectionObserver" in window) {
  atObserver = new IntersectionObserver((entries) => { if (entries.some((en) => en.isIntersecting)) moreTube(); }, { rootMargin: "0px 0px 280px 0px" });
}
function armSentinel() {
  if (!atObserver) return;
  const s = $("#atSentinel");
  atObserver.unobserve(s); atObserver.observe(s);
}
function moreTube() {
  const grid = $("#atBody [data-more]");
  if (state.view !== "at" || !grid) return;
  if (state.atChip !== "all" && state.atChip !== "videos") return;
  const reg = homeFeed(), cols = columns(), have = document.querySelectorAll("#atBody .at-grid > .at-wrap").length;
  if (have >= reg.length) return;
  atShown = wholeRows(have + AT_BATCH, cols);
  grid.append(...reg.slice(have, atShown).map((v) => atCard(v)));
  tubeKey = currentTubeKey();
  if (atShown < reg.length) armSentinel(); else $("#atSentinel").hidden = true;
}

const booting = () => loading && !videos.length && !saved;
const currentTubeKey = () => JSON.stringify([state.view, state.atChip, atShown, dataVersion, connected, booting(),
  watchHistory.map((h) => h.id), seed, state.view === "at" ? [columns(), state.homeYear, state.homeMonth] : 0, state.calMonth,
  state.view === "at-later" || state.view === "at-you" ? [laterIds(), [...liked], playlists().map((p) => [p.id, p.syncedAt])] : 0]);

function renderTube() {
  const view = state.view, body = $("#atBody");
  $("#atChips").hidden = view !== "at";
  for (const b of document.querySelectorAll("[data-chip]"))
    b.setAttribute("aria-pressed", String(view === "at" && b.dataset.chip === state.atChip));
  // A playing video or Short is never rebuilt by a background sync. New items show on the next visit.
  if (tubeKey && view === "at-watch" && state.playingId === state.atId && body.querySelector(".yt-player")) return;
  if (tubeKey && view === "at-shorts" && state.playingShort && body.querySelector(".shorts-feed")) return;
  // Nothing changed: leave the cards and thumbnails where they are.
  const key = currentTubeKey();
  if (key === tubeKey) return;
  tubeKey = key;
  if (state.shortsObserver) { state.shortsObserver.disconnect(); state.shortsObserver = null; }
  $("#atSentinel").hidden = true;
  state.playingId = null; state.playingShort = null;
  if (booting()) return renderTubeSkeleton(body, view);
  body.removeAttribute("aria-busy");
  if (view === "at-watch") renderWatch(body);
  else if (view === "at-shorts") renderShortsView(body);
  else if (view === "at-history") renderHistory(body);
  else if (view === "at-later") renderLater(body);
  else if (view === "at-you") renderYou(body);
  else if (view === "at-cal") renderCalendar(body);
  else renderHome(body);
  if (view === "at" && (state.atChip === "all" || state.atChip === "videos") && homeFeed().length > body.querySelectorAll(".at-grid > .at-wrap").length) {
    $("#atSentinel").hidden = false;
    armSentinel();
  }
}

// Year and month chips. The choice is part of the address, so Back returns to it.
function homeChips(body) {
  const dates = videos.map((v) => v.date).filter(Boolean);
  const years = [...new Set(dates.map((d) => d.slice(0, 4)))].sort().reverse();
  if (!years.length) return;
  const chip = (label, on, year, month) => el("button", { type: "button", textContent: label, "aria-pressed": String(on),
    onclick: () => tubeRoute("at", { chip: state.atChip, year, month }) });
  const row = (label, ...chips) => body.append(el("div", { className: "at-chips period-chips", role: "group", "aria-label": label }, ...chips));
  row("Year", chip("All years", !state.homeYear), ...years.map((y) => chip(y, state.homeYear === y, y)));
  if (!state.homeYear) return;
  const months = [...new Set(dates.filter((d) => d.startsWith(state.homeYear)).map((d) => d.slice(5, 7)))].sort();
  row("Month", chip("All months", !state.homeMonth, state.homeYear),
    ...months.map((m) => chip(MONTHS[m - 1], state.homeMonth === m, state.homeYear, m)));
}

function renderHome(body) {
  body.replaceChildren();
  const chip = state.atChip;
  if (!videos.length) {
    body.append(atEmpty("Welcome to ArchiveTube", connected || saved
      ? "Your archive is empty. Sync your uploads and they will show up here like YouTube suggestions."
      : "Sign in with Google and sync your uploads to fill ArchiveTube with your videos, Shorts shelf and watch history.", PLAY_PATH));
    return;
  }
  homeChips(body);
  if (chip === "shorts") {
    const shorts = shortsFeed().filter(inPeriod);
    if (!shorts.length) {
      body.append(atEmpty(state.homeYear ? "No Shorts in this period" : "No YouTube Shorts yet", "Shorts only lists uploads that YouTube serves at youtube.com/shorts/<id>. Regular short uploads stay in Home and in the Short videos tab.", SHORTS_PATH));
      return;
    }
    body.append(el("h2", { className: "at-heading", textContent: `Shorts (${shorts.length})` }), queueCards(el("div", { className: "at-shorts-grid" }), shorts, shortCard));
    mount(body.lastChild, history.state?.rows);
    return;
  }
  const reg = homeFeed(), cols = columns(), hist = historyItems().filter((x) => !isYouTubeShort(x.v));
  if (chip === "all" && hist.length && !state.homeYear) {
    body.append(shelfSection({ title: "Watch history", icon: HISTORY_PATH, cls: "shelf-history", more: "Watch all", onMore: () => tubeRoute("at-history"),
      cards: hist.slice(0, 14).map(({ v, at }) => atCard(v, { extraMeta: [`Watched ${relTime(at)}`] })) }));
  }
  const lead = wholeRows(Math.max(4, Math.min(AT_BATCH, cols * 2)), cols); // rows above the Shorts shelf
  const shown = reg.slice(0, Math.max(lead, wholeRows(atShown, cols))), first = shown.slice(0, lead), rest = shown.slice(lead);
  const grid = el("div", { className: "at-grid" }, ...first.map((v) => atCard(v)));
  body.append(grid);
  const shorts = shortsFeed().filter(inPeriod);
  if (!reg.length && !(chip === "all" && shorts.length)) body.append(atEmpty("No videos in this period", "Choose another year or month above.", PLAY_PATH));
  if (chip === "all" && shorts.length) {
    body.append(shelfSection({ title: "Shorts", icon: SHORTS_PATH, more: "All Shorts", onMore: () => tubeRoute("at-shorts"), cards: shorts.slice(0, 20).map(shortCard) }));
    body.append(el("div", { className: "at-grid", "data-more": true }, ...rest.map((v) => atCard(v))));
  } else { grid.setAttribute("data-more", ""); grid.append(...rest.map((v) => atCard(v))); }
}

const PAGE_NAMES = { at: "Home", "at-shorts": "Shorts", "at-history": "Watch history", "at-later": "Watch later", "at-you": "You", "at-cal": "Calendar", day: "On this day",
  all: "All videos", dates: "Dates", short: "Short videos", long: "Long format", undated: "No date", playlist: "Playlist", search: "Search" };
function paintTitle() {
  const id = state.view === "at-watch" ? state.atId : state.view === "at-shorts" ? state.shortId : "";
  const name = (id && findVideo(id)?.title) || (state.view === "picked" ? formatUserDate(state.picked)
    : state.view === "search" ? `${searchQ()} - Search` : state.view === "playlist" ? playlistOf(state.playlistId)?.title || "Playlists" : PAGE_NAMES[state.view]);
  document.title = `${name} · OnThisDay`;
}
export function render() {
  draw();
  placeDock();
  paintTitle();
  paintLimit(saved?.cut);
}
function draw() {
  setAccount(connected);
  // On phones the search box stays open while it is in use.
  document.body.classList.toggle("search-open", state.view === "search" || document.activeElement === $("#search"));
  currentPlaylistIds = new Set(playlists().flatMap((p) => p.videos).map((v) => v.id));
  currentArchiveIds = new Set(videos.map((v) => v.id));
  const inTube = isTubeView();
  document.body.classList.toggle("in-tube", inTube);
  document.body.classList.toggle("shorts-active", inTube && state.view === "at-shorts");
  const watching = state.view === "at-watch";
  document.body.classList.toggle("watching", watching);
  if (!watching) document.body.classList.remove("guide-open");
  for (const b of document.querySelectorAll("[data-view]"))
    b.setAttribute("aria-pressed", String(b.dataset.view === state.view));
  for (const b of document.querySelectorAll("[data-sort],[data-layout]"))
    b.setAttribute("aria-pressed", String(b.dataset.sort === state.sort || b.dataset.layout === state.layout));
  const AT = { home: "at", shorts: "at-shorts", history: "at-history", later: "at-later", you: "at-you", calendar: "at-cal" };
  for (const b of document.querySelectorAll("[data-at]"))
    b.setAttribute("aria-pressed", String(state.view === AT[b.dataset.at]));
  $("#archiveTube").hidden = !inTube;
  if (inTube) {
    $("#library").hidden = true;
    renderTube();
    return;
  }
  // Leaving ArchiveTube also stops whatever was playing there.
  if (state.shortsObserver) { state.shortsObserver.disconnect(); state.shortsObserver = null; }
  $("#atBody").replaceChildren(); tubeKey = "";
  renderArchive();
}

function setAccount(value) {
  if (connected !== !!value) { connected = !!value; paintChannel(); }
  $("#gSignIn").hidden = connected;
  $("#avatarWrap").classList.toggle("signed-out", !connected);
  $("#signoutForm").hidden = !connected;
  $("#accountState").textContent = connected ? "YouTube connected" : "Not signed in";
  $("#signin").hidden = connected || !!saved || loading;
}
// A copy of the list for this tab only, so a reload shows videos at once. Cleared on Lock and sign out.
const CACHE_KEY = "onthisday.library.v1";
function remember() {
  try {
    if (saved) sessionStorage.setItem(CACHE_KEY, JSON.stringify(saved));
    else sessionStorage.removeItem(CACHE_KEY);
  } catch {}
}
function recall() {
  try { const c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null"); return Array.isArray(c?.videos) ? upgrade(c) : null; } catch { return null; }
}
export const show = (list) => {
  const sig = JSON.stringify(list.map((v) => [v.id, v.title, v.thumb, v.length, v.short, v.private]));
  if (sig !== dataSig) {
    dataSig = sig; dataVersion++;
    videos = list.map((v) => ({ ...v, date: titleDate(v.title) }));
  }
  if (saved) remember();
  $("#library").hidden = false;
  render();
};
function failed(e, retry = () => load()) {
  if (e.message === "locked") return location.reload();
  if (e.message === "setup" && !saved) return location.assign("/settings");
  if (e.message === "signin") {
    setAccount(false);
    $("#library").hidden = !saved;
    status = saved ? "Showing the saved copy. Sign in to sync." : "";
  } else {
    $("#library").hidden = false;
    status = "Sync failed.";
    notice("sync", `Could not sync with YouTube: ${e.message}`, { retry });
  }
}

// Shows the saved copy straight away, then asks YouTube only if it is out of date (or "Sync now").
// Unknown short candidates are checked against youtube.com/shorts/<id> and saved in the library too.
let since = 0; // sent back with every save, so a copy from before a sign-out is refused
const putLibrary = async (library) => {
  const reply = await api("/api/library", null, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...library, since }) });
  library.cut = reply.cut; // what the 10,000 limit left out
  notice("save", "");
};
function saveFailed(e) {
  if (e.message === "locked") return location.reload();
  notice("save", `Could not save for your other devices: ${e.message}`,
    { retry: () => putLibrary(saved).then(() => { remember(); render(); }).catch(saveFailed) });
}
// Keep a playlist that was added or removed while a sync or Shorts check was running.
const withPlaylist = (library) => saved ? { ...library, playlists: playlists() } : library;
let readServer = false;
const HOLD_MAX = 100; // most unchecked Shorts candidates worth waiting for before showing a sync

async function load(force) {
  if (loading) return;
  loading = true;
  notice("sync", "");
  try {
    if (!videos.length) render(); // placeholders, not "empty", while the saved copy arrives
    if (!readServer || !saved) {
      try {
        const server = upgrade(await api("/api/library"));
        since = server?.since || 0;
        readServer = true;
        saved = server;
        if (server) show(server.videos);
        else { videos = []; dataSig = ""; dataVersion++; remember(); }
      } catch (e) {
        if (!saved || e.message === "locked") throw e;
      }
    }
    let checked = false;
    const checkShorts = async (library) => { checked = true; return { library, changed: false }; }; // Shorts are turned off
    const mode = force ? "full" : syncDue(saved);
    if (mode) {
      status = "Syncing with YouTube…";
      render();
      const first = !saved;
      let { library, error } = await sync(saved, mode, api, (list, total) => {
        status = `Syncing… ${list.length} of about ${total}`;
        if (first) show(list); // first ever load: show videos as they arrive
        else $("#status").textContent = status;
      });
      status = "";
      if (library) {
        // Sort new Shorts out before showing them, so they never appear on Home first and then vanish.
        if (!first && library.videos.filter(needsShortCheck).length <= HOLD_MAX)
          library = (await checkShorts(library)).library;
        saved = withPlaylist(library);
        setAccount(true);
        show(saved.videos);
        await putLibrary(saved).then(remember).catch(saveFailed);
      }
      if (error) failed(error, () => load(force));
    }
    if (!checked && saved?.videos?.length) {
      const result = await checkShorts(saved);
      if (result.changed) {
        saved = withPlaylist(result.library);
        show(saved.videos);
        await putLibrary(saved).then(remember).catch(saveFailed);
      }
    }
  } catch (e) {
    failed(e, () => load(force));
  } finally {
    loading = false;
    render();
  }
}

// --- Playlist sync ---
function playlistId(input) {
  const s = (input || "").trim();
  if (/^[A-Za-z0-9_-]{10,}$/.test(s)) return s;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return "";
    return u.searchParams.get("list") || "";
  } catch { return ""; }
}
export function showPlaylistModal() {
  $("#playlistLink").value = "";
  $("#playlistError").textContent = "";
  const opener = document.activeElement;
  $("#playlistModal").hidden = false;
  openPopup($("#playlistModal .modal-card"), opener, () => { $("#playlistModal").hidden = true; });
  $("#playlistLink").focus();
}
const closePlaylistModal = () => { closePopup(true, $("#playlistModal .modal-card")); };

async function fetchPlaylist(id) {
  const byId = new Map();
  let pageToken = "", title = "", total = 0;
  do {
    const params = { playlist: id };
    if (pageToken) params.pageToken = pageToken;
    else params.info = "1";
    const page = await api("/api/videos", params);
    if (!title && page.playlistTitle) title = page.playlistTitle;
    total = page.total || total;
    for (const v of page.videos) byId.set(v.id, v);
    pageToken = page.next || "";
    status = `Syncing playlist… ${byId.size} of ${total || byId.size}`;
    render();
  } while (pageToken);
  const known = new Set([...(saved?.videos || []), ...playlists().flatMap((p) => p.videos)]
    .filter((v) => v.length).map((v) => v.id));
  const unknown = [...byId.keys()].filter((id) => !known.has(id));
  for (let i = 0; i < unknown.length; i += 50) {
    const { lengths } = await api("/api/lengths", { ids: unknown.slice(i, i + 50).join(",") });
    for (const [id, iso] of Object.entries(lengths)) {
      const v = byId.get(id);
      if (v) v.length = seconds(iso);
    }
  }
  return { id, title, syncedAt: Date.now(), videos: [...byId.values()] };
}
async function storePlaylists(next) {
  const library = { playlist: saved?.playlist || "", syncedAt: saved?.syncedAt || 0,
    fullAt: saved?.fullAt || 0, videos: saved?.videos || [], playlists: next, cut: saved?.cut };
  await putLibrary(library);
  saved = library;
  setAccount(true);
  show(saved.videos);
}
async function syncPlaylist(id, keepModal = false) {
  if (playlistBusy) return;
  playlistBusy = true;
  $("#playlistSubmit").disabled = true;
  try {
    const selected = await fetchPlaylist(id);
    const at = playlists().findIndex((p) => p.id === id);
    await storePlaylists(at < 0 ? [...playlists(), selected] : playlists().map((p, i) => i === at ? selected : p));
    status = "";
    closePlaylistModal();
    go({ view: "playlist", playlistId: id }, state.view === "playlist" && state.playlistId === id);
  } catch (e) {
    if (e.message === "locked") return location.reload();
    if (e.message === "signin") {
      try { sessionStorage.setItem("pendingPlaylist", id); } catch {}
      closePlaylistModal();
      failed(e);
      $("#signin").hidden = false;
    } else if (keepModal) $("#playlistError").textContent = `Could not sync playlist: ${e.message}`;
    else notice("sync", `Could not sync playlist: ${e.message}`, { retry: () => syncPlaylist(id) });
  } finally {
    playlistBusy = false;
    $("#playlistSubmit").disabled = false;
    render();
  }
}

for (const b of document.querySelectorAll("[data-view],[data-sort],[data-layout]"))
  b.onclick = () => {
    if (b.dataset.view === "playlist" && !playlists().length) return showPlaylistModal();
    if (b.dataset.view) return go({ view: b.dataset.view, playlistId: "" });
    Object.assign(state, b.dataset);
    keepFilters();
    render();
  };
for (const b of document.querySelectorAll("[data-at]"))
  b.onclick = () => {
    if (b.dataset.at === "home") { if (state.view === "at") reshuffle(); $("#search").value = ""; tubeRoute("at", { chip: "all" }); }
    else if (b.dataset.at === "later") tubeRoute("at-later");
    else if (b.dataset.at === "shorts") tubeRoute("at-shorts");
    else if (b.dataset.at === "history") tubeRoute("at-history");
    else if (b.dataset.at === "you") tubeRoute("at-you");
    else if (b.dataset.at === "calendar") tubeRoute("at-cal");
  };
for (const b of document.querySelectorAll("[data-chip]"))
  b.onclick = () => {
    if (b.dataset.chip === "history") return tubeRoute("at-history");
    if (state.view !== "at") return tubeRoute("at", { chip: b.dataset.chip });
    state.atChip = b.dataset.chip; atShown = AT_BATCH;
    render();
    scrollTo({ top: 0, behavior: "smooth" });
  };
$("#brand").onclick = (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  if (state.view === "at") reshuffle();
  $("#search").value = "";
  tubeRoute("at", { chip: "all" });
};
for (const b of document.querySelectorAll("[data-scope]"))
  b.onclick = () => {
    if (state.view === "short") state.shortScope = b.dataset.scope;
    else if (state.view === "long") state.longScope = b.dataset.scope;
    render();
  };
$("#shortLimit").onchange = (e) => { state.shortMax = Number(e.target.value); keepFilters(); render(); };
$("#longLimit").onchange = (e) => { state.longMin = Number(e.target.value); keepFilters(); render(); };
$("#filterBtn").onclick = () => {
  const panel = $("#filterPanel"), button = $("#filterBtn");
  if (!panel.hidden) return closePopup();
  panel.hidden = false; button.setAttribute("aria-expanded", "true");
  openPopup(panel, button, () => { panel.hidden = true; button.setAttribute("aria-expanded", "false"); });
};
$("#pick").onchange = (e) => pickDay(e.target.value);
$("#pick").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); pickDay(e.target.value); } };
// The first letter adds one history entry; later letters update it, so one Back leaves the search.
$("#search").oninput = () => {
  if (searchQ()) { state.year = ""; go({ view: "search" }, state.view === "search"); }
  else if (state.view !== "search") return;
  else if (history.state?.inside) history.back();
  else go({ view: "day" }, true); // opened straight from a search link
};
$("#searchOpen").onclick = () => { document.body.classList.add("search-open"); $("#search").focus(); };
$("#searchBack").onclick = () => {
  const input = $("#search");
  document.body.classList.remove("search-open");
  if (state.view === "search") { input.value = ""; input.dispatchEvent(new Event("input")); }
  input.blur();
};
createSearch({
  input: $("#search"),
  titles: (text) => rankSuggestions(videos.filter((v) => matchVideo(v, text)), text, (v) => titleDate(v.title)).slice(0, 8),
  open: (v) => openWatch(v),
});
$("#year").onchange = (e) => { state.year = e.target.value; savePlace(); render(); };
$("#reload").onclick = $("#reloadTop").onclick = $("#menuSync").onclick = () => { closePopup(); load(true); };
$("#playlistPlay").onclick = () => { const first = queue(state.playlistId)[0]; if (first) tubeRoute("at-watch", { id: first.id, list: state.playlistId }); };
$("#playlistBack").onclick = () => openPlaylist("");
$("#playlistSync").onclick = () => syncPlaylist(state.playlistId);
const removePlaylist = async (id = state.playlistId) => {
  const removed = playlistOf(id), at = playlists().indexOf(removed);
  if (!removed) return;
  const undo = () => storePlaylists(playlists().filter((p) => p.id !== id).toSpliced(at, 0, removed)).then(render).catch(failed);
  try {
    await storePlaylists(playlists().filter((p) => p.id !== id));
    go({ view: "playlist", playlistId: "" });
    toast("Playlist removed", undo);
  } catch (e) { failed(e, () => removePlaylist(id)); }
};
$("#playlistRemove").onclick = () => removePlaylist();
$("#playlistCancel").onclick = $("#playlistDismiss").onclick = closePlaylistModal;
$("#playlistModal").onclick = (e) => { if (e.target === $("#playlistModal")) closePlaylistModal(); };
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closePlaylistModal(); return; }
  if (state.view !== "at-shorts") return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
  if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); shortStep(1); }
  else if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); shortStep(-1); }
});
window.addEventListener("popstate", onBack);
$("#playlistForm").onsubmit = (e) => {
  e.preventDefault();
  const id = playlistId($("#playlistLink").value);
  if (!id) return ($("#playlistError").textContent = "That doesn't look like a YouTube playlist link or ID.");
  syncPlaylist(id, true);
};
// Phones, upright or on their side: the menu is a sheet. Keep in step with style.css.
const narrow = () => matchMedia("(max-width: 700px), (max-height: 500px) and (pointer: coarse)").matches;
const paintMenu = () => $("#menu").setAttribute("aria-expanded", String(narrow() ? document.body.classList.contains("sheet-open")
  : document.body.classList.contains("watching") ? document.body.classList.contains("guide-open") : !document.body.classList.contains("nav-collapsed")));
function setSheet(open, opener = $("#menu")) {
  if (!open) { closePopup(true, $(".side")); return; }
  document.body.classList.add("sheet-open");
  openPopup($(".side"), opener, () => { document.body.classList.remove("sheet-open"); paintMenu(); });
  paintMenu();
}
document.addEventListener("click", (e) => { if (!e.target.closest("#menu, .side-group-btn")) setSheet(false); });
// On the watch page the menu opens over the video, as on YouTube.
$("#menu").onclick = () => {
  if (narrow()) return setSheet(!popupIs($(".side")), $("#menu"));
  const watching = document.body.classList.contains("watching");
  document.body.classList.toggle(watching ? "guide-open" : "nav-collapsed");
  if (watching && document.body.classList.contains("guide-open"))
    openPopup($(".side"), $("#menu"), () => { document.body.classList.remove("guide-open"); paintMenu(); });
  else closePopup(true, $(".side"));
  paintMenu();
};
addEventListener("resize", paintMenu);
const groupOpen = { you: true, archive: true, more: false, ...readLS(GROUP_KEY, {}) };
for (const b of document.querySelectorAll("[data-group]")) {
  const key = b.dataset.group, apply = () => {
    b.setAttribute("aria-expanded", String(groupOpen[key]));
    $(`#group-${key}`).classList.toggle("closed", !groupOpen[key]);
  };
  b.onclick = () => { groupOpen[key] = !groupOpen[key]; writeLS(GROUP_KEY, groupOpen); apply(); };
  apply();
}
if ("ResizeObserver" in window) new ResizeObserver(() => { if (state.view === "at") render(); }).observe($("main"));
$("#avatarBtn").onclick = () => {
  const menu = $("#accountMenu"), button = $("#avatarBtn");
  if (!menu.hidden) return closePopup();
  menu.hidden = false; button.setAttribute("aria-expanded", "true");
  openPopup(menu, button, () => { menu.hidden = true; button.setAttribute("aria-expanded", "false"); });
};

function showToday() { $("#todayDate").textContent = `${now.getDate()} ${MONTHS[now.getMonth()].slice(0, 3)}`; }
// The offline screen (sw.js). The cache holds its two public files and nothing of yours.
const SHELL_CACHE = "onthisday.shell.v1";
navigator.serviceWorker?.register("/sw.js").then(() => caches.open(SHELL_CACHE))
  .then((cache) => cache.addAll(["/style.css", "/icon-192.png"])).catch(() => {});
const forget = () => { saved = null; remember(); try { localStorage.removeItem(CHAN_KEY); } catch {} globalThis.caches?.delete(SHELL_CACHE); };
showToday();
paintChannel();
applyAddress();
for (const f of document.querySelectorAll('form[action="/logout"]')) f.addEventListener("submit", forget);
$('form[action="/auth/signout"]').addEventListener("submit", forget);
saved = recall();
if (saved) { show(saved.videos); restorePlace(); }
api("/api/settings").then((s) => {
  setAccount(!!s.connected);
  loadChannel();
  if (s.connected) {
    let pending = null;
    try { pending = sessionStorage.getItem("pendingPlaylist"); sessionStorage.removeItem("pendingPlaylist"); } catch {}
    if (pending) syncPlaylist(pending);
  }
}).catch(() => setAccount(false));
load();
// History, likes, Watch later and positions: sent a few seconds after a change. Positions change all the
// time while a video plays, so those go at most every 2 minutes, and when you leave the page.
let pushTimer = 0, pushAt = Infinity;
async function shareActivity(leaving) {
  try {
    if (!(await syncActivity(api, leaving))) return;
    refreshActivity(); paintProgress();
    if (state.view !== "at-watch" && state.view !== "at-shorts") { tubeKey = ""; render(); }
  } catch {} // unsent changes are kept and go with the next one
}
onMark((kind) => {
  const wait = kind === "p" ? 120e3 : 5e3;
  if (Date.now() + wait >= pushAt) return;
  clearTimeout(pushTimer); pushAt = Date.now() + wait;
  pushTimer = setTimeout(() => { pushAt = Infinity; shareActivity(); }, wait);
});
shareActivity();
document.addEventListener("visibilitychange", () => shareActivity(document.hidden));
addEventListener("pagehide", () => shareActivity(true));
// Coming back to the tab later checks for new uploads.
document.addEventListener("visibilitychange", () => { if (!document.hidden) { refreshDay(); if (saved) load(); } });
// A tab left open past midnight moves on to the new day.
function refreshDay() {
  if (isoDay(new Date()) === today) return;
  now = new Date(); today = isoDay(now);
  showToday(); render();
}
setInterval(refreshDay, 60e3);
