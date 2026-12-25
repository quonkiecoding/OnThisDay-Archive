import { formatUserDate, nearbyDays, onThisDay, search, titleDate } from "./dates.js";
import { durationLabel, isLong, isShort } from "./videos.js";
import { $, el } from "./dom.js";
import { ago, atEmpty, groups, order, tiles } from "./cards.js";
import { PLAY_PATH } from "./icons.js";
import { playlistCards } from "./pages.js";
import { mount } from "./batch.js";
import { MONTHS, currentArchiveIds, dataVersion, loading, saved, show, state, status, today, videos } from "./app.js";
import { playlistBusy, playShuffled, playlistOf, playlists, showPlaylistModal } from "./playlists.js";
// Short videos / Long format: dated by year (and month for "All videos"), plus undated at the end.
function yearSections(out, list, byMonth, tag) {
  const byYear = groups(list.filter((v) => v.date), (v) => v.date.slice(0, 4));
  for (const y of [...byYear.keys()].sort().reverse()) {
    const inside = byYear.get(y);
    const section = el("section", {}, el("h2", {}, y, el("small", { textContent: `${ago(+y)} (${inside.length})` })));
    if (byMonth) {
      const byMonthGroups = groups(inside, (v) => v.date.slice(5, 7));
      for (const m of [...byMonthGroups.keys()].sort()) {
        const month = byMonthGroups.get(m);
        section.append(el("h3", { textContent: `${MONTHS[m - 1]} (${month.length})` }), tiles(month, tag));
      }
    } else section.append(tiles(inside, tag));
    out.append(section);
  }
  const undated = list.filter((v) => !v.date);
  if (undated.length)
    out.append(el("section", {}, el("h2", {}, "No date", el("small", { textContent: `(${undated.length})` })), tiles(undated, tag)));
}

