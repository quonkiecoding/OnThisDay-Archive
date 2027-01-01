// A shuffled queue for this tab. It plays like a playlist, under an ID no real playlist can have.
export const SHUFFLE = "~shuffle";
const KEY = "onthisday.shuffle.v1";
export function mixed(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
let kept;
export function keepShuffle(title, ids) {
  kept = { title, ids };
  try { sessionStorage.setItem(KEY, JSON.stringify(kept)); } catch {}
}
export function savedShuffle() {
  if (kept === undefined) try { kept = JSON.parse(sessionStorage.getItem(KEY)); } catch { kept = null; }
  return kept;
}
