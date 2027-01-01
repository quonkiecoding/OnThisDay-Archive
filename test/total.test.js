import test from "node:test";
import assert from "node:assert/strict";
import { nextTotal, totalText } from "../public/total.js";

const library = (syncedAt, ...lengths) => ({ syncedAt, videos: lengths.map((length) => ({ length })) });

test("the total changes only with a finished video sync", () => {
  const first = nextTotal(null, library(1, 3600, 90, 0));
  assert.deepEqual(first, { syncedAt: 1, seconds: 3690, count: 3, unknown: 1 });
  assert.equal(nextTotal(first, library(1, 9999)), first);
  assert.equal(nextTotal(first, library(0, 9999)), first);
  assert.equal(nextTotal(first, null), first);
  assert.equal(nextTotal(first, library(2, 60)).seconds, 60);
});

test("the total reads as hours and minutes", () => {
  const text = totalText({ seconds: 90060, count: 2, unknown: 0, syncedAt: 1 });
  assert.equal(text.time, "25 h 1 min");
  assert.equal(text.detail, "2 videos, 1.0 days nonstop");
  assert.equal(text.missing, "");
});

test("upload size: real sizes where known, the rest estimated", async () => {
  const { sizeText } = await import("../public/total.js");
  const videos = [{ id: "a", length: 1000 }, { id: "b", length: 1000 }];
  assert.equal(sizeText(videos, {}).size, "≈ 2 GB");
  assert.equal(sizeText(videos, { a: [2e9, "hd"] }).size, "≈ 4 GB");
  assert.equal(sizeText(videos, { a: [2e9, "hd"], b: [1e9, "hd"] }).size, "3 GB");
});
