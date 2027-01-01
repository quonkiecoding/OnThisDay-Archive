// Watch history, likes and Watch later. Saved in this browser and synced between devices (store.js).
import { entries, mark, valueOf } from "./store.js";
import { toast } from "./dom.js";
import { findVideo } from "./app.js";
const gone = new Map(); // history being cleared: id -> watched time
export let watchHistory = [], liked = new Set(), disliked = new Set();
export function refreshActivity() {
  watchHistory = entries("h").filter((e) => gone.get(e.id) !== e.at).slice(0, 200).map(({ id, at }) => ({ id, at }));
  liked = new Set(entries("r").filter((e) => e.value === 1).map((e) => e.id));
  disliked = new Set(entries("r").filter((e) => e.value === -1).map((e) => e.id));
}
refreshActivity();
export function addHistory(id) {
  if (!findVideo(id)) return;
  mark("h", id, 1); refreshActivity();
}
export function historyItems() {
  return watchHistory.map((h) => ({ at: h.at, v: findVideo(h.id) })).filter((x) => x.v);
}
export function toggleReaction(id, kind) {
  const value = kind === "like" ? 1 : -1;
  mark("r", id, valueOf("r", id) === value ? 0 : value); refreshActivity();
}
export const laterIds = () => entries("w").map((e) => e.id);
export function toggleLater(id) {
  const had = !!valueOf("w", id);
  mark("w", id, had ? 0 : 1);
  toast(had ? "Removed from Watch later" : "Saved to Watch later");
  return !had;
}
export function removeHistory(id) { mark("h", id, 0); mark("p", id, 0); refreshActivity(); }
// Clearing only hides at first, so Undo keeps the watched times. It is saved after a few seconds, or on leaving.
let timer = 0;
function commit() {
  clearTimeout(timer);
  for (const { id, at } of entries("h")) if (gone.get(id) === at) { mark("h", id, 0); mark("p", id, 0); }
  gone.clear(); refreshActivity();
}
export function clearHistory() {
  commit();
  for (const { id, at } of entries("h")) gone.set(id, at);
  refreshActivity();
  timer = setTimeout(commit, 7000);
  return () => { clearTimeout(timer); gone.clear(); refreshActivity(); };
}
globalThis.addEventListener?.("pagehide", commit);
globalThis.document?.addEventListener("visibilitychange", () => { if (document.hidden && gone.size) commit(); });
