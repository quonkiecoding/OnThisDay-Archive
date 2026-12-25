import { isYouTubeShort } from "./videos.js";
import { clock, el, toast } from "./dom.js";
import { CLOSE_PATH, HISTORY_PATH, SHORTS_PATH, svgIcon } from "./icons.js";
import { clearHistory, historyItems, laterIds, removeHistory } from "./activity.js";
import { atCard, atEmpty, openWatchHandler, shelfSection, shortCard, thumbImg, withMenu } from "./cards.js";
import { mount, queueCards } from "./batch.js";
import { channel, fmtDate, relTime, render, saved, show, thumbOf, videos, youtubeHref } from "./app.js";
export function renderLater(body) {
  body.replaceChildren(el("div", { className: "hist-head" }, el("h1", { textContent: "Watch later" })));
  const list = laterIds().map((id) => videos.find((v) => v.id === id)).filter(Boolean);
  if (!list.length) return body.append(atEmpty("Nothing saved yet", "Press Save on a video or Short. The list stays in this browser and changes nothing on YouTube.", HISTORY_PATH));
  const short = list.filter(isYouTubeShort), long = list.filter((v) => !isYouTubeShort(v));
  if (short.length) body.append(shelfSection({ title: "Shorts", icon: SHORTS_PATH, cards: short.map(shortCard) }));
  body.append(queueCards(el("div", { className: "at-grid" }), long, (v) => atCard(v)));
  mount(body.lastChild, history.state?.rows);
}

export function renderHistory(body) {
  body.replaceChildren();
  const items = historyItems();
  body.append(el("div", { className: "hist-head" }, el("h1", { textContent: "Watch history" }),
    items.length ? el("button", { className: "pill", type: "button", onclick: () => { clearHistory(); toast("Watch history cleared"); render(); } }, "Clear all watch history") : null));
  if (!items.length) {
    body.append(atEmpty("Your watch history is empty", "Videos you watch on ArchiveTube will show up here, newest first. Nothing is sent anywhere — it is saved only in this browser.", HISTORY_PATH));
    return;
  }
  const watchedShorts = items.filter((x) => isYouTubeShort(x.v)).map((x) => x.v);
  if (watchedShorts.length) body.append(shelfSection({ title: "Shorts", icon: SHORTS_PATH, cards: watchedShorts.map(shortCard) }));
  const list = el("div", { className: "hist-list" });
  queueCards(list, items.filter((x) => !isYouTubeShort(x.v)), ({ v, at }) =>
    el("div", { className: "hist-row" },
      el("a", { className: "hist-thumb", "data-vid": v.id, href: youtubeHref(v), onclick: openWatchHandler(v) },
        thumbImg(thumbOf(v), "260px"), clock(v.length) && el("b", { textContent: clock(v.length) })),
      el("div", { className: "hist-info" },
        el("a", { className: "hist-title", href: youtubeHref(v), onclick: openWatchHandler(v), textContent: v.title }),
        el("span", { className: "hist-meta", textContent: channel.title }),
        el("span", { className: "hist-meta", textContent: `Watched ${relTime(at)} · ${v.date ? fmtDate(v.date) : "No date"}` })),
      withMenu(null, v, "hist-menu"),
      el("button", { className: "icon-btn hist-remove", type: "button", title: "Remove from watch history", "aria-label": `Remove ${v.title} from watch history`,
        onclick: () => { removeHistory(v.id); render(); } }, svgIcon(CLOSE_PATH, 20))));
  body.append(list);
  mount(list, history.state?.rows);
}

