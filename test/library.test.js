// Two devices saving the video list through the real Worker: neither may undo the other.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { fakeStore } from "./store-fake.js";
import { libraryStore, mergeLibrary } from "../public/library.js";

const site = "https://site.test";
async function setup(t, seed = null) {
  const kv = new Map(seed ? [["library", JSON.stringify(seed)]] : []);
  const env = { APP_PASSWORD: "pw", GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s", ASSETS: {},
    CONFIG: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) } };
  env.ACTIVITY = fakeStore(env);
  t.mock.method(globalThis, "fetch", async () => Response.json({ refresh_token: "r" }));
  const jar = {};
  const send = async (path, init = {}) => {
    const res = await worker.fetch(new Request(site + path, { ...init, headers: { Origin: site,
      Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "), ...init.headers } }), env);
    for (const c of res.headers.getSetCookie()) { const [name, ...value] = c.split(";")[0].split("="); jar[name] = value.join("="); }
    return res;
  };
  await send("/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) });
  const start = await send("/auth/start");
  await send(`/auth/callback?code=c&state=${new URL(start.headers.get("Location")).searchParams.get("state")}`);
  const api = async (path, params, init) => {
    const res = await send(path, init), data = await res.json();
    if (!res.ok) throw new Error(data.error);
    return data;
  };
  return { api, send, kv };
}
const video = (id) => ({ id, title: `2020 01 01 ${id}`, thumb: "", length: 5 });
const list = (id) => ({ id, title: id, syncedAt: 1, videos: [video("a")] });
const start = { playlist: "UU", syncedAt: 1, fullAt: 1, videos: [video("a")], playlists: [list("one")] };
const ids = (library) => library.playlists.map((p) => p.id);
async function client(api) {
  const store = libraryStore(api), { library } = await store.read(null);
  return { store, library };
}

test("the Worker refuses a save based on an older version with 409", async (t) => {
  const { api, send } = await setup(t, start);
  const read = await api("/api/library");
  const put = () => send("/api/library", { method: "PUT", body: JSON.stringify({ ...read, base: read.rev }) });
  assert.equal((await put()).status, 200);
  const old = await put();
  assert.equal(old.status, 409);
  assert.equal((await old.json()).error, "stale");
});

test("a second device merges instead of overwriting: adds, removes and newer videos all survive", async (t) => {
  const { api, kv } = await setup(t, { ...start, playlists: [list("one"), list("two")] });
  const a = await client(api), b = await client(api);
  await a.store.write({ ...a.library, syncedAt: 50, videos: [video("a"), video("new")], playlists: [...a.library.playlists, list("fromA")] });
  const saved = await b.store.write({ ...b.library, playlists: [b.library.playlists[1], list("fromB")] });
  assert.deepEqual(ids(saved), ["two", "fromA", "fromB"]);
  const now = await api("/api/library");
  assert.deepEqual(ids(now), ["two", "fromA", "fromB"]);
  assert.deepEqual(now.videos.map((v) => v.id), ["a", "new"]);
  assert.deepEqual(JSON.parse(kv.get("library")).videos, now.videos);
});

test("re-reading brings in the other device's list and keeps what was not saved yet", async (t) => {
  const { api } = await setup(t, start);
  const a = await client(api), b = await client(api);
  await a.store.write({ ...a.library, playlists: [] });
  const mine = { ...b.library, playlists: [...b.library.playlists, list("unsent")] };
  const found = await b.store.read(mine);
  assert.deepEqual(ids(found.library), ["unsent"]);
  assert.equal(found.unsent, true);
  assert.equal((await b.store.read(found.library)).library.playlists.length, 1);
});

test("a tab from before signing out cannot bring the data back", async (t) => {
  const { api, send } = await setup(t, start);
  const a = await client(api), signedIn = await client(api);
  await send("/auth/signout", { method: "POST" });
  const after = await api("/api/library");
  assert.deepEqual(after.videos, []);
  // Sign in again: the old tab must still be refused.
  const s = await send("/auth/start");
  await send(`/auth/callback?code=c&state=${new URL(s.headers.get("Location")).searchParams.get("state")}`);
  await assert.rejects(a.store.write(a.library), /deleted by signing out/);
  assert.deepEqual((await signedIn.store.read(signedIn.library)).library.videos, []);
});

test("a very large list is stored whole, including emoji at a chunk edge", async (t) => {
  const { api } = await setup(t);
  const title = "😀".repeat(1000);
  const videos = Array.from({ length: 900 }, (_, i) => ({ ...video(`v${i}`), title: `${"x".repeat(i % 3)}${title}` }));
  await libraryStore(api).write({ playlist: "UU", syncedAt: 1, fullAt: 1, videos, playlists: [] });
  assert.deepEqual((await api("/api/library")).videos.map((v) => v.title), videos.map((v) => v.title));
});

test("a 51st playlist is refused with a reason", async (t) => {
  const { api } = await setup(t);
  const playlists = Array.from({ length: 51 }, (_, i) => list(`p${i}`));
  await assert.rejects(libraryStore(api).write({ ...start, playlists }), /50 playlists/);
  assert.equal(await api("/api/library"), null);
});

test("a playlist removed elsewhere stays removed", () => {
  const base = { ...start, playlists: [list("one")] };
  assert.deepEqual(ids(mergeLibrary(base, base, { ...start, playlists: [] })), []);
});
