// Password gate, Google sign-in (read-only) and a thin YouTube reader.
// Server storage: KV holds the encrypted Google keys, channel details and a mirror of the video list.
// The Durable Object holds the video list itself and the synced activity.
export { ActivityStore } from "./activity-store.js";
import { upgrade } from "../public/sync.js";
import { keepThumbs, serveThumb, storedIds } from "./thumbs.js";
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const DAY = 86400, SCOPE = "https://www.googleapis.com/auth/youtube.readonly";

async function sign(env, text) {
  const key = await crypto.subtle.importKey("raw", enc.encode(env.APP_PASSWORD), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}
// The Google refresh token lives only in an encrypted cookie. Changing APP_PASSWORD invalidates it.
async function aesKey(env) {
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(`${env.APP_PASSWORD}\n${env.GOOGLE_CLIENT_SECRET}`));
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(text));
  return `${b64(iv)}.${b64(data)}`;
}
async function unseal(env, value) {
  try {
    const [iv, data] = value.split(".").map(unb64);
    return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await aesKey(env), data));
  } catch { return ""; }
}
const cookies = (req) => Object.fromEntries((req.headers.get("Cookie") || "").split(/; */).filter(Boolean)
  .map((c) => [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]));
const cookie = (name, value, age) => `__Host-${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
function redirect(to, ...set) {
  const headers = new Headers({ Location: to });
  set.forEach((c) => headers.append("Set-Cookie", c));
  return new Response(null, { status: 303, headers });
}
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

function loginPage(message = "", status = 200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Sign in · OnThisDay</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Roboto:wght@400;500;700&display=swap">
<link rel="stylesheet" href="/style.css"></head><body class="login">
<div class="login-glow" aria-hidden="true"></div>
<div class="login-shell">
  <section class="login-hero">
    <div class="login-mark"><img src="/icon.png" alt="" width="88" height="88"></div>
    <div class="login-wordmark"><span class="play-badge"><svg viewBox="395 297 507 592" width="27" height="32" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M395 297 902 595 395 889ZM501 519a20 20 0 1 0 40 0a20 20 0 1 0-40 0ZM580 520a20 20 0 1 0 40 0a20 20 0 1 0-40 0ZM492 614 659 542V573L492 644Z"/></svg></span><b>OnThisDay</b></div>
    <h2>Your YouTube archive,<br>one day at a time.</h2>
    <p>Private, password-locked and read-only. Dates come from your video titles, never from upload dates.</p>
    <ul class="login-points"><li>Sync your channel or any playlist</li><li>Read-only Google sign-in</li><li>Saved once, available on every device</li></ul>
  </section>
  <section class="login-card">
    <div class="login-eyebrow">WELCOME BACK</div>
    <h1>Unlock your archive</h1>
    <p class="login-sub">Enter your password to continue to OnThisDay.</p>
    <form method="post" action="/login">
      <label for="p">Password</label>
      <div class="login-field"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M17 9h-1V7a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2zm-7-2a2 2 0 0 1 4 0v2h-4V7zm2 11a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z"/></svg>
        <input id="p" type="password" name="password" required autofocus autocomplete="current-password" placeholder="Enter your password"></div>
      <button class="login-btn" type="submit">Unlock <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="m12 4-1.4 1.4L16.2 11H4v2h12.2l-5.6 5.6L12 20l8-8z"/></svg></button>
      <p class="login-err" role="alert">${message}</p>
    </form>
    <p class="login-foot">Protected by <code>APP_PASSWORD</code> · Read-only YouTube access</p>
  </section>
</div></body></html>`,
    { status, headers: { "Content-Type": "text/html;charset=utf-8", "Cache-Control": "no-store" } });
}