let listKey = "", dayList = [];
export function renderArchive() {
  if (videos.length || saved) $("#library").hidden = false;
  const pl = state.view === "playlist" ? playlistOf(state.playlistId) : undefined;

  const isShortView = state.view === "short", isLongView = state.view === "long", bucketed = isShortView || isLongView;
  const isPicked = state.view === "picked" && !!state.picked;
  const scope = isShortView ? state.shortScope : state.longScope;
  for (const b of document.querySelectorAll("[data-scope]")) b.setAttribute("aria-pressed", String(b.dataset.scope === scope));
  $("#scopeWrap").hidden = !bucketed;
  $("#shortLimit").hidden = !isShortView;
  $("#longLimit").hidden = !isLongView;
  $("#shortLimit").value = String(state.shortMax);
  $("#longLimit").value = String(state.longMin);
  const hint = $("#viewHint");
  hint.hidden = !(bucketed || isPicked);
  if (isShortView) hint.textContent = `Short videos: regular uploads under ${durationLabel(state.shortMax)} (not YouTube Shorts).`;
  else if (isLongView) hint.textContent = `Long format: videos ${durationLabel(state.longMin)} and over.`;
  else if (isPicked) hint.textContent = `Specific date: ${formatUserDate(state.picked)} (DD-MM-YYYY). Type either DD-MM-YYYY or MM-DD-YYYY; European order is the default.`;

  $("#playlistBar").hidden = !pl;
  if (pl) {
    $("#playlistTitle").textContent = pl.title || "Playlist";
    const inArchive = pl ? pl.videos.filter((v) => currentArchiveIds.has(v.id)).length : 0;
    $("#playlistMeta").textContent = `${pl.videos.length} video${pl.videos.length === 1 ? "" : "s"} · ${inArchive} in your archive · synced ${new Date(pl.syncedAt).toLocaleString()}`;
  }

  const dated = videos.filter((v) => v.date);
  const bucket = (list) => isShortView ? list.filter((v) => isShort(v, state.shortMax)) : list.filter((v) => isLong(v, state.longMin));
  const searching = state.view === "search";
  const extra = [...new Map(playlists().flatMap((p) => p.videos).map((v) => [v.id, v])).values()].filter((v) => !currentArchiveIds.has(v.id)).map((v) => ({ ...v, date: titleDate(v.title) }));
  let list = searching ? [...videos, ...extra]
    : state.view === "day" ? onThisDay(dated, today)
    : state.view === "picked" ? dated.filter((v) => v.date === state.picked)
    : state.view === "undated" ? videos.filter((v) => !v.date)
    : bucketed ? (scope === "day" ? bucket(onThisDay(dated, today)) : bucket(videos))
    : state.view === "playlist" ? (pl?.videos || []).map((v) => ({ ...v, date: titleDate(v.title) }))
    : dated;
  const text = $("#search").value.trim();
  let close = false;
  if (searching) ({ list, close } = search(list, text));

  const select = $("#year"), wanted = state.year;
  const years = [...new Set(list.filter((v) => v.date).map((v) => v.date.slice(0, 4)))].sort().reverse();
  select.replaceChildren(new Option("All years", ""), ...years.map((y) => new Option(y, y)));
  select.value = years.includes(wanted) ? wanted : "";
  if (select.value) list = list.filter((v) => v.date.startsWith(select.value));

  const near = state.view === "day" && !list.length && !$("#year").value ? nearbyDays(videos, today) : null;
  dayList = state.view === "day" ? (near ? near.list : list) : [];
  $("#dayShuffle").hidden = !dayList.length;
  $("#dayShuffle").onclick = () => playShuffled("Shuffle: On this day", dayList);
  const out = $("#results");
  out.className = state.layout;
  const key = JSON.stringify([today, state.view, state.sort, state.layout, state.picked, scope, state.shortMax, state.longMin, text,
    select.value, dataVersion, state.playlistId, playlists().map((p) => [p.id, p.syncedAt]), playlistBusy, loading && !videos.length]);
  const changed = key !== listKey;
  listKey = key;
  if (changed) out.replaceChildren();
  if (!changed) {
    // Same videos, same filters: keep the thumbnails on screen.
  } else if (state.view === "playlist" && !pl) {
    out.append(el("h2", {}, "Playlists"), playlistCards(),
      el("button", { className: "pill main add-playlist", type: "button", disabled: playlistBusy, onclick: () => showPlaylistModal() }, "Add a playlist"));
  } else if (searching) {
    out.append(el("p", { textContent: close ? `No exact match for “${text}”. Showing close matches.` : list.length ? `${list.length} result${list.length === 1 ? "" : "s"} for “${text}”`
      : `No results for “${text}”. Try fewer words, a month, or a date like 24-12-2024.` }), tiles(list));
  } else if (!list.length && state.view === "day" && !select.value && nearbyDays(videos, today).list.length) {
    const near = nearbyDays(videos, today);
    out.append(el("p", { textContent: `Nothing from today's date in earlier years. Here are videos ${near.label}.` }), tiles(near.list));
  } else if (!list.length) {
    const empty = state.view === "day" ? "No videos from this day in earlier years. Try All videos or pick a date."
      : state.view === "picked" ? `No videos dated ${formatUserDate(state.picked)}. Try another date as DD-MM-YYYY or MM-DD-YYYY.`
      : state.view === "playlist" ? "This playlist has no videos."
      : isShortView ? `No short videos under ${durationLabel(state.shortMax)}${scope === "day" ? " from this day in earlier years" : " in your archive"}.`
      : isLongView ? `No long format videos (${durationLabel(state.longMin)} and over)${scope === "day" ? " from this day in earlier years" : " in your archive"}.`
      : "No videos to show.";
    out.append(loading && !videos.length
      ? el("div", { className: "at-loader" }, el("span", { className: "yt-spinner" }), "Loading your videos…")
      : atEmpty("Nothing to show", empty, PLAY_PATH));
  } else if (state.view === "undated")
    out.append(el("p", { textContent: "These titles have no single clear date, so they are not placed on any day." }), tiles(list));
  else if (state.view === "playlist")
    out.append(tiles(list, "In archive"));
  else if (bucketed)
    yearSections(out, list, scope === "all", isShortView ? "Short" : "Long");
  else if (state.view === "dates") {
    // Reunite every video by month only: no year sections, no day breakdown. Other views are unchanged.
    const byMonth = groups(list, (v) => v.date.slice(5, 7));
    for (const m of [...byMonth.keys()].sort()) {
      const month = byMonth.get(m);
      out.append(el("section", {},
        el("h2", {}, `${MONTHS[m - 1]}`, el("small", { textContent: `(${month.length})` })),
        tiles(month)));
    }
  } else {
    const byYear = groups(list, (v) => v.date.slice(0, 4));
    for (const y of [...byYear.keys()].sort().reverse()) {
      const inside = byYear.get(y);
      const section = el("section", {}, el("h2", {}, y, el("small", { textContent: `${ago(+y)} (${inside.length})` })));
      if (state.view === "all") {
        const byMonth = groups(inside, (v) => v.date.slice(5, 7));
        for (const m of [...byMonth.keys()].sort()) {
          const month = byMonth.get(m);
          section.append(el("h3", { textContent: `${MONTHS[m - 1]} (${month.length})` }));
          section.append(tiles(month));
        }
      } else section.append(tiles(inside));
      out.append(section);
    }
  }
  if (changed) mount(out, history.state?.rows);
  $("#status").textContent = state.view === "playlist" && !pl ? status : status || `${list.length} shown, ${videos.length} saved${saved?.syncedAt ? `, synced ${new Date(saved.syncedAt).toLocaleString()}` : ""}`;
}
