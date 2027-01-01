// Runs the real sync code against the real Worker, with YouTube and KV faked.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { fakeStore } from "./store-fake.js";
import { sync, syncDue } from "../public/sync.js";

let channel = Array.from({ length: 120 }, (_, i) => ({ id: `v${i}`, title: `2020 01 01 Part ${120 - i}` }));
let calls = [], failAfter = Infinity;
globalThis.fetch = async (input) => {
  const url = new URL(input);
  if (url.host === "oauth2.googleapis.com") return Response.json({ access_token: "a", refresh_token: "r" });
  const kind = url.pathname.split("/").pop();
  if (calls.length >= failAfter) return Response.json({ error: { message: "quota" } }, { status: 403 });
  calls.push(kind);
  if (kind === "channels") return Response.json({ items: [{ contentDetails: { relatedPlaylists: { uploads: "UU" } } }] });
  if (kind === "playlists") return Response.json({ items: [{ snippet: { title: "My playlist" } }] });
  if (kind === "videos") return Response.json({ items: url.searchParams.get("id").split(",").map((id) => ({ id, contentDetails: { duration: "PT1M" } })) });
  const at = Number(url.searchParams.get("pageToken") || 0);
  const list = url.searchParams.get("playlistId") === "PL123"
    ? [{ id: "p1", title: "2024-03-15-14-22-09 one" }, { id: "p2", title: "20240316 two" }] : channel;
  return Response.json({ nextPageToken: at + 50 < list.length ? String(at + 50) : undefined, pageInfo: { totalResults: list.length },
    items: list.slice(at, at + 50).map((v) => ({ snippet: { title: v.title, resourceId: { videoId: v.id } } })) });
};

const store = new Map();
const env = { APP_PASSWORD: "pw", GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s",
  CONFIG: { get: async (k) => store.get(k) ?? null, put: async (k, v) => store.set(k, v), delete: async (k) => store.delete(k) } };
env.ACTIVITY = fakeStore(env);
const site = "https://site.test";
const send = (path, init = {}, jar = "") => worker.fetch(new Request(site + path, { ...init, headers: { Cookie: jar, Origin: site, ...init.headers } }), env);

async function signedIn() {
  const login = await send("/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) });
  const session = login.headers.get("Set-Cookie").split(";")[0];
  const start = await send("/auth/start", {}, session);
  const state = start.headers.get("Set-Cookie").split(";")[0];
  const back = await send(`/auth/callback?code=c&state=${state.split("=")[1]}`, {}, `${session}; ${state}`);
  return `${session}; ${back.headers.getSetCookie()[0].split(";")[0]}`;
}

test("sync: full, quick, rename, delete, interrupted, saved, signed out", async () => {
  const jar = await signedIn();
  const get = async (path, params) => {
    const res = await send(`${path}?${new URLSearchParams(params)}`, {}, jar), data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  };
  const run = async (saved, mode) => { calls = []; return sync(saved, mode, get); };

  // Interrupted first load keeps what it got and stays due for a full sync.
  failAfter = 3;
  const half = await run(null, "full");
  assert.equal(half.library.videos.length, 50);
  assert.equal(syncDue(half.library), "full");
  failAfter = Infinity;

  let { library } = await run(half.library, "full");
  assert.equal(library.videos.length, 120);
  assert.equal(calls.filter((c) => c === "videos").length, 2); // the first 50 lengths were reused
  assert.equal(library.videos[1].title, "2020 01 01 Part 2"); // numeric order
  assert.equal(syncDue(library), "");

  channel.unshift({ id: "new", title: "2019 05 05 new" });
  ({ library } = await run(library, "quick"));
  assert.equal(library.videos.length, 121);
  assert.equal(library.videos[0].id, "new"); // ordered by title date, not upload order
  assert.deepEqual(calls, ["channels", "playlistItems", "videos", "playlistItems"]);

  channel = channel.filter((v) => v.id !== "v110");
  channel.at(-1).title = "no date now";
  ({ library } = await run(library, "full"));
  assert.equal(library.videos.length, 120);
  assert.equal(library.videos.at(-1).title, "no date now");
  assert.deepEqual(calls, ["channels", "playlistItems", "playlistItems", "playlistItems"]);

  const put = await send("/api/library", { method: "PUT", body: JSON.stringify(library) }, jar);
  assert.equal(put.status, 200);
  assert.deepEqual(await (await send("/api/library", {}, jar)).json(), { ...library, rev: 1 });
  assert.equal((await send("/api/library")).status, 401); // no password, no list
  await send("/auth/signout", { method: "POST" }, jar);
  assert.equal(store.has("library"), true); // signing out of YouTube keeps the saved copy
  assert.equal((await send("/api/library", {}, jar)).status, 200);
});

test("playlist read, library persistence and sync keeping the playlist", async () => {
  env.ACTIVITY = fakeStore(env); store.delete("library"); // a fresh site; an earlier test signs out
  const jar = await signedIn();
  const get = async (path, params) => {
    const res = await send(`${path}?${new URLSearchParams(params)}`, {}, jar), data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  };
  const page = await get("/api/videos", { playlist: "PL123", info: "1" });
  assert.equal(page.playlistTitle, "My playlist");
  assert.equal(page.videos.length, 2);
  const selectedPlaylist = { id: "PL123", title: page.playlistTitle, syncedAt: Date.now(), videos: page.videos };
  const library = { playlist: "UU", syncedAt: Date.now(), fullAt: Date.now(), videos: [], selectedPlaylist };
  assert.equal((await send("/api/library", { method: "PUT", body: JSON.stringify(library) }, jar)).status, 200);
  const stored = await (await send("/api/library", {}, jar)).json();
  assert.equal(stored.playlists[0].title, "My playlist");
  assert.equal(stored.playlists[0].videos.length, 2);
  const next = await sync(stored, "quick", get);
  assert.equal(next.library.playlists[0].title, "My playlist");
});

test("the saved copy is capped at 10,000 and says what was left out", async () => {
  env.ACTIVITY = fakeStore(env); store.delete("library"); // a fresh site; an earlier test signs out
  const jar = await signedIn();
  const videos = Array.from({ length: 10003 }, (_, i) => ({ id: `v${i}`, title: `clip ${i}`, thumb: "", length: 1 }));
  const put = async (body) => (await send("/api/library", { method: "PUT", body: JSON.stringify(body) }, jar)).json();
  const first = await put({ playlist: "UU", videos });
  assert.equal(first.cut.videos, 3);
  assert.equal(first.cut.examples[0], "clip 10000");
  const stored = await (await send("/api/library", {}, jar)).json();
  assert.equal(stored.videos.length, 10000);
  assert.equal((await put({ ...stored, base: stored.rev })).cut.videos, 3); // saving the cut copy again keeps the warning
});

test("a library saved before a sign-out is refused", async () => {
  env.ACTIVITY = fakeStore(env); store.delete("library");
  await env.ACTIVITY.get().fetch("https://s/", { method: "DELETE" });
  const jar = await signedIn();
  const { since, rev } = await (await send("/api/library", {}, jar)).json();
  const put = (extra) => send("/api/library", { method: "PUT", body: JSON.stringify({ playlist: "UU", videos: [], ...extra }) }, jar);
  assert.equal((await put({})).status, 409);
  assert.equal((await put({ since, base: rev })).status, 200);
});