async function google(params, env) {
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...params }) });
  return r.ok ? r.json() : null;
}
async function youtube(path, params, token) {
  const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams(params)}`,
    { headers: { Authorization: `Bearer ${token}` } });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error?.message || `YouTube error ${r.status}`);
  return data;
}

// One page (up to 50 videos) per request; the browser asks for the next one. Costs 1 quota unit,
// plus 1 to find the uploads playlist on the first page.
async function videoPage(url, token) {
  let playlist = url.searchParams.get("playlist");
  if (!playlist) {
    const ch = await youtube("channels", { part: "contentDetails", mine: "true" }, token);
    playlist = ch.items?.[0]?.contentDetails.relatedPlaylists.uploads;
    if (!playlist) return json({ error: "This Google account has no YouTube channel." }, 404);
  }
  const pageToken = url.searchParams.get("pageToken") || "";
  const page = await youtube("playlistItems", { part: "snippet,status", playlistId: playlist, maxResults: "50",
    pageToken }, token);
  let playlistTitle = "";
  if (playlist && url.searchParams.get("info") === "1" && !pageToken) {
    const info = await youtube("playlists", { part: "snippet", id: playlist }, token).catch(() => null);
    playlistTitle = info?.items?.[0]?.snippet?.title || "";
  }
  return json({
    playlist, playlistTitle, next: page.nextPageToken || "", total: page.pageInfo?.totalResults || 0,
    videos: page.items.map(({ snippet: s, status }) => ({ id: s.resourceId.videoId, title: s.title,
      thumb: s.thumbnails?.medium?.url || "", ...(status?.privacyStatus === "private" && { private: true }) })),
  });
}

// The channel's own playlists, to pick from. Read-only: 1 quota unit per 50.
async function channelPlaylists(url, token) {
  const page = await youtube("playlists", { part: "snippet,contentDetails", mine: "true", maxResults: "50",
    pageToken: url.searchParams.get("pageToken") || "" }, token);
  return json({ next: page.nextPageToken || "", playlists: (page.items || []).map((p) => (
    { id: p.id, title: p.snippet?.title || "", count: p.contentDetails?.itemCount || 0 })) });
}

// Video lengths, only for the ids the browser doesn't have saved. 1 quota unit per 50.
async function videoLengths(url, token) {
  const ids = (url.searchParams.get("ids") || "").split(",").filter(Boolean).slice(0, 50);
  const details = ids.length ? await youtube("videos", { part: "contentDetails", id: ids.join(",") }, token) : { items: [] };
  return json({ lengths: Object.fromEntries(details.items.map((v) => [v.id, v.contentDetails.duration])) });
}

// Quality and uploaded file size. YouTube gives fileDetails only to the owner, so fall back without it.
async function videoSizes(url, token) {
  const id = (url.searchParams.get("ids") || "").split(",").filter(Boolean).slice(0, 50).join(",");
  if (!id) return json({ sizes: {} });
  const found = await youtube("videos", { part: "contentDetails,fileDetails", id }, token)
    .catch(() => youtube("videos", { part: "contentDetails", id }, token));
  return json({ sizes: Object.fromEntries(found.items.map((v) =>
    [v.id, [Number(v.fileDetails?.fileSize) || 0, v.contentDetails?.definition || ""]])) });
}

// View counts for the cards, 50 per request. Never saved.
async function videoViews(url, token) {
  const id = (url.searchParams.get("ids") || "").split(",").filter(Boolean).slice(0, 50).join(",");
  const found = id ? await youtube("videos", { part: "statistics", id }, token) : { items: [] };
  return json({ views: Object.fromEntries(found.items.map((v) => [v.id, v.statistics?.viewCount || ""])) });
}

// Description and counts for the watch page, read when it is opened and never saved. 1 quota unit.
async function videoDetails(url, token) {
  const id = url.searchParams.get("id") || "";
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return json({ error: "Bad video id." }, 400);
  const v = (await youtube("videos", { part: "snippet,statistics", id }, token)).items?.[0];
  if (!v) return json({ error: "Video not found." }, 404);
  return json({ description: v.snippet.description || "", published: v.snippet.publishedAt || "",
    views: v.statistics?.viewCount ?? "", likes: v.statistics?.likeCount ?? "" });
}

// Checks the real youtube.com/shorts/<id> URL (normal uploads redirect to /watch) for read-only Shorts
// detection. No YouTube Data API quota; uncertain probes are omitted so the browser can retry later.
async function probeShort(id) {
  for (const method of ["HEAD", "GET"]) {
    const ctrl = new AbortController();
    const cutoff = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(`https://www.youtube.com/shorts/${encodeURIComponent(id)}`,
        { method, redirect: "follow", signal: ctrl.signal });
      await Promise.resolve(res.body?.cancel?.()).catch(() => {});
      if (res.status < 200 || res.status >= 400) continue;
      const finalUrl = new URL(res.url);
      if (!/(^|\.)youtube\.com$/i.test(finalUrl.hostname)) continue;
      if (finalUrl.pathname === `/shorts/${id}`) return true;
      if (finalUrl.pathname === "/watch") return false;
    } catch {} finally { clearTimeout(cutoff); }
  }
  return null;
}
async function shortKinds(url) {
  const ids = [...new Set((url.searchParams.get("ids") || "").split(",").map((id) => id.trim())
    .filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id)))].slice(0, 20);
  const found = await Promise.all(ids.map(async (id) => [id, await probeShort(id)]));
  return json({ shorts: Object.fromEntries(found.filter(([, kind]) => kind !== null)) });
}

