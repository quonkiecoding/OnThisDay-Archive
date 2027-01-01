import { show } from "./app.js";
export const $ = (s) => document.querySelector(s);
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    // Object.assign only sets real JS properties, so aria-*/data-* keys and role need setAttribute.
    if (key.includes("-") || key === "role") node.setAttribute(key, value === true ? "" : String(value));
    else node[key] = value;
  }
  node.append(...children.filter(Boolean));
  return node;
}
export const clock = (s) => s ? [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
  .filter((n, i) => i || n).map((n, i) => (i ? String(n).padStart(2, "0") : n)).join(":") : "";
export function readLS(key, fallback) { try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v ?? fallback; } catch { return fallback; } }
export function writeLS(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
export function toast(msg, undo) {
  const t = $("#ytToast"); t.textContent = msg; t.classList.add("show");
  if (undo) t.append(el("button", { type: "button", textContent: "Undo", onclick: () => { t.classList.remove("show"); undo(); } }));
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.classList.remove("show"); t.querySelector("button")?.remove(); }, undo ? 7000 : 2600);
}
let toastTimer = 0;
