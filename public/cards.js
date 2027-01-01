import { isYouTubeShort, timeAgo } from "./videos.js";
import { closePopup, openPopup } from "./popup.js";
import { clock, el } from "./dom.js";
import { CHEV_LEFT, CHEV_RIGHT, svgIcon } from "./icons.js";
import { laterIds, toggleLater, watchHistory } from "./activity.js";
import { enqueue } from "./extras.js";
import { queueCards } from "./batch.js";
import { storedThumb } from "./thumbs.js";
import { AT_BATCH, channel, copyLink, currentPlaylistIds, fmtDate, now, render, shortHref, shortThumbOf, state, thumbFallback, today, videos, youtubeHref } from "./app.js";
import { openWatch, tubeRoute } from "./routes.js";
// Pictures come from this site's own saved copy. Until there is one, YouTube's link is tried.
export function thumbImg(v) {
  const img = el("img", { alt: "", loading: "lazy", decoding: "async" });
  img.dataset.thumb = v.id;
  const show = (found) => {
    img.parentElement?.classList.toggle("no-thumb", !found);
    img.style.visibility = found ? "" : "hidden";
  };
  img.onerror = () => { if (v.thumb && img.getAttribute("src") !== v.thumb) img.src = v.thumb; else show(false); };
  img.onload = () => show(img.naturalWidth > 120); // 120px wide is YouTube's grey "missing" picture
  img.src = storedThumb(v.id);
  return img;
}
// Swaps newly saved pictures into cards already on the page.
export function paintStored(ids) {
  const saved = new Set(ids);
  for (const img of document.querySelectorAll("img[data-thumb]")) {
    const own = storedThumb(img.dataset.thumb);
    if (saved.has(img.dataset.thumb) && (img.style.visibility === "hidden" || img.getAttribute("src") !== own)) img.src = own;
  }
}
// Cards are links, so the menu button sits beside the link, inside a wrapper.
export function withMenu(link, v, kind) { // link is null in history rows
  const button = el("button", { type: "button", className: "card-more", textContent: "⋮", "aria-label": `Actions for ${v.title}`, "aria-haspopup": "true", "aria-expanded": "false" });
  button.onclick = () => (button.getAttribute("aria-expanded") === "true" ? closePopup() : cardMenu(button, v));
  return el("div", { className: `card-wrap ${kind}` }, link, button);
}
function cardMenu(button, v) {
  const item = (text, run) => el("button", { type: "button", textContent: text, onclick: () => { closePopup(); run(); } });
  const menu = el("div", { className: "menu-pop card-menu", role: "group", "aria-label": "Video actions" },
    item(laterIds().includes(v.id) ? "Remove from Watch later" : "Save to Watch later", () => { toggleLater(v.id); render(); }),
    item("Play next", () => { enqueue(v.id, true); render(); }),
    item("Add to queue", () => { enqueue(v.id); render(); }),
    item("Copy link", () => copyLink(youtubeHref(v))),
    el("a", { href: youtubeHref(v), target: "_blank", rel: "noopener", textContent: "Open on YouTube", onclick: () => closePopup() }));
  document.body.append(menu);
  const at = button.getBoundingClientRect(), box = menu.getBoundingClientRect();
  menu.style.left = `${scrollX + Math.max(8, at.right - box.width)}px`;
  menu.style.top = `${scrollY + (at.bottom + box.height > innerHeight ? at.top - box.height - 4 : at.bottom + 4)}px`;
  button.setAttribute("aria-expanded", "true");
  openPopup(menu, button, () => { menu.remove(); button.setAttribute("aria-expanded", "false"); });
}

export const card = (v, tag = "") => {
  const inPlaylist = currentPlaylistIds.has(v.id);
  return withMenu(el("a", { className: "video", href: youtubeHref(v), target: "_blank", rel: "noopener",
    onclick: (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; // keep new-tab behaviour
      e.preventDefault();
      openWatch(v);
    } },
    el("span", { className: "thumb", "data-vid": v.id },
      thumbImg(v),
      el("b", { textContent: clock(v.length) }),
      tag && el("i", { className: "thumb-tag", textContent: tag })),
    el("span", { className: "title", textContent: v.title }),
    el("span", { className: "meta" }, el("span", { textContent: v.date ? [fmtDate(v.date), timeAgo(v.date, today)].filter(Boolean).join(" · ") : "No date" }),
      inPlaylist && tag !== "In archive" ? el("em", { className: "pill-tag", textContent: "In playlist" }) : null)), v, "video-wrap");
};
export const order = (a, b) => state.sort === "long" ? b.length - a.length
  : (!a.date - !b.date) || a.date.localeCompare(b.date) || a.title.localeCompare(b.title, undefined, { numeric: true });
export const tiles = (list, tag = "") => queueCards(el("div", { className: "tiles" }), [...list].sort(order), (v) => card(v, tag));
export const groups = (list, key) => list.reduce((m, v) => m.set(key(v), [...(m.get(key(v)) || []), v]), new Map());
export const ago = (y) => { const n = now.getFullYear() - y; return n === 0 ? "this year" : n > 0 ? `${n} year${n > 1 ? "s" : ""} ago` : ""; };

export const atEmpty = (title, text, icon = null) => el("div", { className: "at-empty" }, icon ? svgIcon(icon, 48) : null,
  el("h2", { textContent: title }), el("p", { textContent: text }),
  videos.length ? el("button", { className: "pill", type: "button", textContent: "Go to Home", onclick: () => tubeRoute("at") })
    : el("a", { className: "pill", href: "/settings", textContent: "Open Settings" }));