// The saved copy of the video list, shared by every device that knows the password.
async function library(req, url, env, jar) {
  if (!env.CONFIG) return json({ error: "Storage (KV) is not set up." }, 503);
  if (!env.ACTIVITY) return json({ error: "Storage is not set up." }, 503);
  if (req.method !== "PUT") {
    const { text, rev, since } = await store(env, "GET", null, "library");
    const found = upgrade(JSON.parse(text || "null"));
    if (!since) return json(found && { ...found, rev });
    return json({ ...(found || { playlist: "", syncedAt: 0, fullAt: 0, videos: [], playlists: [] }), rev, since });
  }
  if (req.headers.get("Origin") !== url.origin) return json({ error: "Blocked." }, 403);
  if (!(await unseal(await config(env), jar["__Host-yt"] || ""))) return json({ error: "signin" }, 401);
  const body = await req.json().catch(() => null);
  if (typeof body?.playlist !== "string" || !Array.isArray(body.videos)) return json({ error: "Bad library." }, 400);
  // Each list is capped. `cut` records what was left out, so the page can say so.
  const LIMIT = 10000, cut = { videos: 0, playlist: 0, examples: [] };
  const clean = (list, limit) => list.slice(0, limit).map((v) => ({
    id: String(v.id), title: String(v.title), thumb: String(v.thumb || ""), length: Number(v.length) || 0,
    ...(typeof v.short === "boolean" ? { short: v.short } : {}), ...(v.private === true && { private: true }),
  }));
  const leftOut = (list, limit) => cut.examples.push(...list.slice(limit, limit + Math.max(0, 10 - cut.examples.length))
    .map((v) => String(v.title).slice(0, 200)));
  // A list already at the cap may be a saved copy that was cut earlier: keep that count.
  if (body.videos.length >= LIMIT) cut.videos = Math.max(body.videos.length - LIMIT, Number(body.cut?.videos) || 0);
  leftOut(body.videos, LIMIT);
  // All playlists share one 10,000 budget, which keeps the saved value well within KV's size limit.
  let room = LIMIT;
  const given = (upgrade(body).playlists || []).filter((p) => p?.id);
  if (given.length > 50) return json({ error: "You can have up to 50 playlists. Remove one first." }, 400);
  const playlists = given.map((p) => {
    const list = Array.isArray(p.videos) ? p.videos : [], videos = clean(list, room);
    const missing = list.length - videos.length + (Number(p.cut) || 0);
    leftOut(list, room);
    room -= videos.length; cut.playlist += missing;
    return { id: String(p.id), title: String(p.title || "").slice(0, 200), syncedAt: Number(p.syncedAt) || 0, videos,
      ...(missing && { cut: missing }) };
  });
  const stored = {
    playlist: body.playlist, syncedAt: Number(body.syncedAt) || 0, fullAt: Number(body.fullAt) || 0,
    videos: clean(body.videos, LIMIT), playlists,
  };
  if ((cut.videos || cut.playlist) && !cut.examples.length && Array.isArray(body.cut?.examples))
    cut.examples = body.cut.examples.slice(0, 20).map((t) => String(t).slice(0, 200));
  const left = cut.videos || cut.playlist ? { cut } : {};
  const text = JSON.stringify({ ...stored, ...left });
  const saved = await store(env, "PUT", { text, base: Number(body.base) || 0, since: body.since }, "library");
  if (saved.error === "deleted") return json({ error: "Saved data was deleted by signing out. Reload this page." }, 409);
  if (saved.error) return json({ error: saved.error }, 409);
  // A mirror only, so that going back to older code still finds a list.
  await env.CONFIG.put("library", text).catch(() => {});
  return json({ ok: true, rev: saved.rev, ...left });
}

// Watch history, likes, Watch later and resume positions. Changes are merged by time, never overwritten.
async function store(env, method = "GET", body, query = "") {
  const stub = env.ACTIVITY.get(env.ACTIVITY.idFromName("owner"));
  const res = await stub.fetch(`https://store/${query}`, { method, ...(body && { body: JSON.stringify(body) }) });
  if (!res.ok) throw new Error("Activity storage failed.");
  return res.json();
}
async function activity(req, url, env, jar) {
  if (!env.CONFIG || !env.ACTIVITY) return json({ error: "Storage is not set up." }, 503);
  if (req.method !== "PUT") return json((await store(env)).doc);
  if (req.headers.get("Origin") !== url.origin) return json({ error: "Blocked." }, 403);
  if (!(await unseal(await config(env), jar["__Host-yt"] || ""))) return json({ error: "signin" }, 401);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Bad activity." }, 400);
  return json((await store(env, "PUT", body, url.searchParams.has("restore") ? "?restore" : "")).doc);
}

