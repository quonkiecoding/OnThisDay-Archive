import { test } from "node:test";
import assert from "node:assert/strict";
import { summarise } from "../scripts/report.mjs";
import { itemsFor } from "../public/testlab-items.js";

test("a report lists failures, unchecked items and whether devices agree", () => {
  const report = (hash) => ({ device: "phone", name: "P", createdAt: "2026-12-25", env: {}, auto: [], player: [], sync: { server: { hash } },
    manual: [{ id: "offline", status: "fail", note: "blank page" }, { id: "theme", status: "unanswered", note: "" }] });
  const text = summarise([report("a"), report("b")]);
  assert.match(text, /FAIL offline: blank page/);
  assert.match(text, /Not checked: theme/);
  assert.match(text, /differs/);
});

test("PC and phone each get their own checks, with unique ids", () => {
  for (const device of ["pc", "phone"]) { const ids = itemsFor(device).map((i) => i[0]); assert.equal(new Set(ids).size, ids.length); }
  assert.ok(itemsFor("phone").some((i) => i[0] === "offline") && !itemsFor("pc").some((i) => i[0] === "offline"));
});
