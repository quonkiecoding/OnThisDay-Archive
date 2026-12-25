import { test } from "node:test";
import assert from "node:assert/strict";
import { mixed } from "../public/shuffle.js";

test("shuffle keeps every video once, changes the order and leaves the list alone", () => {
  const list = [1, 2, 3, 4, 5];
  const out = mixed(list, () => 0);
  assert.deepEqual([...out].sort(), list);
  assert.notDeepEqual(out, list);
  assert.deepEqual(list, [1, 2, 3, 4, 5]);
});
