import test from "node:test";
import assert from "node:assert/strict";

test("two tabs keep each other's unsent changes", async () => {
  const saved = new Map();
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const one = await import("../public/store.js?one"), two = await import("../public/store.js?two");
  one.mark("w", "first", 1); two.mark("w", "second", 1); one.mark("w", "third", 1);
  const sent = [];
  const api = async (path, params, init) => { sent.push(init ? JSON.parse(init.body) : null); return init ? JSON.parse(init.body) : {}; };
  await two.syncActivity(api);
  assert.deepEqual(Object.keys(sent[0].w).sort(), ["first", "second", "third"]);
  await one.syncActivity(api);
  await two.syncActivity(api);
  assert.equal(sent.at(-1), null); // nothing left to send
});
