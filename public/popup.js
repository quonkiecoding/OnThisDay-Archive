// One open popup at a time: Tab stays inside it, Escape closes it and focus goes back to its button.
let current = null;
const inside = (box) => [...box.querySelectorAll("a[href],button,input,select,[tabindex]:not([tabindex='-1'])")]
  .filter((n) => !n.disabled && n.getClientRects().length && getComputedStyle(n).visibility !== "hidden");
export function openPopup(box, opener, hide) {
  closePopup(false);
  current = { box, opener, hide };
  inside(box)[0]?.focus();
}
export function closePopup(restore = true, box = null) {
  if (!current || (box && current.box !== box)) return false;
  const { opener, hide } = current;
  current = null;
  hide();
  if (restore && opener?.isConnected) opener.focus();
  return true;
}
export const popupIs = (box) => current?.box === box;
document.addEventListener("keydown", (e) => {
  if (!current) return;
  if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closePopup(); return; }
  if (e.key !== "Tab") return;
  const all = inside(current.box), at = all.indexOf(document.activeElement);
  if (!all.length) return;
  e.preventDefault();
  all[(at < 0 ? 0 : at + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
}, true);
document.addEventListener("click", (e) => {
  if (current && !current.box.contains(e.target) && !current.opener?.contains(e.target)) closePopup(false);
}, true);