// Which thumbnails are saved (GET), and save some more (POST).
async function thumbs(req, url, env, jar) {
  if (!env.ACTIVITY) return json({ error: "Storage is not set up." }, 503);
  if (req.method !== "POST") return json(await storedIds(env));
  if (req.headers.get("Origin") !== url.origin) return json({ error: "Blocked." }, 403);
  const body = await req.json().catch(() => null);
  if (!Array.isArray(body?.videos)) return json({ error: "Bad list." }, 400);
  // Costs 1 quota unit per batch, and only when a saved link no longer works (private videos).
  const fresh = async (ids) => {
    const keys = await config(env), refresh = await unseal(keys, jar["__Host-yt"] || "");
    const auth = refresh && await google({ grant_type: "refresh_token", refresh_token: refresh }, keys);
    if (!auth) return null;
    const found = await youtube("videos", { part: "snippet", id: ids.join(",") }, auth.access_token);
    return Object.fromEntries(found.items.map((v) => [v.id, v.snippet.thumbnails?.medium?.url]));
  };
  return json({ stored: await keepThumbs(env, body.videos, fresh) });
}

// Channel name and picture, kept in KV so every device shows them. No tokens go in it.
async function channel(env, jar) {
  const stored = await env.CONFIG?.get("channel") || "null";
  const refresh = await unseal(env, jar["__Host-yt"] || "");
  if (refresh) try {
    const auth = await google({ grant_type: "refresh_token", refresh_token: refresh }, env);
    const s = auth && (await youtube("channels", { part: "snippet", mine: "true" }, auth.access_token)).items?.[0]?.snippet;
    if (s) {
      const found = JSON.stringify({ title: s.title || "", avatar: s.thumbnails?.medium?.url || s.thumbnails?.default?.url || "" });
      if (found !== stored) await env.CONFIG?.put("channel", found);
      return json(JSON.parse(found));
    }
  } catch {} // keep the saved copy
  return json(JSON.parse(stored));
}

// Google keys saved on /settings are stored in KV, encrypted with APP_PASSWORD.
async function config(env) {
  const stored = await env.CONFIG?.get("google");
  if (stored) {
    const text = await unseal({ ...env, GOOGLE_CLIENT_SECRET: "config" }, stored);
    if (text) return { ...env, ...JSON.parse(text) };
  }
  return env;
}
async function settings(req, url, env, jar) {
  if (req.method === "POST") {
    if (req.headers.get("Origin") !== url.origin) return json({ error: "Blocked." }, 403);
    const body = await req.json().catch(() => ({}));
    if (body.remove) { await env.CONFIG.delete("google"); return json({ ok: true }); }
    const id = String(body.id || "").trim(), secret = String(body.secret || "").trim();
    if (!id.endsWith(".apps.googleusercontent.com") || !secret)
      return json({ error: "Enter a Client ID ending in .apps.googleusercontent.com and its secret." }, 400);
    await env.CONFIG.put("google", await seal({ ...env, GOOGLE_CLIENT_SECRET: "config" },
      JSON.stringify({ GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret })));
    return json({ ok: true });
  }
  const c = await config(env);
  return json({ id: c.GOOGLE_CLIENT_ID || "", saved: !!(c.GOOGLE_CLIENT_ID && c.GOOGLE_CLIENT_SECRET),
    connected: !!(await unseal(c, jar["__Host-yt"] || "")), redirect: `${url.origin}/auth/callback` });
}

// What a session cookie signs. Sessions from before the first "sign out all devices" stay valid until then.
async function session(env, exp) {
  const epoch = env.ACTIVITY ? (await store(env, "GET", null, "epoch")).epoch : 0;
  return sign(env, `s:${exp}${epoch ? `:${epoch}` : ""}`);
}

