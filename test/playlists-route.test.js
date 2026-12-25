import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

test("the channel's playlists are listed with GET requests only, and need the password", async (t) => {
  const env = { APP_PASSWORD: "pw", GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "s" };
  const login = await worker.fetch(new Request("https://x.test/login", { method: "POST", body: new URLSearchParams({ password: "pw" }) }), env);
  const session = login.headers.get("Set-Cookie").split(";")[0];
  const asked = [], real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("oauth2")) {
      const code = new URLSearchParams(init.body).get("grant_type") === "authorization_code";
      return Response.json(code ? { refresh_token: "r" } : { access_token: "a" });
    }
    asked.push([init?.method || "GET", String(url)]);
    return Response.json({ nextPageToken: "n", items: [{ id: "PLaaaaaaaaaa", snippet: { title: "Trips" }, contentDetails: { itemCount: 3 } }] });
  };
  const signed = await worker.fetch(new Request("https://x.test/auth/callback?code=c&state=z", { headers: { Cookie: `${session}; __Host-state=z` } }), env);
  const yt = signed.headers.getSetCookie().find((c) => c.startsWith("__Host-yt=")).split(";")[0];
  const get = (cookie) => worker.fetch(new Request("https://x.test/api/playlists", { headers: { Cookie: cookie } }), env);
  assert.equal((await get("")).status, 401);
  assert.equal((await get(session)).status, 401);
  assert.deepEqual(await (await get(`${session}; ${yt}`)).json(), { next: "n", playlists: [{ id: "PLaaaaaaaaaa", title: "Trips", count: 3 }] });
  assert.equal(asked.length, 1);
  assert.match(asked[0][1], /\/playlists\?.*mine=true/);
  assert.equal(asked[0][0], "GET");
});
