// Shows an offline screen. Only the two public files that screen uses are ever cached: never a page or /api/*.
const CACHE = "onthisday.shell.v1";
const SHELL = ["/style.css", "/icon-192.png"];
const OFFLINE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · OnThisDay</title>
<style>:root{color-scheme:dark light}body{font-family:system-ui,sans-serif;text-align:center}</style>
<link rel="stylesheet" href="/style.css"></head><body>
<script>try{const t=localStorage.getItem("onthisday.theme");document.documentElement.dataset.theme=t==="light"||t==="dark"?t:matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"}catch{}</script>
<div class="at-empty"><img src="/icon-192.png" alt="" width="72" height="72"><h2>You’re offline</h2>
<p>Your archive needs a connection. Check your network, then try again.</p>
<button class="pill main" type="button" onclick="location.reload()" style="min-height:44px">Try again</button></div></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  // Lock and sign-out empty the cache, from any page.
  if (url.pathname === "/logout" || url.pathname === "/logout-all" || url.pathname === "/auth/signout") e.waitUntil(caches.delete(CACHE));
  if (e.request.mode === "navigate")
    e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { "Content-Type": "text/html;charset=utf-8" } })));
  else if (SHELL.includes(url.pathname))
    e.respondWith(fetch(e.request).catch(async () => (await caches.match(url.pathname)) || Response.error()));
});
