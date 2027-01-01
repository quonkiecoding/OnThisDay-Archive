// Keeps the saved copy of the library up to date. No DOM here, so `npm test` covers it.
import { titleDate, seconds } from "./dates.js";
import { needsShortCheck } from "./videos.js";

const HOUR = 3600e3;

// Libraries saved before several playlists held one `selectedPlaylist`.
export const upgrade = (library) => {
  if (!library || library.playlists) return library;
  const { selectedPlaylist: one, ...rest } = library;
  return { ...rest, playlists: one?.id ? [one] : [] };
};

// Oldest title date first, then title (Part 2 before Part 10). Titles without a date go last.
export const sortVideos = (videos) => [...videos].sort((a, b) => {
  const x = titleDate(a.title), y = titleDate(b.title);
  return (!x - !y) || x.localeCompare(y) || a.title.localeCompare(b.title, "en", { numeric: true }) || a.id.localeCompare(b.id);
});

// "full" checks every upload (renames, deletions). "quick" only looks for new ones. "" = still fresh.
export function syncDue(library, now = Date.now()) {
  if (!library?.fullAt || now - library.fullAt > 24 * HOUR) return "full";
  return now - library.syncedAt > HOUR / 6 ? "quick" : "";
}

// `get(path, params)` calls the Worker. Returns { library, error }; on error, what was fetched is kept.
export async function sync(saved, mode, get, progress = () => {}) {
  const old = new Map((saved?.videos || []).map((v) => [v.id, v]));
  const seen = new Map();
  let playlist = "", pageToken = "", full = mode === "full", complete = false;
  const merged = (keepOld) => sortVideos([...(keepOld ? new Map([...old, ...seen]) : seen).values()]);
  try {
    do {
      const page = await get("/api/videos", { playlist, pageToken });
      if (!playlist && saved && page.playlist !== saved.playlist) { old.clear(); full = true; } // another channel
      ({ playlist, next: pageToken } = page);

      // Lengths are asked for only when we don't have them yet (new, or still processing last time).
      const unknown = page.videos.filter((v) => !old.get(v.id)?.length).map((v) => v.id);
      const lengths = unknown.length ? (await get("/api/lengths", { ids: unknown.join(",") })).lengths : {};
      const allKnown = page.videos.every((v) => old.has(v.id));
      for (const v of page.videos) {
        const prev = old.get(v.id);
        const item = { ...v, length: prev?.length || seconds(lengths[v.id]) };
        if (typeof prev?.short === "boolean") item.short = prev.short; // keep the YouTube Shorts check
        seen.set(v.id, item);
      }

      progress(merged(!full), page.total);
      if (!full && allKnown) break;
    } while (pageToken);
    complete = true;
  } catch (error) {
    if (!seen.size) return { library: null, error };
    // Stopped half way: save what we have. fullAt 0 makes the next visit finish the job.
    return { library: { playlist, syncedAt: 0, fullAt: 0, videos: merged(true), ...(saved?.cut && { cut: saved.cut }),
      playlists: upgrade(saved)?.playlists || [] }, error };
  }
  // Only a walk that reached the last page may drop videos that are no longer on the channel.
  const walkedAll = complete && !pageToken;
  const now = Date.now();
  return { library: { playlist, syncedAt: now, fullAt: walkedAll ? now : saved?.fullAt || 0,
    videos: merged(!walkedAll), ...(!walkedAll && saved?.cut && { cut: saved.cut }), playlists: upgrade(saved)?.playlists || [] }, error: null };
}

// Marks uploads that YouTube actually serves at /shorts/<id>. Only short-enough, not-yet-checked
// videos are asked for (batches of 20), and each answer is kept as `short: true/false` in the library.
export const SHORTS_BATCH = 20;
export async function classifyShorts(library, get, progress = () => {}) {
  if (!library?.videos?.length) return { library, changed: false };
  const ids = library.videos.filter(needsShortCheck).map((v) => v.id);
  if (!ids.length) return { library, changed: false };
  const kinds = new Map();
  for (let i = 0; i < ids.length; i += SHORTS_BATCH) {
    const batch = ids.slice(i, i + SHORTS_BATCH);
    try {
      const data = await get("/api/shorts", { ids: batch.join(",") });
      for (const [id, isShort] of Object.entries(data?.shorts || {}))
        if (typeof isShort === "boolean") kinds.set(id, isShort);
    } catch (e) {
      if (e.message === "locked" || e.message === "signin") throw e;
    }
    progress(Math.min(ids.length, i + batch.length), ids.length);
  }
  if (!kinds.size) return { library, changed: false };
  const videos = library.videos.map((v) => kinds.has(v.id) ? { ...v, short: kinds.get(v.id) } : v);
  return { library: { ...library, videos }, changed: true };
}
