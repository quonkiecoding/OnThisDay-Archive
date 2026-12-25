import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

test("only the CSS and icons are served without the password", async () => {
  const env = { APP_PASSWORD: "secret", ASSETS: { fetch: async () => new Response("asset") } };
  const get = async (path) => (await worker.fetch(new Request(`https://x.test${path}`), env)).text();
  for (const path of ["/style.css", "/icon.svg", "/icon.png", "/icon-192.png", "/icon-maskable-512.png"]) assert.equal(await get(path), "asset", path);
  for (const path of ["/", "/sw.js", "/app.js", "/manifest.webmanifest"]) assert.match(await get(path), /Unlock your archive/, path);
});