export const openWatchHandler = (v) => (e) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  if (isYouTubeShort(v)) tubeRoute("at-shorts", { id: v.id });
  else tubeRoute("at-watch", { id: v.id });
};
export function atCard(v, opts = {}) {
  const watched = opts.watched !== false && watchHistory.some((h) => h.id === v.id);
  return withMenu(el("a", { className: "at-card", href: youtubeHref(v), onclick: openWatchHandler(v) },
    el("span", { className: "at-thumb", "data-vid": v.id },
      thumbImg(v),
      clock(v.length) && el("b", { className: "at-dur", textContent: clock(v.length) }),
      watched && el("i", { className: "at-watched", title: "Watched" })),
    el("span", { className: "at-info" }, atAvatar(),
      el("span", { className: "at-text" },
        el("span", { className: "at-title", textContent: v.title }),
        el("span", { className: "at-ch", textContent: channel.title }),
        el("span", { className: "at-meta", textContent: [v.date ? fmtDate(v.date) : "No date", timeAgo(v.date, today), ...(opts.extraMeta || [])].filter(Boolean).join(" · ") })))), v, "at-wrap");
}
export function shortCard(v) {
  return withMenu(el("a", { className: "short-card", href: shortHref(v), title: v.title,
    onclick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); tubeRoute("at-shorts", { id: v.id }); } },
    el("img", { src: shortThumbOf(v), alt: "", loading: "lazy", onerror: thumbFallback(v) }),
    clock(v.length) && el("span", { className: "sc-dur", textContent: clock(v.length) }),
    el("b", { textContent: v.title })), v, "short-wrap");
}
function wireRow(row, prev, next) {
  const update = () => {
    prev.hidden = row.scrollLeft <= 4;
    next.hidden = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4;
  };
  const step = (dir) => row.scrollBy({ left: dir * Math.max(240, row.clientWidth * 0.8), behavior: "smooth" });
  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  row.addEventListener("scroll", update, { passive: true });
  window.addEventListener("resize", update, { passive: true });
  requestAnimationFrame(update);
}
export function shelfSection({ title, icon, cards, more, onMore, cls = "" }) {
  const row = el("div", { className: "at-row" }, ...cards);
  const prev = el("button", { className: "at-arrow prev", type: "button", "aria-label": `Scroll ${title} left` }, svgIcon(CHEV_LEFT, 20));
  const next = el("button", { className: "at-arrow next", type: "button", "aria-label": `Scroll ${title} right` }, svgIcon(CHEV_RIGHT, 20));
  wireRow(row, prev, next);
  const head = el("div", { className: "at-shelf-head" }, icon ? svgIcon(icon, 26) : null,
    el("h2", { textContent: title }),
    more ? el("button", { className: "at-more", type: "button", onclick: onMore }, more, svgIcon(CHEV_RIGHT, 18)) : null);
  return el("section", { className: `at-shelf ${cls}` }, head, el("div", { className: "at-row-wrap" }, prev, row, next));
}
const skelCard = () => el("div", { className: "at-card skel" },
  el("span", { className: "at-thumb sk" }),
  el("span", { className: "at-info" }, el("span", { className: "at-avatar sk" }),
    el("span", { className: "at-text" }, el("span", { className: "sk-line w90" }), el("span", { className: "sk-line w60" }), el("span", { className: "sk-line w40" }))));
const skelSuggest = () => el("div", { className: "yt-suggest skel" },
  el("span", { className: "yt-s-thumb sk" }),
  el("span", { className: "yt-s-info" }, el("span", { className: "sk-line w90" }), el("span", { className: "sk-line w90" }), el("span", { className: "sk-line w50" })));
export const skelWatcher = (title, text) => el("div", { className: "player-loading" }, el("span", { className: "yt-spinner big", "aria-hidden": "true" }), el("span", { textContent: text }));
export function renderTubeSkeleton(body, view) {
  body.setAttribute("aria-busy", "true");
  body.replaceChildren();
  if (view === "at-watch") {
    body.append(el("div", { className: "watch-grid" },
      el("div", { className: "watch-main" },
        el("div", { className: "yt-player skeleton" }, skelWatcher("", "Loading video…")),
        el("span", { className: "sk-line big w70" }), el("span", { className: "sk-line big w40" }),
        el("div", { className: "sk-row" }, el("span", { className: "sk-circle" }), el("span", { className: "sk-line w30" }))),
      el("aside", { className: "watch-side" }, el("span", { className: "sk-line w30" }), ...Array.from({ length: 6 }, skelSuggest))));
    return;
  }
  if (view === "at-shorts") {
    body.append(el("div", { className: "shorts-feed short-skeleton", "aria-hidden": "true" },
      el("div", { className: "short-slide" }, el("div", { className: "short-stage" },
        el("div", { className: "short-player skeleton" }, skelWatcher("", "Loading Short…")),
        el("div", { className: "short-rail" }, el("span", { className: "sk-line big w70" }), el("span", { className: "sk-line w40" }),
          el("span", { className: "sk-line w50" }), el("span", { className: "sk-line w60" }))))));
    return;
  }
  if (view === "at-history") {
    body.append(el("div", { className: "hist-head" }, el("h1", { textContent: "Watch history" })),
      el("div", { className: "hist-list" }, ...Array.from({ length: 5 }, () => el("div", { className: "hist-row skel" },
        el("span", { className: "hist-thumb sk" }),
        el("span", { className: "hist-info" }, el("span", { className: "sk-line w80" }), el("span", { className: "sk-line w40" }), el("span", { className: "sk-line w50" }))))));
    return;
  }
  body.append(el("div", { className: "at-grid" }, ...Array.from({ length: AT_BATCH }, skelCard)));
}

export const avatarContent = () => channel.avatar ? el("img", { src: channel.avatar, alt: "" }) : channel.title.slice(0, 1).toUpperCase();
export const atAvatar = () => el("span", { className: "at-avatar", "aria-hidden": "true" }, avatarContent());
