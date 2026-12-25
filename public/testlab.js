// Device tests: checks this browser, records what a person saw, and writes a report file.
import { api } from "./api.js";
import { itemsFor } from "./testlab-items.js";

const KEY = "onthisday.testlab.v1";
// Not from dom.js: that would start the whole app on this page.
const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in node ? (node[k] = v) : node.setAttribute(k, v);
  node.append(...children);
  return node;
};
const fresh = () => ({ device: matchMedia("(pointer: coarse)").matches ? "phone" : "pc", name: "", auto: [], played: [], marks: {} });
let state = fresh();
try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
const say = (text) => { $("#said").textContent = text; };
const line = ({ status, title, detail }) => el("li", { className: `lab-${status}` }, el("b", { textContent: `${status.toUpperCase()} ${title}` }), el("span", { textContent: detail }));

function paint() {
  for (const b of document.querySelectorAll("[data-device]")) b.setAttribute("aria-pressed", String(b.dataset.device === state.device));
  $("#name").value = state.name;
  $("#auto").replaceChildren(...state.auto.map(line));
  $("#played").replaceChildren(...state.played.map(line));
  $("#manual").replaceChildren(...itemsFor(state.device).map(([id, , title, steps]) => {
    const mark = state.marks[`${state.device}:${id}`] ||= { status: "", note: "" };
    const choice = (value, label) => el("label", {}, el("input", { type: "radio", name: id, value, checked: mark.status === value,
      onchange: () => { mark.status = value; save(); count(); } }), label);
    return el("fieldset", { "data-item": id }, el("legend", { textContent: title }), el("p", { textContent: steps }),
      el("div", { className: "lab-row" }, choice("pass", "Pass"), choice("fail", "Fail"), choice("skip", "Skip")),
      el("input", { className: "lab-note", placeholder: "What you saw", "aria-label": `Note for ${title}`, value: mark.note,
        oninput: (e) => { mark.note = e.target.value; save(); } }));
  }));
  count();
}
function count() {
  const items = itemsFor(state.device), done = items.filter(([id]) => state.marks[`${state.device}:${id}`]?.status).length;
  $("#count").textContent = `${done} of ${items.length} answered`;
}

