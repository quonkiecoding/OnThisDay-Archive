import { $, el } from "./dom.js";
import { details, saved, videos } from "./app.js";
// Messages above the page: sync errors with Retry, and what the 10,000 limit left out.
// Each id has one box, and it is only rebuilt when its words change, so an opened list stays open.
export function notice(id, text, { retry, items = [] } = {}) {
  let box = document.getElementById(`notice-${id}`);
  if (!text) return box?.remove();
  const key = JSON.stringify([text, items]);
  if (!box) { box = el("div", { id: `notice-${id}`, className: "notice", role: "alert" }); $("#notices").append(box); }
  else if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.replaceChildren(el("span", { textContent: text }));
  if (items.length) box.append(el("details", {}, el("summary", { textContent: "Show some of them" }),
    el("ul", {}, ...items.map((t) => el("li", { textContent: t })))));
  if (retry) box.append(el("button", { type: "button", textContent: "Retry", onclick: () => { box.remove(); retry(); } }));
}
export function paintLimit(cut) {
  const parts = [cut?.videos && `${cut.videos.toLocaleString()} videos`, cut?.playlist && `${cut.playlist.toLocaleString()} playlist videos`].filter(Boolean);
  notice("limit", parts.length ? `The saved copy holds up to 10,000 videos from your channel, and 10,000 shared by all playlists, so ${parts.join(" and ")} were left out. Other devices will not see them.` : "",
    { items: cut?.examples || [] });
}
