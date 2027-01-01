// One SQLite-backed Durable Object holds the activity. It handles one change at a time, so close writes
// cannot overwrite each other. It also remembers when the data was last deleted by signing out.
import { empty, merge } from "../public/merge.js";

const CHUNK = 400000; // characters; at most 1.2 MB as UTF-8

export class ActivityStore {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql; this.env = env;
    this.sql.exec("CREATE TABLE IF NOT EXISTS state (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
  }
  // Saved thumbnails, one per row. A row without data is a video that had no picture at that time.
  async thumbs(req, url) {
    this.sql.exec("CREATE TABLE IF NOT EXISTS thumbs (id TEXT PRIMARY KEY, type TEXT, data BLOB, at INTEGER NOT NULL)");
    const id = url.searchParams.get("id");
    if (req.method === "PUT") {
      const data = await req.arrayBuffer();
      this.sql.exec("INSERT OR REPLACE INTO thumbs (id, type, data, at) VALUES (?, ?, ?, ?)",
        id, req.headers.get("Content-Type"), data.byteLength ? data : null, Date.now());
    } else if (id) {
      const row = this.sql.exec("SELECT type, data FROM thumbs WHERE id = ? AND data IS NOT NULL", id).toArray()[0];
      return row ? new Response(row.data, { headers: { "Content-Type": row.type } }) : new Response(null, { status: 404 });
    }
    const rows = this.sql.exec("SELECT id FROM thumbs WHERE data IS NOT NULL OR at > ?", Date.now() - 86400000).toArray();
    return Response.json({ ids: rows.map((r) => r.id) });
  }
  get(k) { const row = this.sql.exec("SELECT v FROM state WHERE k = ?", k).toArray()[0]; return row ? JSON.parse(row.v) : null; }
  set(k, v) { this.sql.exec("INSERT INTO state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, JSON.stringify(v)); }
  // The video list, in pieces because one row holds at most 2 MB. `rev` goes up with every change.
  text() { return Array.from({ length: this.get("chunks") || 0 }, (_, i) => this.get(`lib:${i}`)).join(""); }
  keep(text) {
    this.sql.exec("DELETE FROM state WHERE k LIKE 'lib:%'");
    let chunks = 0;
    for (let at = 0; at < text.length;) {
      let end = Math.min(text.length, at + CHUNK);
      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--; // never split a character in two
      this.set(`lib:${chunks++}`, text.slice(at, end));
      at = end;
    }
    this.set("chunks", chunks);
  }
  async library(req) {
    // First use: take the list that was saved in KV.
    if (this.get("rev") === null) {
      const old = await this.env.CONFIG.get("library");
      if (this.get("rev") === null) { if (old) this.keep(old); this.set("rev", old ? 1 : 0); }
    }
    // Nothing below awaits between comparing and writing, so two saves cannot both pass.
    const body = req.method === "PUT" ? await req.json() : null;
    const since = this.get("since") || 0;
    if (body) {
      if (since && body.since !== since) return Response.json({ error: "deleted" });
      if (body.base !== this.get("rev")) return Response.json({ error: "stale" });
      this.keep(body.text);
      this.set("rev", body.base + 1);
      return Response.json({ rev: body.base + 1 });
    }
    return Response.json({ text: this.text(), rev: this.get("rev"), since });
  }
  async fetch(req) {
    if (new URL(req.url).pathname === "/library") return this.library(req);
    if (new URL(req.url).pathname === "/thumbs") return this.thumbs(req, new URL(req.url));
    // The session number: raising it ends every session. Read before anything that could fail.
    if (new URL(req.url).pathname === "/epoch") {
      let epoch = this.get("epoch") || 0;
      if (req.method === "POST") this.set("epoch", ++epoch);
      return Response.json({ epoch });
    }
    // First use: copy what was saved in KV. The KV copy stays until sign-out. A failed read is tried again next time.
    if (!this.get("doc")) {
      const old = JSON.parse(await this.env.CONFIG.get("activity") || "null");
      if (!this.get("doc")) this.set("doc", merge(old, empty()));
    }
    // Nothing below awaits between reading and writing, apart from the request body read first.
    const body = req.method === "PUT" ? await req.json() : null;
    const restore = new URL(req.url).searchParams.has("restore");
    let doc = this.get("doc"), since = this.get("since") || 0;
    if (req.method === "DELETE") { since = Date.now(); doc = empty(); this.set("since", since); this.set("doc", doc);
      this.keep(""); this.set("rev", (this.get("rev") || 0) + 1); }
    if (body) {
      if (restore && since) for (const list of Object.values(body)) {
        Object.values(list || {}).filter((e) => e?.[0] <= since && e[1]).sort((a, b) => a[0] - b[0])
          .forEach((e, i) => { e[0] = since + i + 1; });
      }
      // Changes made before the data was deleted are refused.
      for (const list of Object.values(body)) for (const [id, entry] of Object.entries(list || {})) if (!(entry?.[0] > since)) delete list[id];
      const next = merge(doc, body);
      if (JSON.stringify(next) !== JSON.stringify(doc)) this.set("doc", doc = next);
    }
    return Response.json({ doc, since });
  }
}
