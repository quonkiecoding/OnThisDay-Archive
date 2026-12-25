import { test } from "node:test";
import assert from "node:assert/strict";
import { videoIndex } from "../public/lookup.js";

test("the list wins over playlists, and replaced lists are indexed again", () => {
  assert.equal(videoIndex()("missing", [], undefined), undefined);
  const find = videoIndex(), own = [{ id: "a", title: "own" }], lists = [{ videos: [{ id: "a", title: "copy" }, { id: "b" }] }];
  assert.equal(find("a", own, lists).title, "own");
  assert.equal(find("b", own, lists).id, "b");
  assert.equal(find("a", [], lists).title, "copy");
  assert.equal(find("b", own, undefined), undefined);
});

test("10,000 videos: 10,000 lookups are quick", () => {
  const find = videoIndex(), videos = Array.from({ length: 10000 }, (_, i) => ({ id: `v${i}` }));
  const start = performance.now();
  for (let i = 0; i < 10000; i++) assert.equal(find(`v${i}`, videos, undefined), videos[i]);
  assert.ok(performance.now() - start < 500);
});
