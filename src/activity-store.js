// One SQLite-backed Durable Object holds the activity. It handles one change at a time, so close writes
// cannot overwrite each other. It also remembers when the data was last deleted by signing out.
import { empty, merge } from "../public/merge.js";

export class ActivityStore {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql; this.env = env;
    this.sql.exec("CREATE TABLE IF NOT EXISTS state (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
  }
  get(k) { const row = this.sql.exec("SELECT v FROM state WHERE k = ?", k).toArray()[0]; return row ? JSON.parse(row.v) : null; }
  set(k, v) { this.sql.exec("INSERT INTO state (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, JSON.stringify(v)); }
  async fetch(req) {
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
    if (req.method === "DELETE") { since = Date.now(); doc = empty(); this.set("since", since); this.set("doc", doc); }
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
