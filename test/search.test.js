import { test } from "node:test";
import assert from "node:assert/strict";
import { matchVideo, search } from "../public/dates.js";

const videos = [{ title: "Summer holidays", date: "2019-07-01" }, { title: "Winter walk 2020", date: "2020-01-02" }];
test("a small typo finds close matches, but only when nothing matches exactly", () => {
  for (const typo of ["holidys", "holidayz", "hloidays", "sumer"]) {
    assert.equal(matchVideo(videos[0], typo), false, typo);
    assert.deepEqual(search(videos, typo), { list: [videos[0]], close: true }, typo);
  }
  assert.deepEqual(search(videos, "walk"), { list: [videos[1]], close: false });
});
test("short words, numbers and very different words are not guessed", () => {
  for (const text of ["wlk", "2021", "holxdxys", "summer 2020"]) assert.deepEqual(search(videos, text).list, [], text);
});
