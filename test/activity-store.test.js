import test from "node:test";
import assert from "node:assert/strict";
import { fakeStore } from "./store-fake.js";

const setup = (kv) => { const env = { CONFIG: { get: async () => kv } }; const ns = fakeStore(env);
  return async (method = "GET", body) => (await ns.get().fetch("https://s/", { method, body: body && JSON.stringify(body) })).json(); };

test("KV activity is migrated without loss, and close writes both survive", async () => {
  const old = { h: { a: [1, 1] }, r: { b: [2, -1] }, w: { c: [3, 1] }, p: { a: [4, [30, 100]] } };
  const call = setup(JSON.stringify(old));
  await Promise.all([call("PUT", { w: { d: [5, 1] } }), call("PUT", { w: { e: [6, 1] } })]);
  const { doc } = await call();
  assert.deepEqual(doc, { ...old, w: { c: [3, 1], d: [5, 1], e: [6, 1] } });
});

test("after signing out deletes the data, older changes are refused", async () => {
  const call = setup(JSON.stringify({ w: { a: [1, 1] } }));
  await call("PUT", { w: { b: [2, 1] } });
  const { since } = await call("DELETE");
  const { doc } = await call("PUT", { w: { old: [since - 1, 1], fresh: [since + 1, 1] } });
  assert.deepEqual(Object.keys(doc.w), ["fresh"]);
});
