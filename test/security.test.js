import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";
import { fakeStore } from "./store-fake.js";

const site = "https://site.test";
const setup = () => {
  const env = { APP_PASSWORD: "pw", CONFIG: { get: async () => null }, ASSETS: { fetch: async () => new Response("asset") } };
  env.ACTIVITY = fakeStore(env);
  const send = (path, init = {}, Cookie = "") => worker.fetch(new Request(site + path, { ...init, headers: { Cookie, Origin: site, ...init.headers } }), env);
  const login = async () => (await send("/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) })).headers.get("Set-Cookie").split(";")[0];
  return { send, login };
};

test("sign out all devices ends every session and keeps the Google cookie", async () => {
  const { send, login } = setup();
  const phone = await login(), laptop = await login();
  assert.equal((await send("/api/activity", {}, laptop)).status, 200);
  assert.equal((await send("/logout-all", { method: "POST", headers: { Origin: "https://evil.test" } }, phone)).status, 403);
  const out = await send("/logout-all", { method: "POST" }, phone);
  assert.equal(out.status, 303);
  assert.deepEqual(out.headers.getSetCookie().map((c) => c.split("=")[0]), ["__Host-session"]);
  for (const jar of [phone, laptop]) assert.equal((await send("/api/activity", {}, jar)).status, 401);
  assert.equal((await send("/api/activity", {}, await login())).status, 200);
});

test("pages carry base-uri, form-action and HSTS", async () => {
  const res = await setup().send("/");
  assert.match(res.headers.get("Content-Security-Policy"), /base-uri 'self'; form-action 'self'/);
  assert.equal(res.headers.get("Strict-Transport-Security"), "max-age=31536000");
});

test("Lock needs a same-origin POST", async () => {
  const { send, login } = setup(), jar = await login();
  const link = await send("/logout", {}, jar);
  assert.equal(link.headers.get("Set-Cookie"), null);
  assert.equal((await send("/logout", { method: "POST", headers: { Origin: "https://evil.test" } }, jar)).status, 403);
  assert.match((await send("/logout", { method: "POST" }, jar)).headers.get("Set-Cookie"), /__Host-session=;.*Max-Age=0/);
});
