// The You page, the calendar and the list of playlists.
import { el } from "./dom.js";
import { HISTORY_PATH, PLAY_PATH, SAVE_PATH, THUMB_UP, svgIcon } from "./icons.js";
import { historyItems, laterIds, liked } from "./activity.js";
import { syncStatus } from "./store.js";
import { atCard, atEmpty, shelfSection, thumbImg } from "./cards.js";
import { MONTHS, findVideo, state, thumbOf, videos } from "./app.js";
import { openDay, openPlaylist, showMonth, tubeRoute } from "./routes.js";
import { playlists, showPlaylistModal } from "./playlists.js";

function paintSync(line) {
  const { at, error } = syncStatus();
  line.textContent = `${at ? `Last synced ${new Date(at).toLocaleString()}` : "Not synced yet"}${error ? `. Sync error: ${error}` : ""}`;
}
globalThis.addEventListener?.("activity-sync", () => { const line = document.querySelector("#syncLine"); if (line) paintSync(line); });

export function playlistCards() {
  if (!playlists().length) return el("div", { className: "at-empty" }, svgIcon(PLAY_PATH, 48), el("p", { textContent: "No playlists yet. Add one below." }));
  return el("div", { className: "playlist-cards" }, ...playlists().map((p) => el("a", { href: `#playlist/${encodeURIComponent(p.id)}`,
    onclick: (e) => { e.preventDefault(); openPlaylist(p.id); } },
    el("span", { className: "at-thumb" }, p.videos[0] ? thumbImg(thumbOf(p.videos[0])) : null),
    el("b", { textContent: p.title || "Playlist" }),
    el("small", { textContent: `${p.videos.length} video${p.videos.length === 1 ? "" : "s"}` }))));
}

export function renderYou(body) {
  body.replaceChildren(el("div", { className: "hist-head" }, el("h1", { textContent: "You" }),
    el("div", { className: "you-links" },
      el("button", { className: "pill", type: "button", textContent: "Calendar", onclick: () => tubeRoute("at-cal") }),
      el("a", { className: "pill", href: "/settings", textContent: "Settings" }))));
  const line = el("p", { id: "syncLine", role: "status" });
  paintSync(line); body.append(line);
  const shelf = (title, icon, list, empty, onMore) => {
    if (!list.length) return body.append(el("section", { className: "at-shelf" }, el("h2", { textContent: title }), atEmpty("Nothing here yet", empty, icon)));
    body.append(shelfSection({ title, icon, more: onMore && "View all", onMore, cards: list.slice(0, 30).map((v) => atCard(v)) }));
  };
  shelf("History", HISTORY_PATH, historyItems().map((x) => x.v), "Videos you watch show up here.", () => tubeRoute("at-history"));
  shelf("Watch later", SAVE_PATH, laterIds().map(findVideo).filter(Boolean), "Press Save on a video to keep it here.", () => tubeRoute("at-later"));
  shelf("Liked videos", THUMB_UP, [...liked].map(findVideo).filter(Boolean), "Videos you like show up here.", () => tubeRoute("at-liked"));
  body.append(el("section", { className: "at-shelf" }, el("h2", { textContent: "Playlists" }), playlistCards(),
    el("button", { className: "pill main add-playlist", type: "button", textContent: "Add a playlist", onclick: () => showPlaylistModal() })));
}

const heat = (n) => `heat-${n > 6 ? 3 : n > 2 ? 2 : n ? 1 : 0}`;
// A year at a glance. Today's day and month is ringed in whichever year is shown.
function renderYear(body, year, counts, dates) {
  const now = new Date(), two = (n) => String(n).padStart(2, "0"), todayMd = `${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const years = [...new Set([year, ...dates.map((d) => d.slice(0, 4))])].sort().reverse();
  const jump = el("select", { "aria-label": "Year", onchange: (e) => showMonth(e.target.value) }, ...years.map((y) => new Option(y, y, false, y === year)));
  const months = MONTHS.map((name, m) => {
    const lead = (new Date(Date.UTC(+year, m, 1)).getUTCDay() + 6) % 7, length = new Date(Date.UTC(+year, m + 1, 0)).getUTCDate();
    let total = 0;
    const days = Array.from({ length }, (_, i) => {
      const md = `${two(m + 1)}-${two(i + 1)}`, n = counts.get(`${year}-${md}`) || 0;
      total += n;
      return el("i", { className: `${heat(n)}${md === todayMd ? " now" : ""}` });
    });
    return el("button", { type: "button", "aria-label": `${name} ${year}: ${total} video${total === 1 ? "" : "s"}`, onclick: () => showMonth(`${year}-${two(m + 1)}`) },
      el("b", { textContent: name }), el("span", {}, ...Array.from({ length: lead }, () => el("u")), ...days));
  });
  body.replaceChildren(el("div", { className: "cal-year" }, el("div", { className: "cal-head" }, jump), el("div", { className: "year-grid" }, ...months)));
}

export function renderCalendar(body) {
  const counts = new Map();
  for (const v of videos) if (v.date) counts.set(v.date, (counts.get(v.date) || 0) + 1);
  const dates = [...counts.keys()].sort();
  if (!dates.length) return body.replaceChildren(atEmpty("No dated videos", "The calendar uses the dates in your video titles.", PLAY_PATH));
  if (/^\d{4}$/.test(state.calMonth)) return renderYear(body, state.calMonth, counts, dates);
  const month = state.calMonth || dates.at(-1).slice(0, 7);
  const [y, m] = month.split("-").map(Number);
  const iso = (year, mon, day = 1) => `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const shift = (by) => { const d = new Date(Date.UTC(y, m - 1 + by, 1)); return iso(d.getUTCFullYear(), d.getUTCMonth() + 1).slice(0, 7); };
  const step = (by, label, off) => el("button", { className: "pill", type: "button", textContent: label, disabled: off, onclick: () => showMonth(shift(by)) });
  const months = [...new Set(dates.map((d) => d.slice(0, 7)))].reverse();
  if (!months.includes(month)) months.unshift(month);
  const jump = el("select", { "aria-label": "Month", onchange: (e) => showMonth(e.target.value) },
    ...months.map((key) => new Option(`${MONTHS[+key.slice(5) - 1]} ${key.slice(0, 4)}`, key, false, key === month)));
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7, length = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const days = Array.from({ length }, (_, i) => {
    const date = iso(y, m, i + 1), n = counts.get(date) || 0;
    const today = date === iso(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate());
    return el("button", { type: "button", "aria-current": today ? "date" : "false", className: heat(n), disabled: !n,
      "aria-label": `${i + 1} ${MONTHS[m - 1]} ${y}: ${n} video${n === 1 ? "" : "s"}`, onclick: () => openDay(date) },
      el("b", { textContent: i + 1 }), n ? el("small", { textContent: n }) : null);
  });
  body.replaceChildren(el("div", { className: "calendar" },
    el("div", { className: "cal-head" }, step(-1, "Previous", month <= dates[0].slice(0, 7)), jump, step(1, "Next", month >= dates.at(-1).slice(0, 7)),
      el("button", { className: "pill", type: "button", textContent: "Year view", onclick: () => showMonth(String(y)) })),
    el("div", { className: "cal-grid" }, ..."Mon Tue Wed Thu Fri Sat Sun".split(" ").map((d) => el("span", { textContent: d })),
      ...Array.from({ length: lead }, () => el("i")), ...days)));
}
