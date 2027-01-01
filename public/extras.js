// YouTube-style extras: queue, shortcuts, theatre mode, hover previews, timestamps, view counts, loading bar.
import { paintProgress, seconds } from "./player.js";
import { el, readLS, writeLS } from "./dom.js";
import { api } from "./api.js";

const QUEUE = "onthisday.queue", THEATRE = "onthisday.theatre";
export const upNext = () => readLS(QUEUE, []);
const save = (ids) => writeLS(QUEUE, ids);
export const dequeue = (id) => save(upNext().filter((x) => x !== id));
export const enqueue = (id, first) => {
  const rest = upNext().filter((x) => x !== id);
  save(first ? [id, ...rest] : [...rest, id]);
};

export function startExtras({ dock, findVideo, playStep, redraw }) {
  const $ = (s) => document.querySelector(s);
  const theatre = () => { writeLS(THEATRE, document.body.classList.toggle("theatre")); dock.place(); };
  document.body.classList.toggle("theatre", !!readLS(THEATRE, false));

  addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || !dock.id) return;
    if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    const key = e.key.toLowerCase(), yt = dock.yt;
    const run = {
      k: yt && (() => yt.getPlayerState() === 1 ? yt.pauseVideo() : yt.playVideo()),
      j: yt && (() => yt.seekTo(Math.max(0, yt.getCurrentTime() - 10), true)),
      l: yt && (() => yt.seekTo(yt.getCurrentTime() + 10, true)),
      m: yt && (() => yt.isMuted() ? yt.unMute() : yt.mute()),
      f: () => document.fullscreenElement ? document.exitFullscreen() : $("#dock .dock-screen")?.requestFullscreen?.(),
      t: $(".watch-grid") && theatre,
      n: e.shiftKey && (() => playStep(1)),
    }[key];
    if (run) { e.preventDefault(); run(); }
  });

  // Muted preview after a second of hovering. Mouse only, one at a time.
  let timer = 0, over = null, preview = null;
  const stop = () => { clearTimeout(timer); preview?.remove(); preview = over = null; };
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) {
    addEventListener("mouseover", (e) => {
      const thumb = e.target.closest?.("a [data-vid]") || null;
      if (thumb === over) return;
      stop();
      over = thumb;
      if (!thumb || findVideo(thumb.dataset.vid)?.private) return;
      timer = setTimeout(() => {
        preview = el("iframe", { className: "preview", title: "Preview", allow: "autoplay",
          src: `https://www.youtube.com/embed/${encodeURIComponent(thumb.dataset.vid)}?autoplay=1&mute=1&controls=0&playsinline=1&rel=0` });
        thumb.append(preview);
      }, 1000);
    });
    addEventListener("click", stop, true);
  }

  const loading = () => {
    $("#loadbar")?.remove();
    const bar = el("div", { id: "loadbar" });
    bar.onanimationend = () => bar.remove();
    document.body.append(bar);
  };
  addEventListener("click", (e) => { if (!e.ctrlKey && !e.metaKey && e.target.closest?.("a[href^='#'], .at-card, a.video, [data-at], [data-view]")) loading(); }, true);
  addEventListener("popstate", loading);

  function timestamps() {
    for (const node of [...($(".yt-desc-text")?.childNodes || [])]) {
      if (node.nodeType !== 3) continue;
      const parts = node.textContent.split(/\b((?:\d{1,2}:)?[0-5]?\d:[0-5]\d)\b/);
      if (parts.length < 2) continue;
      node.replaceWith(...parts.map((part, i) => i % 2 ? el("button", { type: "button", className: "stamp", textContent: part,
        onclick: () => { dock.yt?.seekTo(seconds(part), true); dock.yt?.playVideo(); } }) : part));
    }
  }

  function queuePanel() {
    const side = $(".watch-side"), ids = upNext().filter((id) => findVideo(id)), old = $("#userQueue");
    if (!side || old?.dataset.sig === ids.join()) return;
    old?.remove();
    if (!ids.length) return;
    const move = (id, to) => { const list = ids.filter((x) => x !== id); list.splice(to, 0, id); save(list); redraw(); queuePanel(); };
    const box = el("div", { id: "userQueue", className: "queue" }, el("b", { textContent: `Queue · ${ids.length}` }));
    box.dataset.sig = ids.join();
    ids.forEach((id, i) => {
      const button = (text, label, run) => el("button", { type: "button", textContent: text, title: label, onclick: run });
      const row = el("div", { className: "queue-item", draggable: true }, el("span", { textContent: findVideo(id).title }),
        button("↑", "Move up", () => move(id, Math.max(0, i - 1))), button("✕", "Remove", () => { dequeue(id); redraw(); queuePanel(); }));
      row.ondragstart = (e) => e.dataTransfer.setData("text/plain", id);
      row.ondragover = (e) => e.preventDefault();
      row.ondrop = (e) => { e.preventDefault(); const from = e.dataTransfer.getData("text/plain"); if (ids.includes(from)) move(from, i); };
      box.append(row);
    });
    side.prepend(box);
  }

  // View counts: 50 per request, kept for this visit only.
  const views = new Map();
  let busy = false, failed = false;
  async function viewCounts() {
    const cards = [...document.querySelectorAll("a [data-vid]")];
    for (const thumb of cards) {
      const meta = thumb.closest("a").querySelector(".at-meta, .meta, .yt-s-meta:last-child"), n = views.get(thumb.dataset.vid);
      if (meta && n && !meta.querySelector(".views"))
        meta.append(el("span", { className: "views", textContent: ` · ${Number(n).toLocaleString("en", { notation: "compact" })} view${n === "1" ? "" : "s"}` }));
    }
    const ids = [...new Set(cards.map((t) => t.dataset.vid))].filter((id) => !views.has(id)).slice(0, 50);
    if (busy || failed || !ids.length) return;
    busy = true;
    try {
      const found = (await api("/api/views", { ids: ids.join(",") })).views;
      for (const id of ids) views.set(id, found[id] || "");
    } catch { failed = true; }
    busy = false;
    if (!failed) viewCounts();
  }

  let waiting = false;
  new MutationObserver(() => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => {
      waiting = false;
      paintProgress();
      const controls = $(".yt-controls");
      if (controls && !controls.querySelector(".theatre-btn"))
        controls.append(el("button", { type: "button", className: "yt-act theatre-btn", textContent: "Theatre", title: "Theatre mode (T)", onclick: theatre }));
      timestamps(); queuePanel(); viewCounts();
    });
  }).observe(document.body, { childList: true, subtree: true });
}
