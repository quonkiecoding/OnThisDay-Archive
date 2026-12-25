import { clock, el, readLS, writeLS } from "./dom.js";
import { OPEN_PATH, PLAY_PATH, SAVED_PATH, SAVE_PATH, SHARE_PATH, THUMB_DOWN, THUMB_UP, svgIcon } from "./icons.js";
import { addHistory, disliked, laterIds, liked, toggleLater, toggleReaction, watchHistory } from "./activity.js";
import { atAvatar, atEmpty, openWatchHandler, thumbImg, withMenu } from "./cards.js";
import { api } from "./api.js";
import { mount, queueCards } from "./batch.js";
import { AUTO_KEY, channel, copyLink, details, dockList, findVideo, fmtDate, neighbour, playStep, queue, random, regularFeed, related, startVideo, state, thumbOf, videos, youtubeHref } from "./app.js";
import { playlistOf } from "./playlists.js";
import { tubeRoute } from "./routes.js";
export function relate(x, v) {
  if (!v.date || !x.date) return 0;
  if (x.date.slice(5) === v.date.slice(5)) return 2;
  if (x.date.slice(5, 7) === v.date.slice(5, 7)) return 1;
  return 0;
}
// YouTube's description and counts, plus the date this app read from the title.
function descriptionBox(v, onLikes) {
  const head = el("b", { textContent: clock(v.length) });
  const read = el("span", { className: "yt-date-read", textContent: v.date ? `Date read from title: ${fmtDate(v.date)}` : "No date read from title" });
  const text = el("p", { className: "yt-desc-text clamped", textContent: "Loading description…" });
  const more = el("button", { className: "yt-desc-more", type: "button", hidden: true, textContent: "...more" });
  more.onclick = () => { more.textContent = text.classList.toggle("clamped") ? "...more" : "Show less"; };
  const fill = (d) => {
    head.textContent = [d.views !== "" && `${Number(d.views).toLocaleString()} views`,
      d.published && `Uploaded ${new Date(d.published).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`]
      .filter(Boolean).join("  ");
    if (d.likes !== "") onLikes(Number(d.likes).toLocaleString("en", { notation: "compact" }));
    // Links become clickable; everything else stays plain text.
    text.replaceChildren(...(d.description || "No description.").split(/(https?:\/\/[^\s<>"]+)/).map((part, i) =>
      i % 2 ? el("a", { href: part, target: "_blank", rel: "noopener noreferrer", textContent: part }) : part));
    requestAnimationFrame(() => { more.hidden = text.scrollHeight <= text.clientHeight + 1; });
  };
  if (details.has(v.id)) fill(details.get(v.id));
  else api("/api/video", { id: v.id }).then((d) => { details.set(v.id, d); fill(d); }).catch((e) => {
    if (e.message === "signin") { text.textContent = "Sign in with Google to see the description."; return; }
    text.textContent = `The description could not be loaded. ${e.message} `;
    text.append(el("button", { type: "button", textContent: "Retry", onclick: () => box.replaceWith(descriptionBox(v, onLikes)) }));
  });
  const box = el("div", { className: "yt-desc" }, head, read, text, more);
  return box;
}

export function renderWatch(body) {
  let v = findVideo(state.atId);
  if (!v && videos.length) { v = regularFeed()[0] || videos[0]; state.atId = v.id; }
  if (!v) { body.replaceChildren(); body.append(atEmpty("Video not found", "Sign in and sync your archive to watch it here.", PLAY_PATH)); return; }
  if (!watchHistory.some((h) => h.id === v.id)) addHistory(v.id); // page opened straight from a link
  body.replaceChildren();
  const shell = el("div", { className: "yt-player" });
  startVideo(v, queue(state.list).some((x) => x.id === v.id) ? state.list : "");
  const likeBtn = el("button", { className: "yt-act", type: "button", "aria-pressed": String(liked.has(v.id)) }, svgIcon(THUMB_UP, 22), el("span", { textContent: "Like" }));
  const dislikeBtn = el("button", { className: "yt-act", type: "button", "aria-pressed": String(disliked.has(v.id)) }, svgIcon(THUMB_DOWN, 22));
  dislikeBtn.setAttribute("aria-label", "Dislike");
  const syncReactions = () => { likeBtn.setAttribute("aria-pressed", String(liked.has(v.id))); dislikeBtn.setAttribute("aria-pressed", String(disliked.has(v.id))); };
  likeBtn.onclick = () => { toggleReaction(v.id, "like"); syncReactions(); };
  dislikeBtn.onclick = () => { toggleReaction(v.id, "dislike"); syncReactions(); };
  const saveBtn = el("button", { className: "yt-act yt-round", type: "button", title: "Watch later", "aria-label": "Watch later" });
  const paintSave = (on) => { saveBtn.setAttribute("aria-pressed", String(on)); saveBtn.replaceChildren(svgIcon(on ? SAVED_PATH : SAVE_PATH, 22), el("span", { className: "lbl", textContent: on ? "Saved" : "Save" })); };
  paintSave(laterIds().includes(v.id));
  saveBtn.onclick = () => paintSave(toggleLater(v.id));
  const chanRow = el("div", { className: "yt-chan" },
    el("div", { className: "yt-chan-id" }, atAvatar(), el("div", { className: "yt-chan-name" }, el("b", { textContent: channel.title }), el("span", { textContent: "From your archive" }))),
    el("div", { className: "yt-actions" },
      el("div", { className: "yt-likegroup" }, likeBtn, el("span", { className: "yt-vr" }), dislikeBtn),
      el("button", { className: "yt-act yt-round", type: "button", title: "Share", "aria-label": "Share", onclick: () => copyLink(youtubeHref(v)) }, svgIcon(SHARE_PATH, 22), el("span", { className: "lbl", textContent: "Share" })),
      saveBtn,
      el("a", { className: "yt-act yt-round", href: youtubeHref(v), target: "_blank", rel: "noopener", title: "Open on YouTube", "aria-label": "Open on YouTube" }, svgIcon(OPEN_PATH, 22), el("span", { className: "lbl", textContent: "YouTube" }))));
  const auto = el("input", { type: "checkbox", checked: readLS(AUTO_KEY, true), onchange: (e) => writeLS(AUTO_KEY, e.target.checked) });
  const skip = (by, label) => el("button", { className: "yt-act", type: "button", textContent: label, disabled: !neighbour(by), onclick: () => playStep(by) });
  const controls = el("div", { className: "yt-controls" }, skip(-1, "Previous"), skip(1, "Next"), el("label", {}, auto, "Autoplay"));
  const desc = descriptionBox(v, (n) => { likeBtn.querySelector("span").textContent = n; });
  const main = el("div", { className: "watch-main" }, shell, controls, el("h1", { className: "yt-title", textContent: v.title }), chanRow, desc);
  const suggestions = el("div", { className: "yt-list" });
  const chips = el("div", { className: "at-chips side-chips", role: "group", "aria-label": "Suggestions" });
  const fillSuggestions = () => {
    const others = related(v);
    const list = state.upChip === "related" ? others.filter((x) => relate(x, v))
      : state.upChip === "you" ? others.sort((a, b) => random("you" + a.id) - random("you" + b.id))
      : others;
    chips.replaceChildren(...[["all", "All"], ["related", "Related"], ["you", "For you"]].map(([key, label]) =>
      el("button", { type: "button", textContent: label, "aria-pressed": String(state.upChip === key),
        onclick: () => { state.upChip = key; fillSuggestions(); } })));
    suggestions.replaceChildren();
    queueCards(suggestions, list, (x) => withMenu(el("a", { className: "yt-suggest", href: youtubeHref(x), onclick: openWatchHandler(x) },
      el("span", { className: "yt-s-thumb", "data-vid": x.id }, thumbImg(thumbOf(x), "180px"),
        clock(x.length) && el("b", { textContent: clock(x.length) }),
        watchHistory.some((h) => h.id === x.id) && el("i", { className: "at-watched", title: "Watched" })),
      el("span", { className: "yt-s-info" },
        el("span", { className: "yt-s-title", textContent: x.title }),
        el("span", { className: "yt-s-meta", textContent: channel.title }),
        el("span", { className: "yt-s-meta", textContent: x.date ? fmtDate(x.date) : "No date" }))), x, "suggest-wrap"));
    mount(suggestions, history.state?.rows);
    if (!list.length) suggestions.append(el("p", { className: "side-empty", textContent: "No other videos here yet." }));
  };
  fillSuggestions();
  const side = el("aside", { className: "watch-side", "aria-label": "Up next" }, chips, suggestions);
  if (dockList) {
    const items = queue(), at = items.findIndex((x) => x.id === v.id);
    const row = (x) => { const i = items.indexOf(x); return el("a", { href: `#tube/watch/${encodeURIComponent(x.id)}/list/${encodeURIComponent(dockList)}`, "aria-current": String(i === at),
      onclick: (e) => { e.preventDefault(); tubeRoute("at-watch", { id: x.id, list: dockList }); } },
      el("small", { textContent: i === at ? "▶" : String(i + 1) }),
      el("span", { className: "q-thumb", "data-vid": x.id }, thumbImg(thumbOf(x), "100px")),
      el("span", { textContent: x.title })); };
    const panel = queueCards(el("div", { className: "queue-list" }), items, row);
    mount(panel, at + 30);
    side.prepend(el("div", { className: "queue" }, el("b", { textContent: `${playlistOf(dockList)?.title || "Playlist"} · ${at + 1} of ${items.length}` }), panel));
    requestAnimationFrame(() => { panel.scrollTop = panel.children[at].offsetTop - panel.offsetTop; });
  }
  body.append(el("div", { className: "watch-grid" }, main, side));
  state.playingId = v.id;
}