const thumbOf = (v) => v.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(v.id)}/mqdefault.jpg`;
let library = null;
const readLibrary = async () => (library ||= await api("/api/library"));
const allVideos = (lib) => [...(lib?.videos || []), ...(lib?.playlists || []).flatMap((p) => p.videos)];
// Counts and a fingerprint, so two devices' reports can be compared without listing any video.
function fingerprint(doc) {
  const marks = ["h", "r", "w", "p"].map((kind) => Object.entries(doc?.[kind] || {}).filter(([, e]) => e[1])
    .map(([id, e]) => `${id}=${JSON.stringify(e[1])}`).sort());
  let hash = 2166136261; // FNV-1a: enough to tell copies apart, and it needs no secure context
  for (const c of JSON.stringify(marks)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  return { history: marks[0].length, likes: marks[1].length, later: marks[2].length, positions: marks[3].length,
    hash: (hash >>> 0).toString(16).padStart(8, "0") };
}
const loads = (src) => new Promise((done) => {
  const img = new Image();
  const timer = setTimeout(() => done(false), 8000);
  // A missing thumbnail comes back as a 120px grey picture.
  img.onload = () => { clearTimeout(timer); done(img.naturalWidth > 120); };
  img.onerror = () => { clearTimeout(timer); done(false); };
  img.src = src;
});
const insets = () => { const s = getComputedStyle($("#probe")); return [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(parseFloat); };

const CHECKS = [
  ["secure", "Secure connection", async () => [isSecureContext, location.protocol]],
  ["storage", "Browser storage", async () => { localStorage.setItem(`${KEY}.probe`, "1"); localStorage.removeItem(`${KEY}.probe`); return [true, "Works"]; }],
  ["offline-worker", "Offline support", async () => { const r = await navigator.serviceWorker?.getRegistration(); return [!!r, r ? "Installed" : "Not installed: open the app once, then rerun"]; }],
  ["layout", "No sideways scrolling here", async () => { const w = document.documentElement.scrollWidth; return [w <= innerWidth, `${w}px page in ${innerWidth}px window`]; }],
  ["library", "Saved video list", async () => { const n = allVideos(await readLibrary()).length; return [n > 0, `${n} videos`]; }],
  ["thumbnails", "Thumbnails (first 30)", async () => {
    const some = allVideos(await readLibrary()).filter((v) => !v.private).slice(0, 30);
    if (!some.length) return [false, "No public videos to check"];
    const bad = (await Promise.all(some.map((v) => loads(thumbOf(v))))).filter((ok) => !ok).length;
    return [!bad, `${bad} of ${some.length} blank`];
  }],
  ["activity", "Sync with the server", async () => {
    let here = null;
    try { here = JSON.parse(localStorage.getItem("onthisday.activity.v1")); } catch {}
    const server = fingerprint(await api("/api/activity")), local = fingerprint(here);
    state.sync = { server, local };
    return [server.hash === local.hash, server.hash === local.hash ? "This device matches the server" : "This device differs from the server: open the app, wait 10 seconds, rerun"];
  }],
];
$("#runAuto").onclick = async () => {
  $("#runAuto").disabled = true; library = null; state.auto = [];
  for (const [id, title, run] of CHECKS) {
    let ok, detail;
    try { [ok, detail] = await run(); } catch (e) { ok = false; detail = e.message; }
    state.auto.push({ id, title, status: ok ? "pass" : "fail", detail });
    $("#auto").replaceChildren(...state.auto.map(line));
  }
  save(); $("#runAuto").disabled = false;
};

let apiReady = null;
const youtube = () => apiReady ||= new Promise((done) => {
  if (window.YT?.Player) return done(window.YT);
  window.onYouTubeIframeAPIReady = () => done(window.YT);
  const script = el("script", { src: "https://www.youtube.com/iframe_api" });
  script.onerror = () => { apiReady = null; done(null); };
  document.head.append(script);
  setTimeout(() => done(window.YT?.Player ? window.YT : null), 10000);
});
function record(kind, status, detail) {
  const title = { public: "Public video", private: "Private video", link: "Your link" }[kind];
  state.played = [...state.played.filter((p) => p.id !== kind), { id: kind, title, status, detail }];
  save(); $("#played").replaceChildren(...state.played.map(line));
}
let run = 0;
async function play(kind) {
  const mine = ++run;
  let id = "";
  try {
    id = kind === "link" ? ($("#link").value.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{6,64})/)?.[1] || "")
      : allVideos(await readLibrary()).find((v) => !!v.private === (kind === "private"))?.id || "";
  } catch (e) { return record(kind, "fail", e.message); }
  if (!id) return record(kind, "skip", kind === "link" ? "Paste a YouTube video link first" : `No ${kind} video in the library`);
  const frame = el("iframe", { allow: "autoplay; encrypted-media; picture-in-picture", allowFullscreen: true, referrerPolicy: "strict-origin-when-cross-origin",
    title: "Test player", src: `https://www.youtube.com/embed/${encodeURIComponent(id)}?autoplay=1&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}` });
  $("#player").replaceChildren(frame);
  record(kind, "wait", "Watching for 12 seconds. Tap the video if it does not start.");
  const YT = await youtube();
  if (mine !== run) return;
  if (!YT) return record(kind, "fail", "YouTube’s player script did not load");
  let played = false, error = 0, muted = false;
  new YT.Player(frame, { events: { onError: (e) => { error = e.data; }, onStateChange: (e) => { if (e.data === 1) { played = true; muted = !!e.target.isMuted?.(); } } } });
  setTimeout(() => {
    if (mine !== run) return;
    // For the link, an error is the expected result.
    const ok = kind === "link" ? !!error : played && !error && !muted;
    record(kind, ok ? "pass" : "fail", error ? `Player error ${error}` : played ? (muted ? "Played, but muted" : "Played with sound on") : "Never started and reported no error");
  }, 12000);
}
for (const b of document.querySelectorAll("[data-play]")) b.onclick = () => play(b.dataset.play);

function report() {
  return {
    app: "onthisday-testlab", version: 1, createdAt: new Date().toISOString(), device: state.device, name: state.name,
    env: { userAgent: navigator.userAgent, width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio,
      touch: navigator.maxTouchPoints > 0, standalone: matchMedia("(display-mode: standalone)").matches,
      theme: document.documentElement.dataset.theme, safeArea: insets() },
    auto: state.auto, player: state.played, sync: state.sync || null,
    manual: itemsFor(state.device).map(([id, , title, expected]) => ({ id, title, expected,
      status: state.marks[`${state.device}:${id}`]?.status || "unanswered", note: state.marks[`${state.device}:${id}`]?.note || "" })),
  };
}
const file = () => new File([JSON.stringify(report(), null, 2)], `onthisday-test-${state.device}-${new Date().toISOString().slice(0, 10)}.json`, { type: "application/json" });
$("#download").onclick = () => {
  const made = file(), link = el("a", { href: URL.createObjectURL(made), download: made.name });
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  say(`Saved ${made.name}`);
};
$("#share").hidden = !navigator.canShare?.({ files: [file()] });
$("#share").onclick = () => navigator.share({ files: [file()] }).catch((e) => { if (e.name !== "AbortError") say("Sharing failed. Use Download report."); });
for (const b of document.querySelectorAll("[data-device]")) b.onclick = () => { state.device = b.dataset.device; save(); paint(); };
$("#name").oninput = (e) => { state.name = e.target.value; save(); };
// The first press asks, the second clears.
$("#reset").onclick = (e) => {
  const button = e.currentTarget;
  if (button.textContent === "Start over") { button.textContent = "Press again to erase answers"; return; }
  button.textContent = "Start over"; run++; state = fresh(); $("#player").replaceChildren(); save(); paint();
};
paint();
