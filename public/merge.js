// Merging watch history, likes, Watch later and resume positions between devices. No DOM: the Worker uses it too.
// Each kind is { videoId: [changedAt, value] }. A removal is a value of 0, so it wins over older copies.
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const num = (n) => Number.isFinite(n) && n >= 0;
const KINDS = {
  h: { cap: 500, ok: (v) => v === 0 || v === 1 },                 // history
  r: { cap: 10000, ok: (v) => v === 0 || v === 1 || v === -1 },   // like (1) or dislike (-1)
  w: { cap: 10000, ok: (v) => v === 0 || v === 1 },               // Watch later
  p: { cap: 500, ok: (v) => v === 0 || (Array.isArray(v) && v.length === 2 && v.every(num)) }, // [seconds, length]
};
export const empty = () => ({ h: {}, r: {}, w: {}, p: {} });
export function merge(a, b) {
  const out = empty();
  for (const [kind, { cap, ok }] of Object.entries(KINDS)) {
    const found = new Map();
    for (const side of [a, b]) for (const [id, entry] of Object.entries(side?.[kind] || {})) {
      if (!ID.test(id) || !Array.isArray(entry) || !num(entry[0]) || !ok(entry[1])) continue;
      if (!found.has(id) || entry[0] > found.get(id)[0]) found.set(id, [entry[0], entry[1]]);
    }
    let all = [...found];
    if (all.length > cap) all = all.sort((x, y) => y[1][0] - x[1][0]).slice(0, cap);
    out[kind] = Object.fromEntries(all);
  }
  return out;
}
export const isEmpty = (doc) => Object.values(doc).every((kind) => !Object.keys(kind).length);
