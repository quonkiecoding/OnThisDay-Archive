import test from "node:test";
import assert from "node:assert/strict";
import { titleDate, onThisDay, seconds, parseUserDate, formatUserDate } from "../public/dates.js";

test("title dates are never guessed", () => {
  assert.equal(titleDate("2024 02 29 party"), "2024-02-29");
  for (const bad of ["2023 02 29", "no date", "2020 01 01 and 2021 01 01", "2024-02-30", "2024 13 01", "2024031525"]) assert.equal(titleDate(bad), "");
});

test("separated, timestamped and compact screen-recording formats", () => {
  for (const [title, date] of [
    ["2024-02-29", "2024-02-29"],
    ["2024-03-15-14-22-09", "2024-03-15"],
    ["2024-03-15 14-22-09", "2024-03-15"],
    ["2024-03-15_14:22:09", "2024-03-15"],
    ["2024 03 15 14-22-09", "2024-03-15"],
    ["2024-03-15-142209", "2024-03-15"],
    ["20240315", "2024-03-15"],
    ["20240315_142209 screen recording", "2024-03-15"],
    ["20240315-14-22-09", "2024-03-15"],
    ["20240315142209", "2024-03-15"],
    ["2024-03-15 Part 2", "2024-03-15"],
  ]) assert.equal(titleDate(title), date, title);
  assert.equal(titleDate("2024-03-15-25-00-00"), ""); // impossible time
  assert.equal(titleDate("202403151422099"), ""); // trailing digits: no partial guess
});

test("on this day, including leap day", () => {
  const v = ["2024-02-29", "2024-02-28", "2026-02-28"].map((date) => ({ date }));
  assert.equal(onThisDay(v, "2026-02-28").length, 2);
  assert.equal(onThisDay(v, "2028-02-28").length, 2);
  assert.equal(seconds("PT1H2M3S"), 3723);
});

test("typed date search accepts DD-MM-YYYY and MM-DD-YYYY with European default", () => {
  // DD-MM-YYYY and MM-DD-YYYY both accepted when one side is clearly the month.
  for (const [input, iso] of [
    ["24-12-2024", "2024-12-24"],
    ["12-24-2024", "2024-12-24"],
    ["31-01-2025", "2025-01-31"],
    ["01-31-2025", "2025-01-31"],
    ["15/03/2024", "2024-03-15"],
    ["2024-03-15", "2024-03-15"],
    ["29-02-2024", "2024-02-29"],
  ]) assert.equal(parseUserDate(input), iso, input);
  // Ambiguous day/month follows European DD-MM-YYYY.
  assert.equal(parseUserDate("04-05-2024"), "2024-05-04");
  assert.equal(parseUserDate("12-11-2024"), "2024-11-12");
  for (const bad of ["", "not a date", "2023-02-29", "32-01-2024", "01-32-2024", "00-12-2024", "12-24-2", "24-12-20245"])
    assert.equal(parseUserDate(bad), "", bad);
  assert.equal(formatUserDate("2024-12-24"), "24-12-2024");
});

test("search matches words in any order and month names", async () => {
  const { matchVideo } = await import("../public/dates.js");
  const v = { title: "Christmas clip", date: "2023-12-24" };
  for (const q of ["clip christmas", "December 2023", "dec clip", "24-12-2023"]) assert.ok(matchVideo(v, q), q);
  for (const q of ["november", "clip 2022", "25-12-2023"]) assert.ok(!matchVideo(v, q), q);
});
test("nearby days wrap around New Year and fall back to the month", async () => {
  const { nearbyDays } = await import("../public/dates.js");
  const list = [{ date: "2024-12-31" }, { date: "2024-01-20" }];
  assert.deepEqual(nearbyDays(list, "2026-01-02").list, [list[0]]);
  assert.deepEqual(nearbyDays(list, "2026-01-10").list, [list[1]]);
});

test("American order decides ambiguous dates, and two-digit years work", async () => {
  const { parseUserDate, formatUserDate } = await import("../public/dates.js");
  assert.equal(parseUserDate("04-05-24", "mdy"), "2024-04-05");
  assert.equal(parseUserDate("04-05-24", "dmy"), "2024-05-04");
  assert.equal(parseUserDate("24-12-2024", "mdy"), "2024-12-24");
  assert.equal(formatUserDate("2024-12-24", "mdy"), "12-24-2024");
});

test("a day and month without a year finds that day in every year", async () => {
  const { matchVideo, parseDayMonth } = await import("../public/dates.js");
  assert.equal(parseDayMonth("05/04", "dmy"), "04-05");
  assert.equal(parseDayMonth("05/04", "mdy"), "05-04");
  assert.equal(parseDayMonth("31-04", "dmy"), "");
  for (const year of ["2019", "2023"]) assert.ok(matchVideo({ title: `${year} 12 24 clip`, date: `${year}-12-24` }, "24-12"), year);
  assert.ok(!matchVideo({ title: "2024-05-04 clip", date: "2024-05-04" }, "05-04"));
});
