import { makeBackup, readBackup } from "./backup.js";
import { libraryStore } from "./library.js";
import { api } from "./api.js";
import { TOTAL_ON_KEY, SIZE_ON_KEY } from "./total.js";
import { ORDER_KEY, dateOrder, formatUserDate } from "./dates.js";
const $ = (s) => document.querySelector(s);
let toastTimer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text; t.className = "show";
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ""), 4000);
}
async function status() {
  const res = await fetch("/api/settings");
  if (res.status === 401) return location.reload();
  const s = await res.json();
  $("#redirect").textContent = s.redirect;
  $("#id").value = s.id;
  $("#progress").value = s.saved + s.connected;
  $("#state").textContent = s.connected ? "All set. Your videos are ready." : s.saved ? "Keys saved. Now connect YouTube (step 5)." : "Follow the five steps to get started.";
  // Sections start open and stay as you leave them. Finished steps get a tick.
  for (const [ids, done] of [[["project", "consent", "client", "keys"], s.saved], [["connect"], s.connected]])
    for (const id of ids) $(`#${id}`).classList.toggle("done", !!done);
}
async function save(body, done) {
  const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return toast(data.error || "Could not save. Try again.");
  $("#secret").value = "";
  toast(done);
  status();
}
async function read(file) {
  try {
    const { web } = JSON.parse(await file.text());
    if (!web) return toast("That is not a Web application client. See step 3.");
    $("#id").value = web.client_id; $("#secret").value = web.client_secret;
    toast("File read. Press Save keys.");
  } catch { toast("Could not read that file."); }
}
async function call(path, body) {
  const res = await fetch(path, body && { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error === "signin" ? "Connect YouTube first (step 5)." : data?.error || "The request failed.");
  return data;
}
$("#export").onclick = async () => {
  try {
    const file = makeBackup(await call("/api/library"), await call("/api/activity"));
    const link = Object.assign(document.createElement("a"), { download: "onthisday-export.json",
      href: URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" })) });
    link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  } catch (e) { toast(e.message); }
};
$("#import").onchange = async (e) => {
  const chosen = e.target.files[0]; e.target.value = "";
  if (!chosen) return;
  try {
    if (chosen.size > 20e6) throw new Error("That file is too large.");
    const backup = readBackup(await chosen.text());
    const store = libraryStore(api);
    const library = (await store.read(null)).library || { playlist: "", syncedAt: 0, fullAt: 0, videos: [] };
    const have = library.playlists || [];
    const added = backup.playlists.filter((p) => !have.some((q) => q.id === p.id));
    const fit = added.slice(0, Math.max(0, 50 - have.length));
    if (fit.length) await store.write({ ...library, playlists: [...have, ...fit] });
    await call("/api/activity?restore", backup.activity);
    toast(fit.length < added.length ? `Imported, but ${added.length - fit.length} playlists did not fit (50 at most).` : "Imported.");
  } catch (error) { toast(error.message === "signin" ? "Connect YouTube first (step 5)." : error.message); }
};
$("#file").onchange = (e) => e.target.files[0] && read(e.target.files[0]);
$("#drop").ondragover = (e) => e.preventDefault();
$("#drop").ondrop = (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) read(e.dataTransfer.files[0]); };
$("#form").onsubmit = (e) => { e.preventDefault(); save({ id: $("#id").value, secret: $("#secret").value }, "Keys saved."); };
$("#remove").onclick = (e) => {
  if (e.target.dataset.sure) return save({ remove: true }, "Keys removed.");
  e.target.dataset.sure = 1; e.target.textContent = "Tap again to remove";
};
$("#copy").onclick = () => navigator.clipboard.writeText($("#redirect").textContent).then(() => toast("Copied."));
$("#reveal").onclick = (e) => {
  const input = $("#secret"), show = input.type === "password";
  input.type = show ? "text" : "password";
  e.target.textContent = show ? "Hide" : "Show";
  e.target.setAttribute("aria-label", show ? "Hide secret" : "Show secret");
};
status();

function paintOrder(order = dateOrder()) {
  for (const b of document.querySelectorAll("[data-order]")) b.setAttribute("aria-pressed", String(b.dataset.order === order));
  $("#order-example").textContent = `24 December 2024 is written ${formatUserDate("2024-12-24", order)}. Saved on this device.`;
}
for (const b of document.querySelectorAll("[data-order]")) b.onclick = () => {
  try { localStorage.setItem(ORDER_KEY, b.dataset.order); } catch { return toast("This browser could not save the choice."); }
  paintOrder();
};
paintOrder();

function paintTotalChoice() {
  for (const [name, key] of [["total", TOTAL_ON_KEY], ["size", SIZE_ON_KEY]]) {
    let on = false;
    try { on = localStorage.getItem(key) === "true"; } catch {}
    for (const b of document.querySelectorAll(`[data-${name}]`)) b.setAttribute("aria-pressed", String((b.dataset[name] === "on") === on));
  }
}
for (const b of document.querySelectorAll("[data-total], [data-size]")) b.onclick = () => {
  const size = b.dataset.size, on = (size || b.dataset.total) === "on";
  try {
    localStorage.setItem(size ? SIZE_ON_KEY : TOTAL_ON_KEY, String(on));
    if (size && on) localStorage.setItem(TOTAL_ON_KEY, "true"); // the size sits under the total
  } catch { return toast("This browser could not save the choice."); }
  paintTotalChoice();
};
paintTotalChoice();
