// The export file: playlists and activity only, never tokens or keys. Everything imported is checked.
import { empty, merge } from "./merge.js";

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const text = (s) => String(s ?? "").slice(0, 200);
const video = (v) => ({ id: v.id, title: text(v.title), length: Number(v.length) || 0,
  thumb: /^https:\/\/[a-z0-9.]+\.ytimg\.com\//.test(v.thumb) ? String(v.thumb) : "", ...(v.private === true && { private: true }) });
const playlist = (p) => ({ id: p.id, title: text(p.title), syncedAt: Number(p.syncedAt) || 0,
  videos: (Array.isArray(p.videos) ? p.videos : []).filter((v) => ID.test(v?.id)).slice(0, 10000).map(video) });
const clean = (list) => (Array.isArray(list) ? list : []).filter((p) => ID.test(p?.id)).slice(0, 50).map(playlist);

export const makeBackup = (library, activity) =>
  ({ app: "onthisday", version: 1, playlists: clean(library?.playlists), activity: merge(activity, empty()) });

export function readBackup(source) {
  let data;
  try { data = JSON.parse(source); } catch { throw new Error("That file is not valid JSON."); }
  if (data?.app !== "onthisday" || data.version !== 1 || !Array.isArray(data.playlists) || typeof data.activity !== "object")
    throw new Error("That is not an OnThisDay export.");
  return makeBackup(data, data.activity);
}
