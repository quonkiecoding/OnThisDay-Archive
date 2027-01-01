import test from "node:test";
import assert from "node:assert/strict";
import { keepThumbs, serveThumb, storedIds } from "../src/thumbs.js";
import { fakeStore } from "./store-fake.js";

const grey = () => new Response("grey", { status: 404, headers: { "Content-Type": "image/jpeg" } });
const jpg = () => new Response("jpg", { headers: { "Content-Type": "image/jpeg" } });
const setup = (t, reply) => {
  const env = {}; env.ACTIVITY = fakeStore(env);
  const asked = [], real = globalThis.fetch;
  globalThis.fetch = async (url) => { asked.push(url); return reply(url); };
  t.after(() => { globalThis.fetch = real; });
  return { env, asked };
};

test("a thumbnail is fetched from YouTube once, then served from storage", async (t) => {
  const { env, asked } = setup(t, jpg);
  for (let i = 0; i < 2; i++) {
    const res = await serveThumb(env, "abc");
    assert.equal(await res.text(), "jpg");
    assert.match(res.headers.get("Cache-Control"), /immutable/);
  }
  assert.equal(asked.length, 1);
});

test("the grey picture is never saved; a fresh link repairs it", async (t) => {
  const good = "https://i9.ytimg.com/vi/abc/mqdefault.jpg?sqp=new";
  const { env } = setup(t, (url) => url === good ? jpg() : grey());
  assert.equal((await serveThumb(env, "abc")).status, 404);
  assert.deepEqual((await storedIds(env)).ids, []);
  assert.deepEqual(await keepThumbs(env, [{ id: "abc", src: "" }], async () => ({ abc: good })), ["abc"]);
  assert.equal((await serveThumb(env, "abc")).status, 200);
});

test("only YouTube's image server is ever fetched", async (t) => {
  const { env, asked } = setup(t, grey);
  await keepThumbs(env, [{ id: "abc", src: "https://evil.test/vi/abc/x.jpg" }, { id: "../x" }], async () => null);
  assert.ok(asked.length && asked.every((url) => url.startsWith("https://i.ytimg.com/vi/abc/")));
});
