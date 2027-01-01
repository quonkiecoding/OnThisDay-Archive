// The saved video list, as this page reads and writes it. A save based on an older copy is refused by the
// Worker: the page then reads again, merges its own change on top and retries. No DOM, so `npm test` covers it.
import { upgrade } from "./sync.js";

const RELOAD = "Saved data was deleted by signing out. Reload this page.";
const videoStamp = (l) => JSON.stringify([l?.playlist, l?.syncedAt, l?.fullAt]);
const stamp = (l) => JSON.stringify([videoStamp(l), (l?.playlists || []).map((p) => [p.id, p.syncedAt])]);
const byId = (l) => new Map((l?.playlists || []).map((p) => [p.id, p]));

// `base` is the copy both sides started from: it tells an addition from a removal.
export function mergeLibrary(base, mine, theirs) {
  if (!theirs) return mine;
  if (!mine) return theirs;
  const was = byId(base), have = byId(mine), there = byId(theirs);
  // The video list is one piece: take the side that changed it, or the later sync if both did.
  const changed = (side) => videoStamp(side) !== videoStamp(base);
  const useMine = changed(mine) && (!changed(theirs) || mine.syncedAt > theirs.syncedAt);
  const playlists = [];
  for (const p of theirs.playlists || []) {
    const own = have.get(p.id);
    if (!own) { if (!was.has(p.id)) playlists.push(p); continue; } // else: removed here
    playlists.push(own.syncedAt !== was.get(p.id)?.syncedAt && own.syncedAt >= p.syncedAt ? own : p);
  }
  // Added here. One that is in `base` but gone from `theirs` was removed elsewhere.
  for (const p of mine.playlists || []) if (!there.has(p.id) && !was.has(p.id)) playlists.push(p);
  return { ...(useMine ? mine : theirs), playlists, rev: theirs.rev, since: theirs.since };
}

// `base` is the copy last read from or written to the server (or the one kept for this tab).
export function libraryStore(api) {
  let base = null;
  const get = async () => upgrade(await api("/api/library"));
  const deleted = (from, theirs) => from && (theirs?.since || 0) !== (from.since || 0);
  return {
    start(cached) { base = cached; },
    // `mine` is what the page shows now. `unsent` says it holds changes the server does not have.
    async read(mine) {
      const from = base, theirs = await get();
      // A save that finished while we were reading is newer than what we read.
      if (base !== from && (base?.rev || 0) > (theirs?.rev || 0)) return { library: mine, unsent: false };
      base = theirs;
      if (!from || !mine || deleted(from, theirs)) return { library: theirs, unsent: false };
      const library = mergeLibrary(from, mine, theirs);
      return { library, unsent: !!library && stamp(library) !== stamp(theirs) };
    },
    async write(mine) {
      let from = base, next = mine;
      for (let tries = 0; ; tries++) {
        try {
          const since = from?.since || 0;
          const reply = await api("/api/library", null, { method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...next, base: from?.rev || 0, since }) });
          return (base = { ...next, rev: reply.rev, since, cut: reply.cut });
        } catch (e) {
          if (e.message !== "stale") throw e;
          if (tries >= 3) throw new Error("Another device keeps changing the list. Try again.");
          const theirs = await get();
          if (deleted(from, theirs)) throw new Error(RELOAD);
          next = mergeLibrary(from, next, theirs);
          from = theirs;
        }
      }
    },
  };
}