async function handle(req, env) {
  const url = new URL(req.url), path = url.pathname, jar = cookies(req), now = Math.floor(Date.now() / 1000);
  if (["/icon.svg", "/icon.png", "/icon-192.png", "/icon-maskable-512.png", "/style.css"].includes(path)) return env.ASSETS.fetch(req);
  if (!env.APP_PASSWORD) return loginPage("Locked. Add the APP_PASSWORD secret in Cloudflare, then reload.", 503);

  if (path === "/login" && req.method === "POST") {
    const ip = req.headers.get("CF-Connecting-IP") || "local";
    if (env.LOGIN_LIMIT && !(await env.LOGIN_LIMIT.limit({ key: ip })).success)
      return loginPage("Too many tries. Wait a minute.", 429);
    const given = String((await req.formData()).get("password") || "");
    if (await sign(env, `pw:${given}`) !== await sign(env, `pw:${env.APP_PASSWORD}`)) return loginPage("Wrong password.", 401);
    const exp = now + 30 * DAY;
    return redirect("/", cookie("session", `${exp}.${await session(env, exp)}`, 30 * DAY));
  }
  const [exp, mac] = (jar["__Host-session"] || "").split(".");
  if (!(Number(exp) > now && mac === await session(env, exp)))
    return path.startsWith("/api/") ? json({ error: "locked" }, 401) : loginPage();

  if (path === "/logout") {
    // Only this site's own Lock button: a link or a form on another site cannot lock you out.
    if (req.method !== "POST") return redirect("/");
    if (req.headers.get("Origin") !== url.origin) return json({ error: "Blocked." }, 403);
    return redirect("/", cookie("session", "", 0));
  }
  // Ends the sessions on every device. The Google cookie is left alone, so YouTube stays connected.
  if (path === "/logout-all" && req.method === "POST") {
    if (req.headers.get("Origin") !== url.origin) return json({ error: "Blocked." }, 403);
    if (!env.ACTIVITY) return json({ error: "Storage is not set up." }, 503);
    await store(env, "POST", null, "epoch");
    return redirect("/", cookie("session", "", 0));
  }
  if (path === "/admin") return redirect("/settings");
  if (path === "/api/settings" || path === "/api/admin") return settings(req, url, env, jar);
  if (path === "/api/library") return library(req, url, env, jar);
  if (path === "/api/activity") return activity(req, url, env, jar);
  if (path === "/api/shorts") return shortKinds(url);
  if (path.startsWith("/thumb/")) return serveThumb(env, path.slice(7));
  if (path === "/api/thumbs") return thumbs(req, url, env, jar);
  if (path.startsWith("/auth/") || path.startsWith("/api/")) {
    env = await config(env);
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET)
      return path.startsWith("/auth/") ? redirect("/settings") : json({ error: "setup" }, 503);
    const callback = `${url.origin}/auth/callback`;
    if (path === "/auth/start") {
      const state = b64(crypto.getRandomValues(new Uint8Array(16)));
      return redirect(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callback, response_type: "code", scope: SCOPE,
        access_type: "offline", prompt: "consent select_account", state })}`, cookie("state", state, 600));
    }
    if (path === "/auth/callback") {
      const state = url.searchParams.get("state"), code = url.searchParams.get("code");
      if (!state || state !== jar["__Host-state"] || !code) return redirect("/?signin=failed");
      const got = await google({ grant_type: "authorization_code", code, redirect_uri: callback }, env);
      if (!got?.refresh_token) return redirect("/?signin=failed");
      return redirect("/", cookie("yt", await seal(env, got.refresh_token), 180 * DAY), cookie("state", "", 0));
    }
    if (path === "/auth/signout" && req.method === "POST") {
      // Only disconnects YouTube. The saved list, thumbnails and activity stay.
      return redirect("/", cookie("yt", "", 0));
    }
    if (path === "/api/channel") return channel(env, jar);
    if (path === "/api/videos" || path === "/api/lengths" || path === "/api/video" || path === "/api/playlists" || path === "/api/sizes" || path === "/api/views") {
      const refresh = await unseal(env, jar["__Host-yt"] || "");
      if (!refresh) return json({ error: "signin" }, 401);
      try {
        const auth = await google({ grant_type: "refresh_token", refresh_token: refresh }, env);
        if (!auth) return json({ error: "signin" }, 401);
        return await ({ "/api/videos": videoPage, "/api/lengths": videoLengths, "/api/video": videoDetails, "/api/playlists": channelPlaylists, "/api/sizes": videoSizes, "/api/views": videoViews })[path](url, auth.access_token);
      }
      catch (e) { return json({ error: e.message }, 502); }
    }
    return new Response("Not found", { status: 404 });
  }
  return env.ASSETS.fetch(req);
}

export default {
  async fetch(req, env) {
    const res = await handle(req, env), out = new Response(res.body, res);
    out.headers.set("X-Frame-Options", "DENY");
    out.headers.set("X-Content-Type-Options", "nosniff");
    out.headers.set("Referrer-Policy", "strict-origin-when-cross-origin"); // YouTube's player refuses to start without a referrer
    out.headers.set("Content-Security-Policy", "default-src 'self'; script-src 'self' https://www.youtube.com; img-src 'self' https://*.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; frame-src https://www.youtube.com https://www.youtube-nocookie.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    out.headers.set("Strict-Transport-Security", "max-age=31536000");
    return out;
  },
};
