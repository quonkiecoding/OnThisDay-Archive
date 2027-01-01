// The one video player. It never moves in the page (moving an iframe restarts it): it is laid over the
// watch page, or shrunk into the corner as a miniplayer. Resume positions sync between devices (store.js).
import { entries, mark, valueOf } from "./store.js";
// Where to start again: nowhere if barely started or nearly finished.
export const resumeAt = (entry) => entry && entry[0] > 10 && entry[0] < entry[1] * 0.95 ? Math.floor(entry[0]) : 0;
export const fraction = (entry) => entry && entry[1] > 0 ? Math.min(1, entry[0] / entry[1]) : 0;
export const seconds = (stamp) => stamp.split(":").reduce((sum, n) => sum * 60 + Number(n), 0);
// The video before (-1) or after (+1) this one in a playlist. "" at either end.
export const step = (ids, id, by) => ids.includes(id) ? ids[ids.indexOf(id) + by] || "" : "";

export function paintProgress(root = document) {
  for (const thumb of root.querySelectorAll("[data-vid]")) {
    const part = fraction(valueOf("p", thumb.dataset.vid));
    let bar = thumb.querySelector("u.prog");
    if (!part) { bar?.remove(); continue; }
    if (!bar) { bar = thumb.appendChild(document.createElement("u")); bar.className = "prog"; }
    bar.style.width = `${part * 100}%`;
  }
}
const remember = (id, at, length) => mark("p", id, [Math.floor(at), Math.floor(length)]);

// Private videos only play inside another site if the browser sends YouTube's sign-in cookies to the
// player. Phones mostly block that, so offer YouTube itself first.
// Once "Try playing here" has worked on this device, stop asking. A later failure asks again.
const TRY_KEY = "onthisday.tryhere";
const tryWorked = () => { try { return localStorage.getItem(TRY_KEY) === "1"; } catch { return false; } };
export function rememberTry(worked) { try { worked ? localStorage.setItem(TRY_KEY, "1") : localStorage.removeItem(TRY_KEY); } catch {} }
export const likelyBlocked = (v) => !!v.private && matchMedia("(pointer: coarse)").matches && !tryWorked();

const make = (tag, props) => Object.assign(document.createElement(tag), props);
function panelOf(heading, text, href, buttons) {
  const panel = make("div", { className: "private-panel" }), actions = make("div", {});
  actions.append(make("a", { href, target: "_blank", rel: "noopener", textContent: "Open in YouTube" }),
    ...buttons.filter(([, run]) => run).map(([label, run]) => make("button", { type: "button", textContent: label,
      onclick: (e) => { e.stopPropagation(); run(panel); } })));
  panel.append(make("b", { textContent: heading }), make("p", { textContent: text }), actions);
  return panel;
}
export const privatePanel = (href, onTry, onNext) => panelOf("Private video",
  "To play it here, sign in at youtube.com in this browser and allow cross-site cookies.",
  href, [["Try playing here", (panel) => { panel.remove(); onTry(); }], ["Next", onNext]]);
// The player script did not load (a blocker, or a bad connection), so the app cannot control the player.
export const noControlsPanel = (href, onNext) => panelOf("Player controls did not load", "Check your connection or content blocker, or watch on YouTube.", href, [["Next", onNext]]);
// Deleted, private, or not allowed to play on other sites: the player only says that it failed.
// A private video that fails is almost always the browser withholding YouTube's sign-in cookie from the player.
export const failPanel = (href, onNext, isPrivate, onRetry) => panelOf("This video can’t play here",
  isPrivate ? "It’s private. Sign in at youtube.com in this browser, allow cross-site cookies, then try again."
    : "It may be deleted, private, or blocked from playing on other sites.", href, [["Try again", isPrivate && onRetry], ["Next", onNext]]);

let api;
export const youtubeApi = () => api ||= new Promise((done) => {
  window.onYouTubeIframeAPIReady = () => done(window.YT);
  const script = document.createElement("script");
  script.src = "https://www.youtube.com/iframe_api";
  script.onerror = () => { api = null; script.remove(); done(null); }; // videos still play, without resume or autoplay
  document.head.append(script);
});

