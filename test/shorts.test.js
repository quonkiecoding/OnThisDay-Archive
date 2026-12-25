// Actual YouTube Shorts detection (youtube.com/shorts/<id>), library persistence and Settings routes.
import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { fakeStore } from "./store-fake.js";
import { sync, classifyShorts, SHORTS_BATCH } from "../public/sync.js";

const site = "https://site.test";
const durations = { short1: "PT45S", normal1: "PT45S", blocked1: "PT30S", err1: "PT30S" };
let shortsProbes = [];

function finalResponse(finalUrl, status = 200) {
  const res = new Response(null, { status });
  Object.defineProperty(res, "url", { value: finalUrl });
  return res;
}

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.host === "www.youtube.com" && url.pathname.startsWith("/shorts/")) {
    const id = decodeURIComponent(url.pathname.slice("/shorts/".length));
    shortsProbes.push({ id, method: init.method || "GET", redirect: init.redirect });
    if (id === "short1") return finalResponse(`https://www.youtube.com/shorts/${id}?cbrd=1`);
    if (id === "normal1") return finalResponse(`https://www.youtube.com/watch?v=${id}`);
    if (id === "blocked1") return finalResponse("https://consent.youtube.com/m?continue=x");
    if (id === "err1") throw new Error("network");
    return finalResponse(`https://www.youtube.com/watch?v=${id}`);
  }
  if (url.host === "oauth2.googleapis.com") return Response.json({ access_token: "a", refresh_token: "r" });
  if (url.host === "www.googleapis.com") {
    const kind = url.pathname.split("/").pop();
    if (kind === "channels") return Response.json({ items: [{ contentDetails: { relatedPlaylists: { uploads: "UU" } } }] });
    if (kind === "playlists") return Response.json({ items: [{ snippet: { title: "My playlist" } }] });
    if (kind === "videos") return Response.json({ items: url.searchParams.get("id").split(",").map((id) => ({ id, contentDetails: { duration: durations[id] || "PT1M" } })) });
    const list = [{ id: "v1", title: "2024 01 01 one" }, { id: "v2", title: "2024 01 02 two" }];
    return Response.json({ pageInfo: { totalResults: list.length }, items: list.map((v) => ({ snippet: { title: v.title, resourceId: { videoId: v.id } } })) });
  }
  throw new Error(`Unexpected fetch ${url}`);
};

const store = new Map();
const env = { APP_PASSWORD: "pw", GOOGLE_CLIENT_ID: "x.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "s",
  CONFIG: { get: async (k) => store.get(k) ?? null, put: async (k, v) => store.set(k, v), delete: async (k) => store.delete(k) } };
env.ACTIVITY = fakeStore(env);
const send = (path, init = {}, jar = "") => worker.fetch(new Request(site + path, { ...init, headers: { Cookie: jar, Origin: site, ...init.headers } }), env);

