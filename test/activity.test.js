// Merging between devices, the activity route, several playlists and the headers phones need.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { merge } from "../public/merge.js";
import { upgrade } from "../public/sync.js";
import { fakeStore } from "./store-fake.js";

test("the newer change wins, and a removal is not undone by an old copy", () => {
  const phone = { w: { a: [10, 1] }, p: { a: [20, [30, 100]] } }, laptop = { w: { a: [15, 0], b: [5, 1] }, p: { a: [12, [80, 100]] } };
  const both = merge(phone, laptop);
  assert.deepEqual(both.w, { a: [15, 0], b: [5, 1] });
  assert.deepEqual(both.p.a, [20, [30, 100]]);
  assert.deepEqual(merge(both, phone), both);
  assert.deepEqual(merge({ r: { "bad id!": [1, 1], ok: [1, 7] } }, null).r, {});
});

test("an old single playlist becomes a list", () => {
  assert.deepEqual(upgrade({ videos: [], selectedPlaylist: { id: "PL1" } }), { videos: [], playlists: [{ id: "PL1" }] });
  assert.deepEqual(upgrade({ videos: [], selectedPlaylist: null }).playlists, []);
});

test("activity needs the password, and writing needs Google sign-in and the same origin", async () => {
  const store = new Map(), env = { APP_PASSWORD: "pw", CONFIG: { get: async (k) => store.get(k) ?? null, put: async (k, v) => store.set(k, v) } };
  env.ACTIVITY = fakeStore(env);
  const call = (init = {}, path = "/api/activity") => worker.fetch(new Request(`https://site.test${path}`, init), env);
  assert.equal((await call()).status, 401);
  const login = await call({ method: "POST", body: new URLSearchParams({ password: "pw" }) }, "/login");
  const Cookie = login.headers.get("Set-Cookie").split(";")[0];
  const read = await call({ headers: { Cookie } });
  assert.equal(read.status, 200);
  assert.equal(read.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal((await call({ method: "PUT", body: "{}", headers: { Cookie, Origin: "https://evil.test" } })).status, 403);
  assert.equal((await call({ method: "PUT", body: "{}", headers: { Cookie, Origin: "https://site.test" } })).status, 401);
});
