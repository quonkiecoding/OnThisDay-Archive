import { $, clock, el, toast } from "./dom.js";
import { CHEV_LEFT, CHEV_RIGHT, MUTED_PATH, OPEN_PATH, PAUSE_PATH, PLAY_PATH, SOUND_PATH, TRIANGLE_PATH, SAVED_PATH, SAVE_PATH, SHARE_PATH, SHORTS_PATH, THUMB_DOWN, THUMB_UP, svgIcon } from "./icons.js";
import { addHistory, disliked, laterIds, liked, toggleLater, toggleReaction } from "./activity.js";
import { atAvatar, atEmpty, skelWatcher } from "./cards.js";
import { failPanel, noControlsPanel, likelyBlocked, privatePanel, rememberTry, youtubeApi } from "./player.js";
import { ALLOW, channel, copyLink, embedUrl, fmtDate, loading, now, shortHref, shortThumbOf, shortsFeed, state, thumbFallback, videos } from "./app.js";
import { tubeHash, tubeRoute } from "./routes.js";
let muted = false; // the Sound choice, kept from one Short to the next
// The app's own controls. A layer over the player takes every touch, so a swipe always scrolls the feed.
// Only the Short on screen has a player: several at once broke autoplay on phones.
const MAX_TRIES = 4; // fresh players to try after errors
function shortPlayer(v, box, buttons) {
  let yt = null, frame = null, ready = false, active = false, state = -1, timer = 0, retryTimer = 0, tries = 0;
  const tap = el("span", { className: "short-tap" }, svgIcon(TRIANGLE_PATH, 30), el("span", { textContent: "Tap to play" }));
  const layer = el("div", { className: "short-touch", onclick: () => toggle() }, tap);
  const paint = () => {
    if (!active) return;
    const playing = state === 1 || state === 3;
    buttons.play.replaceChildren(svgIcon(playing ? PAUSE_PATH : TRIANGLE_PATH, 22), el("span", { textContent: playing ? "Pause" : "Play" }));
    buttons.sound.replaceChildren(svgIcon(muted ? MUTED_PATH : SOUND_PATH, 22), el("span", { textContent: muted ? "Muted" : "Sound" }));
  };
  const waiting = () => state !== 1 && state !== 3;
  // Phones may refuse to autoplay with sound. Play muted then, and only ask for a tap if that fails too.
  function blocked() {
    if (!active || !ready || !waiting()) return;
    if (muted) return box.classList.add("tap");
    muted = true; yt.mute(); yt.playVideo(); paint();
    toast("Playing without sound. Press Muted to turn it on.");
    clearTimeout(timer);
    timer = setTimeout(blocked, 1500);
  }
  function toggle() {
    if (!ready || !active) return;
    clearTimeout(timer);
    if (!waiting()) return yt.pauseVideo();
    yt.playVideo();
    // Some phones only let a player start without sound.
    timer = setTimeout(() => { if (!active || !ready || !waiting()) return; muted = true; yt.mute(); yt.playVideo(); paint(); toast("Playing without sound. Press Muted to turn it on."); }, 1200);
  }
  function start() {
    if (!ready || !active) return;
    if (muted) yt.mute();
    yt.playVideo();
    clearTimeout(timer);
    timer = setTimeout(blocked, 2000);
  }
  function drop() {
    clearTimeout(timer); clearTimeout(retryTimer);
    try { yt?.destroy(); } catch {}
    yt = frame = null; ready = false; state = -1;
    box.classList.remove("ready", "tap");
    for (const node of box.querySelectorAll("iframe,.short-touch,.player-loading")) node.remove();
  }
  // Starts again with a fresh player. False when out of tries.
  function retry(wait) {
    if (tries >= MAX_TRIES) return false;
    tries++;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => { if (!box.isConnected) return; drop(); load(); }, wait);
    return true;
  }
  function fail() {
    if (retry((tries + 1) * 1000)) return;
    if (v.private && active) rememberTry(false);
    box.classList.add("ready");
    if (!box.querySelector(".private-panel")) box.append(failPanel(shortHref(v), () => shortStep(1), v.private));
  }
  function load() {
    if (frame || box.querySelector(".private-panel")) return;
    const made = frame = el("iframe", { title: v.title, allow: ALLOW, allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin" });
    made.onload = () => { if (frame === made) box.classList.add("ready"); };
    box.append(skelWatcher("", "Loading Short…"), made, layer);
    made.src = embedUrl(v.id, `&loop=1&playlist=${encodeURIComponent(v.id)}&playsinline=1&controls=0&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`);
    setTimeout(() => { if (frame === made) box.classList.add("ready"); }, 6000);
    youtubeApi().then((YT) => {
      if (frame !== made || !made.isConnected) return;
      if (!YT) return box.append(noControlsPanel(shortHref(v), () => shortStep(1)));
      yt = new YT.Player(made, { events: {
        onReady: () => { if (frame !== made) return; ready = true; start(); },
        onStateChange: ({ data }) => {
          if (frame !== made) return;
          state = data;
          if (data === 1) {
            box.classList.remove("tap");
            if (v.private) rememberTry(true);
          }
          if (data === 2) box.classList.add("tap");
          paint();
        },
        onAutoplayBlocked: blocked,
        onError: () => { if (frame === made) fail(); },
      } });
    });
  }
  function activate() {
    active = true;
    buttons.play.onclick = toggle;
    buttons.sound.onclick = () => { muted = !muted; if (ready) muted ? yt.mute() : yt.unMute(); paint(); };
    paint();
    load();
  }
  function stop() {
    active = false; drop();
    buttons.play.onclick = buttons.sound.onclick = null;
    box.querySelector(".private-panel")?.remove();
  }
  return { activate, stop };
}
export function shortStep(delta) {
  const feed = $(".shorts-feed");
  if (!feed || state.view !== "at-shorts") return;
  const slides = [...feed.querySelectorAll(".short-slide")];
  if (!slides.length) return;
  const height = feed.clientHeight || 1;
  const idx = Math.max(0, Math.min(slides.length - 1, Math.round(feed.scrollTop / height)));
  const next = slides[idx + delta];
  if (!next) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  feed.scrollTo({ top: next.offsetTop, behavior: reduce ? "auto" : "smooth" });
}
export function renderShortsView(body) {
  const shorts = shortsFeed();
  if (!shorts.length) {
    body.replaceChildren();
    body.append(atEmpty("No YouTube Shorts yet", "Shorts only lists uploads that YouTube serves at youtube.com/shorts/<id>. Regular short uploads stay in Home and in the Short videos tab.", SHORTS_PATH));
    return;
  }
  let idx = state.shortId ? shorts.findIndex((s) => s.id === state.shortId) : 0;
  if (idx < 0) idx = 0;
  const buttonsOf = new Map();
  let playingNow = null;
  const slide = (v, i) => {
    const player = el("div", { className: "short-player" },
      el("img", { className: "short-poster", src: shortThumbOf(v), alt: "", loading: i <= 1 ? "eager" : "lazy", onerror: thumbFallback(v) }));
    const likeBtn = el("button", { className: "short-act", type: "button", "aria-pressed": String(liked.has(v.id)), title: "Like" }, svgIcon(THUMB_UP, 22), el("span", { textContent: "Like" }));
    const dislikeBtn = el("button", { className: "short-act", type: "button", "aria-pressed": String(disliked.has(v.id)), title: "Dislike" }, svgIcon(THUMB_DOWN, 22), el("span", { textContent: "Dislike" }));
    const syncReactions = () => { likeBtn.setAttribute("aria-pressed", String(liked.has(v.id))); dislikeBtn.setAttribute("aria-pressed", String(disliked.has(v.id))); };
    likeBtn.onclick = () => { toggleReaction(v.id, "like"); syncReactions(); };
    dislikeBtn.onclick = () => { toggleReaction(v.id, "dislike"); syncReactions(); };
    const saveShort = el("button", { className: "short-act", type: "button", title: "Watch later", onclick: () => paintSaved(toggleLater(v.id)) });
    const paintSaved = (on) => { saveShort.setAttribute("aria-pressed", String(on)); saveShort.replaceChildren(svgIcon(on ? SAVED_PATH : SAVE_PATH, 22), el("span", { textContent: on ? "Saved" : "Save" })); };
    paintSaved(laterIds().includes(v.id));
    const playBtn = el("button", { className: "short-act short-play", type: "button" }), soundBtn = el("button", { className: "short-act short-sound", type: "button" });
    buttonsOf.set(v.id, { play: playBtn, sound: soundBtn });
    const rail = el("div", { className: "short-rail" },
      el("div", { className: "short-copy" },
        el("div", { className: "yt-chan-id" }, atAvatar(), el("div", { className: "yt-chan-name" }, el("b", { textContent: channel.title }), el("span", { textContent: "YouTube Short" }))),
        el("h2", { className: "short-title", textContent: v.title }),
        el("p", { className: "shorts-meta", textContent: [v.date ? fmtDate(v.date) : "No date", clock(v.length), `Short ${i + 1} of ${shorts.length}`].filter(Boolean).join(" · ") }),
        el("p", { className: "short-hint", textContent: "Scroll, swipe or use ↑ ↓ for more Shorts" })),
      el("div", { className: "short-actions" },
        playBtn, soundBtn,
        likeBtn, dislikeBtn,
        saveShort,
        el("button", { className: "short-act", type: "button", title: "Share this Short", onclick: () => copyLink(shortHref(v)) }, svgIcon(SHARE_PATH, 22), el("span", { textContent: "Share" })),
        el("a", { className: "short-act", href: shortHref(v), target: "_blank", rel: "noopener", title: "Open this Short on youtube.com/shorts" }, svgIcon(OPEN_PATH, 22), el("span", { textContent: "YouTube" })),
        el("button", { className: "short-act", type: "button", title: "Open the ArchiveTube watch page", onclick: () => tubeRoute("at-watch", { id: v.id }) }, svgIcon(PLAY_PATH, 22), el("span", { textContent: "Watch page" })),
        el("div", { className: "short-nav" },
          el("button", { className: "short-step", type: "button", disabled: i === 0, title: "Previous Short (↑)", "aria-label": "Previous Short", onclick: () => shortStep(-1) }, svgIcon(CHEV_LEFT, 20), el("span", { textContent: "Previous" })),
          el("button", { className: "short-step", type: "button", disabled: i === shorts.length - 1, title: "Next Short (↓)", "aria-label": "Next Short", onclick: () => shortStep(1) }, svgIcon(CHEV_RIGHT, 20), el("span", { textContent: "Next" })))));
    return el("article", { className: "short-slide", "data-id": v.id, "aria-label": `${i + 1} of ${shorts.length}: ${v.title}` },
      el("div", { className: "short-stage" }, player, rail));
  };
  const slides = shorts.slice(0, idx + 10).map(slide);
  const feed = el("div", { className: "shorts-feed", role: "feed", "aria-label": "YouTube Shorts", tabIndex: "0" }, ...slides);
  body.replaceChildren(feed);
  const byId = new Map(shorts.map((v) => [v.id, v]));
  const slideOf = new Map(slides.map((s) => [s.dataset.id, s]));
  let activeId = null;
  const grow = (upTo) => {
    while (slideOf.size < Math.min(upTo, shorts.length)) {
      const node = slide(shorts[slideOf.size], slideOf.size);
      feed.append(node); slideOf.set(node.dataset.id, node); state.shortsObserver?.observe(node);
    }
  };
  const activate = (id) => {
    if (!byId.has(id) || activeId === id) return;
    if (activeId) {
      const old = slideOf.get(activeId);
      playingNow?.stop(); playingNow = null;
      old?.classList.remove("active");
      old?.removeAttribute("aria-current");
    }
    const v = byId.get(id), slide = slideOf.get(id), at = shorts.indexOf(v);
    activeId = id; state.shortId = id; state.playingShort = id;
    slide.classList.add("active"); slide.setAttribute("aria-current", "true");
    addHistory(id);
    grow(at + 10);
    document.title = `${v.title} · OnThisDay`;
    // Pictures for five Shorts are fetched ahead; the video only for the one on screen.
    for (const x of shorts.slice(Math.max(0, at - 1), Math.max(0, at - 1) + 5)) slideOf.get(x.id).querySelector(".short-poster").loading = "eager";
    const box = slide.querySelector(".short-player"), own = playingNow = shortPlayer(v, box, buttonsOf.get(id));
    if (likelyBlocked(v)) box.append(privatePanel(shortHref(v), () => own.activate(), () => shortStep(1)));
    else own.activate();
    const hash = tubeHash();
    if (location.hash !== hash) history.replaceState(null, "", hash);
  };
  feed.scrollTop = slides[idx].offsetTop;
  activate(shorts[idx].id);
  if ("IntersectionObserver" in window) {
    state.shortsObserver = new IntersectionObserver((entries) => {
      let best = null;
      for (const en of entries) if (en.isIntersecting && (!best || en.intersectionRatio > best.intersectionRatio)) best = en;
      if (best && best.intersectionRatio >= 0.55) activate(best.target.dataset.id);
    }, { root: feed, threshold: [0.12, 0.55, 0.8] });
    slides.forEach((s) => state.shortsObserver.observe(s));
  }
  let wheelLock = 0;
  feed.addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) < 3) return;
    e.preventDefault();
    const now = performance.now();
    if (now < wheelLock) return;
    wheelLock = now + 480;
    shortStep(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });
  feed.focus({ preventScroll: true });
}