async function loginJar() {
  const login = await send("/login", { method: "POST", body: new URLSearchParams({ password: "pw" }), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  return login.headers.get("Set-Cookie").split(";")[0];
}
async function signedIn() {
  const session = await loginJar();
  const start = await send("/auth/start", {}, session);
  const state = start.headers.get("Set-Cookie").split(";")[0];
  const back = await send(`/auth/callback?code=c&state=${state.split("=")[1]}`, {}, `${session}; ${state}`);
  return `${session}; ${back.headers.getSetCookie()[0].split(";")[0]}`;
}

test("classifyShorts marks only real /shorts results in batches and keeps existing flags", async () => {
  const library = { playlist: "UU", syncedAt: 1, fullAt: 1, videos: [
    { id: "s1", title: "a", thumb: "", length: 30 },
    { id: "n1", title: "b", thumb: "", length: 30 },
    { id: "long", title: "c", thumb: "", length: 300 },
    { id: "known", title: "d", thumb: "", length: 20, short: false },
  ] };
  const calls = [];
  const get = async (path, params) => {
    calls.push([path, params.ids]);
    assert.equal(path, "/api/shorts");
    return { shorts: Object.fromEntries(params.ids.split(",").map((id) => [id, id === "s1"])) };
  };
  const result = await classifyShorts(library, get, () => {});
  assert.equal(result.changed, true);
  assert.deepEqual(calls, [["/api/shorts", "s1,n1"]]); // long and already-checked videos are not asked
  assert.deepEqual(result.library.videos.map((v) => v.short), [true, false, undefined, false]);
  assert.equal(library.videos[0].short, undefined); // original library not mutated

  const calls2 = [];
  const again = await classifyShorts(result.library, async (...args) => { calls2.push(args); return { shorts: {} }; });
  assert.equal(again.changed, false);
  assert.equal(calls2.length, 0);

  // More than one batch: 25 candidates -> 20 + 5.
  const many = { videos: Array.from({ length: 25 }, (_, i) => ({ id: `c${i}`, title: "", thumb: "", length: 45 })) };
  const sizes = [];
  const batched = await classifyShorts(many, async (path, params) => {
    sizes.push(params.ids.split(",").length);
    return { shorts: Object.fromEntries(params.ids.split(",").map((id) => [id, true])) };
  });
  assert.equal(SHORTS_BATCH, 20);
  assert.deepEqual(sizes, [20, 5]);
  assert.ok(batched.library.videos.every((v) => v.short === true));
});

test("sync keeps a saved YouTube Shorts check for the same video", async () => {
  const saved = { playlist: "UU", syncedAt: 0, fullAt: 0, videos: [
    { id: "v1", title: "2024 01 01 one", thumb: "", length: 45, short: true },
  ] };
  const get = async (path) => {
    if (path === "/api/videos") return { playlist: "UU", next: "", total: 2, videos: [
      { id: "v1", title: "2024 01 01 one", thumb: "" }, { id: "v2", title: "2024 01 02 two", thumb: "" },
    ] };
    if (path === "/api/lengths") return { lengths: { v2: "PT45S" } };
    throw new Error(`Unexpected ${path}`);
  };
  const { library } = await sync(saved, "full", get);
  assert.equal(library.videos.find((v) => v.id === "v1").short, true);
  assert.equal(library.videos.find((v) => v.id === "v2").short, undefined);
});

test("Worker /api/shorts follows youtube.com/shorts redirects and omits uncertain probes", async () => {
  const anon = await send("/api/shorts?ids=short1,normal1");
  assert.equal(anon.status, 401);
  const session = await loginJar();
  shortsProbes = [];
  const res = await send("/api/shorts?ids=short1,normal1,blocked1,err1,bad/id", {}, session);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { shorts: { short1: true, normal1: false } });
  assert.ok(shortsProbes.length >= 4 && shortsProbes.every((p) => p.redirect === "follow" && ["HEAD", "GET"].includes(p.method)));
  assert.ok(shortsProbes.some((p) => p.id === "short1" && p.method === "HEAD")); // read-only, no Google API
  assert.ok(!shortsProbes.some((p) => ["POST", "PUT", "DELETE", "PATCH"].includes(p.method)));
});

test("Settings replaces Admin routes and library keeps short flags", async () => {
  const session = await loginJar();
  const oldPage = await send("/admin", {}, session);
  assert.equal(oldPage.status, 303);
  assert.equal(oldPage.headers.get("Location"), "/settings");

  const jar = await signedIn();
  const settings = await send("/api/settings", {}, jar);
  assert.equal(settings.status, 200);
  const data = await settings.json();
  assert.equal(data.saved, true);
  assert.equal(data.connected, true);
  assert.equal(data.redirect, `${site}/auth/callback`);

  const library = { playlist: "UU", syncedAt: 1, fullAt: 1, videos: [
    { id: "short1", title: "2024 01 01 short", thumb: "", length: 45, short: true },
    { id: "normal1", title: "2024 01 02 normal", thumb: "", length: 45, short: false },
    { id: "old", title: "2024 01 03 unchecked", thumb: "", length: 45 },
  ], selectedPlaylist: null };
  const put = await send("/api/library", { method: "PUT", body: JSON.stringify(library) }, jar);
  assert.equal(put.status, 200);
  const stored = await (await send("/api/library", {}, jar)).json();
  assert.deepEqual(stored.videos.map((v) => v.short), [true, false, undefined]);
  assert.equal("short" in stored.videos[2], false);
});