const MAX_SKIPS = 5; // stop rather than run through a whole list of broken videos
const MAX_TRIES = 4; // fresh players to try after errors, counted once per chosen video
export function createDock({ onEnded, onExpand, onNext, hasNext }) {
  const box = make("div", { id: "dock", hidden: true });
  const screen = make("div", { className: "dock-screen" });
  const title = make("button", { type: "button", className: "dock-title", title: "Back to the video", onclick: () => onExpand() });
  const shut = make("button", { type: "button", className: "dock-close", textContent: "✕", title: "Close player", onclick: () => close() });
  const bar = make("div", { className: "dock-bar" });
  bar.append(title, shut);
  box.append(screen, bar);
  document.body.append(box);
  let frame = null, player = null, ready = false, id = "", slot = null;
  // auto: the next play() comes from autoplay. byItself: the current video did.
  let auto = false, byItself = false, skips = 0, current = null, tried = "", tries = 0, timer = 0;
  const watchHref = (v) => `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`;
  const next = () => hasNext() ? () => onNext() : null;
  function skip(wait) {
    if (!byItself || skips >= MAX_SKIPS || !hasNext()) return;
    skips++;
    const from = id;
    setTimeout(() => { if (id === from) { auto = true; onNext(); } }, wait);
  }

  function save() {
    try { savePosition(); } catch {}
  }
  function savePosition() {
    if (!ready || !id) return;
    // After a switch the player can still report the old video for a moment.
    if (player.getVideoData?.().video_id !== id) return;
    const length = player.getDuration(), at = player.getCurrentTime();
    if (length > 0 && at > 0) { remember(id, at, length); paintProgress(); }
  }
  function retry(wait) {
    if (tries >= MAX_TRIES) return false;
    tries++;
    const from = id;
    clearTimeout(timer);
    timer = setTimeout(() => { if (id === from) { reset(); load(current); } }, wait);
    return true;
  }
  function failed() {
    if (!id || screen.querySelector(".private-panel")) return;
    if (retry((tries + 1) * 1000)) return;
    if (current.private) rememberTry(false);
    screen.append(failPanel(watchHref(current), next(), current.private,
      // A fresh player, so that a changed sign-in or cookie setting is picked up.
      () => { const v = current; reset(); tried = v.id; byItself = false; tries = 0; load(v); }));
    skip(1500);
  }
  function changed({ data }) {
    if (data === 1) { skips = 0; clearTimeout(timer); if (tried === id) rememberTry(true); }
    if (data === 2) save();
    if (data === 0 && player.getVideoData?.().video_id === id) { save(); onEnded(); }
  }
  function play(v) {
    const fromAutoplay = auto;
    auto = false;
    box.hidden = false;
    title.textContent = v.title;
    if (v.id === id) return;
    save();
    id = v.id; current = v; byItself = fromAutoplay; tried = ""; tries = 0;
    clearTimeout(timer);
    // A chosen video gets a fresh player on phones. Autoplay keeps the old one, which is already allowed to play.
    // A player that never became ready cannot be reused anywhere.
    if (frame && (!ready || (!fromAutoplay && matchMedia("(pointer: coarse)").matches))) reset();
    screen.querySelector(".private-panel")?.remove();
    if (likelyBlocked(v)) {
      // Keep a working player for the rest of the queue: a new one may not be allowed to autoplay.
      if (ready) player.stopVideo(); else reset();
      screen.append(privatePanel(watchHref(v), () => { tried = v.id; load(v); }, next()));
      return void skip(1500);
    }
    load(v);
  }
  function reset() { clearTimeout(timer); try { player?.destroy(); } catch {} screen.replaceChildren(); frame = player = null; ready = false; }
  function load(v) {
    const start = resumeAt(valueOf("p", id));
    if (ready) return player.loadVideoById({ videoId: id, startSeconds: start });
    if (!frame) {
      frame = make("iframe", { allow: "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share", allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin" });
      screen.append(frame);
    }
    frame.title = v.title;
    frame.src = `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}${start ? `&start=${start}` : ""}`;
    const made = frame;
    youtubeApi().then((YT) => {
      if (player || frame !== made) return;
      if (!YT) return;
      player = new YT.Player(made, { events: { onReady: () => { ready = true; }, onStateChange: changed, onError: failed } });
    });
  }
  // Lays the player over the watch page's placeholder, or docks it in the corner.
  // Watch the frame and its column too: they can change while the page keeps the same size.
  const watcher = "ResizeObserver" in window ? new ResizeObserver(() => place()) : null;
  watcher?.observe(document.body);
  function place(next = slot) {
    const found = next?.isConnected ? next : null;
    if (found !== slot && watcher) {
      if (slot) { watcher.unobserve(slot); if (slot.parentElement) watcher.unobserve(slot.parentElement); }
      if (found) { watcher.observe(found); watcher.observe(found.parentElement); }
    }
    slot = found;
    box.classList.toggle("mini", !slot);
    if (!slot) return void box.removeAttribute("style");
    const r = slot.getBoundingClientRect();
    Object.assign(box.style, { top: `${r.top + scrollY}px`, left: `${r.left + scrollX}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
  function close() {
    save();
    reset();
    slot = null; id = ""; auto = false;
    box.hidden = true;
  }
  setInterval(() => { if (ready && player.getPlayerState() === 1) save(); }, 5000);
  addEventListener("pagehide", save);
  addEventListener("resize", () => place());
  return { play, place, close, save, advance: () => { auto = true; }, get id() { return id; }, get yt() { return ready ? player : null; }, get blocked() { return !!screen.querySelector(".private-panel"); } };
}
