// This browser's copy of the synced activity, plus the changes not yet sent. No DOM, so `npm test` can load it.
import { empty, isEmpty, merge } from "./merge.js";
const DOC = "onthisday.activity.v1", PENDING = "onthisday.activity.pending.v1";
const get = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const set = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} };

// What was saved before syncing existed. Only history had times, so the rest keeps its order with tiny ones.
function migrate() {
  const old = empty();
  for (const h of get("archivetube.history.v1") || []) if (h?.id) old.h[h.id] = [Number(h.at) || 1, 1];
  for (const id of get("archivetube.likes.v1") || []) old.r[id] = [1, 1];
  for (const id of get("archivetube.dislikes.v1") || []) old.r[id] = [1, -1];
  (get("archivetube.later.v1") || []).forEach((id, i, all) => { old.w[id] = [all.length - i, 1]; });
  Object.entries(get("onthisday.progress.v1") || {}).forEach(([id, at], i) => { old.p[id] = [i + 1, at]; });
  return merge(old, empty());
}
const stored = get(DOC);
let doc = stored ? merge(stored, empty()) : migrate();
let pending = stored ? merge(get(PENDING), empty()) : merge(doc, empty()), sending = empty();
if (!stored) { set(DOC, doc); set(PENDING, pending); }

let listener = () => {};
export const onMark = (run) => { listener = run; };
// Another tab may have written: its unsent changes are merged in, never replaced.
const keep = () => { doc = merge(doc, get(DOC)); set(DOC, doc); set(PENDING, merge(merge(pending, sending), get(PENDING))); };
// Drops what has been sent, unless it changed again since.
const unsent = (all, sent) => {
  for (const [kind, list] of Object.entries(sent)) for (const [id, [at]] of Object.entries(list))
    if (all[kind][id]?.[0] <= at) delete all[kind][id];
  return all;
};
export function mark(kind, id, value) {
  const entry = [Math.max(Date.now(), (doc[kind][id]?.[0] || 0) + 1), value];
  doc[kind][id] = entry; pending[kind][id] = entry;
  keep();
  listener(kind);
}
export const valueOf = (kind, id) => doc[kind][id]?.[1] || 0;
// Everything not removed, newest first.
export const entries = (kind) => Object.entries(doc[kind]).filter(([, e]) => e[1])
  .sort((a, b) => b[1][0] - a[1][0]).map(([id, [at, value]]) => ({ id, at, value }));

// The last successful sync and the latest error, for the You page.
const STATUS = "onthisday.activity.status.v1";
export const syncStatus = () => get(STATUS) || { at: 0, error: "" };
const report = (error) => {
  set(STATUS, { at: error ? syncStatus().at : Date.now(), error });
  globalThis.dispatchEvent?.(new Event("activity-sync"));
};

// Sends unsent changes (or just reads), then merges the server's copy in. Resolves true if anything here changed.
let busy = null;
export function syncActivity(api, leaving = false) {
  return busy ||= (async () => {
    sending = merge(pending, get(PENDING)); pending = empty();
    try {
      const body = JSON.stringify(sending);
      const reply = isEmpty(sending) ? await api("/api/activity") : await api("/api/activity", null,
        { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: leaving && body.length < 60000 });
      const before = JSON.stringify(merge(doc, empty()));
      doc = merge(doc, reply);
      pending = unsent(pending, sending); set(PENDING, unsent(merge(get(PENDING), pending), sending));
      sending = empty(); keep(); report("");
      return JSON.stringify(doc) !== before;
    } catch (e) {
      pending = merge(pending, sending); sending = empty(); keep();
      // Signed out of Google: changes wait, but the other devices' lists can still be read.
      report(e.message === "signin" ? "Sign in with Google to send your changes." : e.message);
      if (e.message !== "signin") throw e;
      doc = merge(doc, await api("/api/activity")); keep();
      return true;
    } finally { busy = null; }
  })();
}
