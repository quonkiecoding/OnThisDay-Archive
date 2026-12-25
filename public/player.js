// The one video player. It never moves in the page (moving an iframe restarts it): it is laid over the
// watch page, or shrunk into the corner as a miniplayer. Resume positions sync between devices (store.js).
import { entries, mark, valueOf } from "./store.js";
// Where to start again: nowhere if barely started or nearly finished.
export const resumeAt = (entry) => entry && entry[0] > 10 && entry[0] < entry[1] * 0.95 ? Math.floor(entry[0]) : 0;
export const fraction = (entry) => entry && entry[1] > 0 ? Math.min(1, entry[0] / entry[1]) : 0;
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
export const likelyBlocked = (v) => !!v.private && matchMedia("(pointer: coarse)").matches;
export function privatePanel(href, onTry) {
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const panel = make("div", { className: "private-panel" });
  const actions = make("div", {});
  actions.append(make("a", { href, target: "_blank", rel: "noopener", textContent: "Open in YouTube" }),
    make("button", { type: "button", textContent: "Try playing here", onclick: (e) => { e.stopPropagation(); panel.remove(); onTry(); } }));
  panel.append(make("b", { textContent: "Private video" }),
    make("p", { textContent: "This browser may not share your YouTube sign-in with players on other sites. YouTube itself will play it." }), actions);
  return panel;
}

let api;
const youtubeApi = () => api ||= new Promise((done) => {
  window.onYouTubeIframeAPIReady = () => done(window.YT);
  const script = document.createElement("script");
  script.src = "https://www.youtube.com/iframe_api";
  script.onerror = () => { api = null; script.remove(); }; // videos still play, without resume or autoplay
  document.head.append(script);
});

export function createDock({ onEnded, onExpand }) {
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const box = make("div", { id: "dock", hidden: true });
  const screen = make("div", { className: "dock-screen" });
  const title = make("button", { type: "button", className: "dock-title", title: "Back to the video", onclick: () => onExpand() });
  const shut = make("button", { type: "button", className: "dock-close", textContent: "✕", title: "Close player", onclick: () => close() });
  const bar = make("div", { className: "dock-bar" });
  bar.append(title, shut);
  box.append(screen, bar);
  document.body.append(box);
  let frame = null, player = null, ready = false, id = "", slot = null;

  function save() {
    if (!ready || !id) return;
    // After a switch the player can still report the old video for a moment.
    if (player.getVideoData?.().video_id !== id) return;
    const length = player.getDuration(), at = player.getCurrentTime();
    if (length > 0 && at > 0) { remember(id, at, length); paintProgress(); }
  }
  function changed({ data }) {
    if (data === 2) save();
    if (data === 0 && player.getVideoData?.().video_id === id) { save(); onEnded(); }
  }
  function play(v) {
    box.hidden = false;
    title.textContent = v.title;
    if (v.id === id) return;
    save();
    id = v.id;
    screen.querySelector(".private-panel")?.remove();
    if (likelyBlocked(v)) {
      reset();
      return void screen.append(privatePanel(`https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}`, () => load(v)));
    }
    load(v);
  }
  function reset() { player?.destroy(); screen.replaceChildren(); frame = player = null; ready = false; }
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
      player = new YT.Player(made, { events: { onReady: () => { ready = true; }, onStateChange: changed } });
    });
  }
  // Lays the player over the watch page's placeholder, or docks it in the corner.
  function place(next = slot) {
    slot = next?.isConnected ? next : null;
    box.classList.toggle("mini", !slot);
    if (!slot) return void box.removeAttribute("style");
    const r = slot.getBoundingClientRect();
    Object.assign(box.style, { top: `${r.top + scrollY}px`, left: `${r.left + scrollX}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
  function close() {
    save();
    reset();
    slot = null; id = "";
    box.hidden = true;
  }
  setInterval(() => { if (ready && player.getPlayerState() === 1) save(); }, 5000);
  addEventListener("pagehide", save);
  addEventListener("resize", () => place());
  if ("ResizeObserver" in window) new ResizeObserver(() => place()).observe(document.body);
  return { play, place, close, save, get id() { return id; }, get blocked() { return !!screen.querySelector(".private-panel"); } };
}
