// A Durable Object namespace backed by Node's SQLite, for tests.
import { DatabaseSync } from "node:sqlite";
import { ActivityStore } from "../src/activity-store.js";
export function fakeStore(env) {
  const db = new DatabaseSync(":memory:");
  const sql = { exec: (q, ...args) => { const rows = db.prepare(q).all(...args.map((a) => a instanceof ArrayBuffer ? new Uint8Array(a) : a)); return { toArray: () => rows }; } };
  const object = new ActivityStore({ storage: { sql } }, env);
  return { idFromName: (n) => n, get: () => ({ fetch: (url, init) => object.fetch(new Request(url, init)) }) };
}
