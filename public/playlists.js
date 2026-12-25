// The added playlists: reading, syncing, removing, and their buttons.
import { seconds } from "./dates.js";
import { SHUFFLE, keepShuffle, mixed, savedShuffle } from "./shuffle.js";
import { closePopup, openPopup } from "./popup.js";
import { $, el, toast } from "./dom.js";
import { api } from "./api.js";
import { notice } from "./notices.js";
import { connected, failed, findVideo, putLibrary, queue, render, saved, setAccount, setStatus, state, videos } from "./app.js";
import { go, openPlaylist, tubeRoute } from "./routes.js";
export const playlists = () => saved?.playlists || [];
function shuffledList() {
  const s = savedShuffle();
  return s ? { id: SHUFFLE, title: s.title, videos: s.ids.map(findVideo).filter(Boolean) } : undefined;
}
export function playShuffled(title, list) {
  if (!list.length) return;
  const ids = mixed(list.map((v) => v.id));
  keepShuffle(title, ids);
  tubeRoute("at-watch", { id: ids[0], list: SHUFFLE });
}
export const playlistOf = (id) => id === SHUFFLE ? shuffledList() : playlists().find((p) => p.id === id) || (id === "*" ? playlists()[0] : undefined); // "*": old links
export let playlistBusy = false;
const MAX_PLAYLISTS = 50; // the Worker enforces it too
// --- Playlist sync ---
function playlistId(input) {
  const s = (input || "").trim();
  if (/^[A-Za-z0-9_-]{10,}$/.test(s)) return s;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return "";
    return u.searchParams.get("list") || "";
  } catch { return ""; }
}
export function showPlaylistModal() {
  $("#playlistLink").value = "";
  $("#playlistError").textContent = "";
  $("#playlistChoices").replaceChildren();
  $("#playlistPick").hidden = !connected;
  $("#playlistPick").disabled = false;
  const opener = document.activeElement;
  $("#playlistModal").hidden = false;
  openPopup($("#playlistModal .modal-card"), opener, () => { $("#playlistModal").hidden = true; });
  $("#playlistLink").focus();
}
export const closePlaylistModal = () => { closePopup(true, $("#playlistModal .modal-card")); };

async function pickFromChannel() {
  const list = $("#playlistChoices"), button = $("#playlistPick");
  button.disabled = true;
  list.replaceChildren(el("li", { textContent: "Loading your playlists…" }));
  try {
    const found = [];
    let pageToken = "";
    do {
      const page = await api("/api/playlists", pageToken ? { pageToken } : undefined);
      found.push(...page.playlists);
      pageToken = page.next;
    } while (pageToken);
    list.replaceChildren(...found.map((p) => {
      const added = playlists().some((have) => have.id === p.id);
      return el("li", {}, el("span", { textContent: `${p.title} (${p.count})` }), el("button", { type: "button", disabled: added,
        textContent: added ? "Added" : "Add", "aria-label": `${added ? "Added" : "Add"} ${p.title}`, onclick: () => syncPlaylist(p.id, true) }));
    }));
    if (!found.length) list.replaceChildren(el("li", { textContent: "Your channel has no playlists. Paste a link above." }));
  } catch (e) {
    if (e.message === "locked") return location.reload();
    list.replaceChildren();
    button.disabled = false;
    $("#playlistError").textContent = e.message === "signin" ? "Sign in with Google to see your playlists." : `Could not load your playlists: ${e.message}`;
  }
}

