import test from "node:test";
import assert from "node:assert/strict";
import { resumeAt, fraction, step } from "../public/player.js";

test("resume skips videos barely started or nearly finished", () => {
  assert.equal(resumeAt([120.7, 600]), 120);
  for (const entry of [undefined, [5, 600], [590, 600]]) assert.equal(resumeAt(entry), 0);
  assert.equal(fraction([300, 600]), 0.5);
});
test("playlist steps stop at both ends", () => {
  assert.equal(step(["a", "b"], "a", 1), "b");
  assert.equal(step(["a", "b"], "a", -1), "");
  assert.equal(step(["a", "b"], "b", 1), "");
});
