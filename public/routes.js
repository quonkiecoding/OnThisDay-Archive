// Routing: views mirrored in the URL hash, so Back and Forward work.
import { formatUserDate } from "./dates.js";
import { isYouTubeShort } from "./videos.js";
import { closePopup } from "./popup.js";
import { $ } from "./dom.js";
import { addHistory } from "./activity.js";
import { AT_BATCH, atShown, isTubeView, render, searchQ, setAtShown, setTubeKey, state, ytBar } from "./app.js";
// Every video opens on the same watch page. From the Playlists view it keeps the playlist as its queue.
export function openWatch(v) {
  const list = state.view === "playlist" ? state.playlistId : "";
  if (!list && isYouTubeShort(v)) tubeRoute("at-shorts", { id: v.id });
  else tubeRoute("at-watch", { id: v.id, list });
}
export const openPlaylist = (id) => go({ view: "playlist", playlistId: id });
export function openDay(iso) { state.year = ""; $("#pick").value = formatUserDate(iso); go({ view: "picked", picked: iso }); }
export function showMonth(month) {
  state.calMonth = month;
  history.replaceState(history.state, "", address());
  setTubeKey(""); render();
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
  if (state.view === "at-liked") return "#tube/liked";
  if (state.view === "picked") return `#date/${state.picked}`;
  if (state.view === "search") return `#search/${encodeURIComponent(searchQ())}`;
  return state.view === "day" ? "" : `#${state.view}`;
}
const ARCHIVE_VIEWS = ["all", "dates", "short", "long", "undated", "playlist"];
export const address = () => tubeHash() || location.pathname + location.search;
function parseTubeHash(h = location.hash) {
  const home = h.match(/^#tube(?:\/y\/(\d{4})(?:\/(\d{2}))?)?$/);
  if (home) return { view: "at", year: home[1] || "", month: home[2] || "" };
  if (h === "#tube/you") return { view: "at-you" };
  const cal = h.match(/^#tube\/calendar(?:\/(\d{4}(?:-\d{2})?))?$/);
  if (cal) return { view: "at-cal", month: cal[1] || "" };
  if (h === "#tube/history") return { view: "at-history" };
  if (h === "#tube/later") return { view: "at-later" };
  if (h === "#tube/liked") return { view: "at-liked" };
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
export const savePlace = () => history.replaceState({ ...history.state, y: scrollY, shown: atShown, chip: state.atChip, year: state.year,
  rows: Number($(isTubeView() ? "#atBody [data-rows]:not(.queue-list)" : "#results[data-rows]")?.dataset.rows) || 0 }, "");
// Saved while scrolling too, because a reload does not keep a change made as the page closes.
let placeTimer;
addEventListener("scroll", () => { clearTimeout(placeTimer); placeTimer = setTimeout(savePlace, 150); }, { passive: true });
export function tubeRoute(view, opts = {}) {
  clearTimeout(placeTimer);
  savePlace();
  state.view = view;
  if (view === "at") { if (opts.chip) state.atChip = opts.chip; state.homeYear = opts.year || ""; state.homeMonth = opts.month || ""; setAtShown(AT_BATCH); }
  if (view === "at-cal") state.calMonth = opts.month || "";
  if (view === "at-watch") { state.list = opts.list || ""; state.atId = opts.id || state.atId; if (state.atId) addHistory(state.atId); }
  if (view === "at-shorts") state.shortId = opts.id || null;
  $("#search").value = "";
  if (opts.push === false) history.replaceState(null, "", address());
  else if (location.hash !== tubeHash()) history.pushState({ inside: true }, "", address());
  setTubeKey(""); state.playingId = null; state.playingShort = null;
  render();
  if (!opts.keepScroll) scrollTo({ top: 0 });
  ytBar();
}
// Opens an archive view (or search results) at its own address.
export function go(changes, replace = false) {
  clearTimeout(placeTimer);
  if (!replace) savePlace();
  Object.assign(state, changes);
  if (state.view !== "search") $("#search").value = "";
  history[replace ? "replaceState" : "pushState"](replace ? history.state : { inside: true }, "", address());
  setTubeKey(""); state.playingId = null; state.playingShort = null;
  render();
  if (!replace) scrollTo({ top: 0 });
}
// Sets the screen from the address: on first load, and on Back or Forward.
export function applyAddress() {
  const h = location.hash, tube = parseTubeHash(h), place = history.state;
  const rest = (prefix) => { try { return decodeURIComponent(h.slice(prefix.length)); } catch { return ""; } };
  let query = "";
  state.playingId = null; state.playingShort = null; setTubeKey("");
  setAtShown(place?.shown || AT_BATCH);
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
export function restorePlace() { const y = history.state?.y || 0; requestAnimationFrame(() => scrollTo({ top: y, behavior: "instant" })); }
export function onBack() {
  closePopup(false);
  applyAddress(); render(); restorePlace();
}

