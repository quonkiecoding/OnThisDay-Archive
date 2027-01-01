import test from "node:test";
import assert from "node:assert/strict";
import { seconds } from "../public/player.js";

test("description timestamps become seconds", () => {
  assert.equal(seconds("1:23"), 83);
  assert.equal(seconds("1:02:03"), 3723);
});
