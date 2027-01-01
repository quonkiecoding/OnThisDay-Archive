import test from "node:test";
import assert from "node:assert/strict";
import { makeBackup, readBackup } from "../public/backup.js";

test("export holds no tokens, and import is validated", () => {
  const library = { token: "secret", playlists: [{ id: "PL1", title: "A", token: "secret", videos: [{ id: "v1", title: "t", thumb: "javascript:x" }, { id: "bad id" }] }] };
  const file = JSON.stringify(makeBackup(library, { w: { v1: [1, 1] }, token: "secret" }));
  assert.ok(!file.includes("secret") && !file.includes("javascript:") && !file.includes("bad id"));
  assert.deepEqual(readBackup(file), JSON.parse(file));
  assert.throws(() => readBackup("{"), /JSON/);
  assert.throws(() => readBackup("{}"), /not an OnThisDay export/);
});