async function fetchPlaylist(id) {
  const byId = new Map();
  let pageToken = "", title = "", total = 0;
  do {
    const params = { playlist: id };
    if (pageToken) params.pageToken = pageToken;
    else params.info = "1";
    const page = await api("/api/videos", params);
    if (!title && page.playlistTitle) title = page.playlistTitle;
    total = page.total || total;
    for (const v of page.videos) byId.set(v.id, v);
    pageToken = page.next || "";
    setStatus(`Syncing playlist… ${byId.size} of ${total || byId.size}`);
    render();
  } while (pageToken);
  const known = new Set([...(saved?.videos || []), ...playlists().flatMap((p) => p.videos)]
    .filter((v) => v.length).map((v) => v.id));
  const unknown = [...byId.keys()].filter((id) => !known.has(id));
  for (let i = 0; i < unknown.length; i += 50) {
    const { lengths } = await api("/api/lengths", { ids: unknown.slice(i, i + 50).join(",") });
    for (const [id, iso] of Object.entries(lengths)) {
      const v = byId.get(id);
      if (v) v.length = seconds(iso);
    }
  }
  return { id, title, syncedAt: Date.now(), videos: [...byId.values()] };
}
async function storePlaylists(next) {
  const library = { playlist: saved?.playlist || "", syncedAt: saved?.syncedAt || 0,
    fullAt: saved?.fullAt || 0, videos: saved?.videos || [], playlists: next, cut: saved?.cut };
  await putLibrary(library);
  setAccount(true);
}
export async function syncPlaylist(id, keepModal = false) {
  if (playlistBusy) return;
  // Said before fetching, so a refused playlist costs no quota.
  if (playlists().length >= MAX_PLAYLISTS && !playlists().some((p) => p.id === id)) {
    const why = `You can have up to ${MAX_PLAYLISTS} playlists. Remove one first.`;
    if (keepModal) $("#playlistError").textContent = why;
    else notice("sync", why);
    return;
  }
  playlistBusy = true;
  $("#playlistSubmit").disabled = true;
  try {
    const selected = await fetchPlaylist(id);
    const at = playlists().findIndex((p) => p.id === id);
    await storePlaylists(at < 0 ? [...playlists(), selected] : playlists().map((p, i) => i === at ? selected : p));
    setStatus("");
    closePlaylistModal();
    go({ view: "playlist", playlistId: id }, state.view === "playlist" && state.playlistId === id);
  } catch (e) {
    if (e.message === "locked") return location.reload();
    if (e.message === "signin") {
      try { sessionStorage.setItem("pendingPlaylist", id); } catch {}
      closePlaylistModal();
      failed(e);
      $("#signin").hidden = false;
    } else if (keepModal) $("#playlistError").textContent = `Could not sync playlist: ${e.message}`;
    else notice("sync", `Could not sync playlist: ${e.message}`, { retry: () => syncPlaylist(id) });
  } finally {
    playlistBusy = false;
    $("#playlistSubmit").disabled = false;
    render();
  }
}

// Called once by app.js, after every module has loaded.
export function wirePlaylists() {
  $("#playlistPlay").onclick = () => { const first = queue(state.playlistId)[0]; if (first) tubeRoute("at-watch", { id: first.id, list: state.playlistId }); };
  $("#playlistBack").onclick = () => openPlaylist("");
  $("#playlistPick").onclick = pickFromChannel;
  $("#playlistShuffle").onclick = () => { const p = playlistOf(state.playlistId); if (p) playShuffled(`Shuffle: ${p.title || "Playlist"}`, p.videos); };
  $("#playlistSync").onclick = () => syncPlaylist(state.playlistId);
  const removePlaylist = async (id = state.playlistId) => {
    const removed = playlistOf(id), at = playlists().indexOf(removed);
    if (!removed) return;
    const undo = () => storePlaylists(playlists().filter((p) => p.id !== id).toSpliced(at, 0, removed)).then(render).catch(failed);
    try {
      await storePlaylists(playlists().filter((p) => p.id !== id));
      go({ view: "playlist", playlistId: "" });
      toast("Playlist removed", undo);
    } catch (e) { failed(e, () => removePlaylist(id)); }
  };
  $("#playlistRemove").onclick = () => removePlaylist();
  $("#playlistCancel").onclick = $("#playlistDismiss").onclick = closePlaylistModal;
  $("#playlistModal").onclick = (e) => { if (e.target === $("#playlistModal")) closePlaylistModal(); };
  $("#playlistForm").onsubmit = (e) => {
    e.preventDefault();
    const id = playlistId($("#playlistLink").value);
    if (!id) return ($("#playlistError").textContent = "That doesn't look like a YouTube playlist link or ID.");
    syncPlaylist(id, true);
  };
}
