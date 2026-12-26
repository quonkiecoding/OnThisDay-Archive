// Same rules as yt_chrono_archive.py: the date is read from the TITLE only, and never guessed.
// Accepted in titles: YYYY MM DD, YYYY-MM-DD, YYYYMMDD, each optionally followed by a time
// (usually HH-MM-SS, or HHMMSS / HH-MM / HH:MM:SS, as in screen recordings).
const DATE_RE = /(?<![0-9])([0-9]{4})(?:[ _-]([0-9]{2})[ _-]([0-9]{2})|([0-9]{2})([0-9]{2}))(?:[-_ T]?([0-9]{2})[-_.:]?([0-9]{2})(?:[-_.:]?([0-9]{2}))?)?(?![0-9])/g;

export function titleDate(title) {
  const found = new Set();
  for (const [, y, sm, sd, cm, cd, hh, mm, ss] of (title || "").normalize("NFKC").matchAll(DATE_RE)) {
    const m = sm ?? cm, d = sd ?? cd;
    const t = new Date(Date.UTC(2000, m - 1, +d));
    t.setUTCFullYear(+y);
    if (+y === 0 || (hh !== undefined && (+hh > 23 || +mm > 59 || (ss !== undefined && +ss > 59)))
      || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== +d) return ""; // not a real date/time
    found.add(`${y}-${m}-${d}`);
  }
  return found.size === 1 ? [...found][0] : ""; // none, or several different dates
}

// Same month and day in earlier years; 29 February shows on the 28th in non-leap years. today = "YYYY-MM-DD".
export function onThisDay(videos, today) {
  const year = +today.slice(0, 4), days = [today.slice(5)];
  if (days[0] === "02-28" && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1) days.push("02-29");
  return videos.filter((v) => v.date && +v.date.slice(0, 4) < year && days.includes(v.date.slice(5)));
}

// Search / date-chip input: accepts European DD-MM-YYYY and US MM-DD-YYYY (and YYYY-MM-DD).
// When both day and month are <= 12, the order chosen in Settings decides (European by default).
// A two-digit year means 20YY.
// This never changes how dates are read from titles (titleDate above stays strict).
export const ORDER_KEY = "onthisday.dateorder";
export function dateOrder() {
  try { return globalThis.localStorage?.getItem(ORDER_KEY) === "mdy" ? "mdy" : "dmy"; } catch { return "dmy"; }
}
export const datePattern = (order = dateOrder()) => order === "mdy" ? "MM-DD-YYYY" : "DD-MM-YYYY";
const pad2 = (n) => String(n).padStart(2, "0");
function realDate(y, m, d) {
  if (!(y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return "";
  const t = new Date(Date.UTC(2000, m - 1, d));
  t.setUTCFullYear(y);
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}` : "";
}
export function parseUserDate(text, order = dateOrder()) {
  const s = String(text ?? "").trim().replace(/[/.]/g, "-").replace(/\s+/g, "-");
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return realDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})-(\d{1,2})-(\d{4}|\d{2})$/.exec(s);
  if (!m) return "";
  const a = +m[1], b = +m[2], y = +m[3] + (m[3].length === 2 ? 2000 : 0);
  // Only one part can be the month when the other is > 12; otherwise the chosen order wins.
  const monthFirst = order === "mdy" ? a <= 12 : b > 12 && a <= 12;
  const day = monthFirst ? b : a, month = monthFirst ? a : b;
  return realDate(y, month, day);
}
export function formatUserDate(iso, order = dateOrder()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? (order === "mdy" ? `${m[2]}-${m[3]}-${m[1]}` : `${m[3]}-${m[2]}-${m[1]}`) : "";
}

export function seconds(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || "");
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}

// A day and month with no year ("24-12") as "12-24", in the chosen order.
export function parseDayMonth(text, order = dateOrder()) {
  const m = /^(\d{1,2})[-/.](\d{1,2})$/.exec(String(text).trim());
  return m ? parseUserDate(`${m[1]}-${m[2]}-2000`, order).slice(5) : "";
}

// Search: every word must match, in any order. A typed date must equal the video's date, and a month
// name ("December", "dec") also matches videos dated in that month.
const MONTH_NAMES = "january february march april may june july august september october november december".split(" ");
export function matchVideo(v, query, typos = false) {
  const raw = String(query ?? "").trim();
  const whole = parseUserDate(raw);
  if (whole) return v.date === whole;
  const text = `${v.title} ${v.date || ""}`.toLowerCase();
  const tokens = raw.toLowerCase().split(/\s+/).filter(Boolean);
  const dates = tokens.map((t) => parseUserDate(t)).filter(Boolean);
  if (dates.length && !dates.includes(v.date)) return false;
  return tokens.filter((t) => !parseUserDate(t)).every((word) => {
    // Day and month: that day in any year, or the same text in the title outside its date.
    const day = parseDayMonth(word);
    if (day) return v.date?.slice(5) === day || v.title.toLowerCase().replace(DATE_RE, " ").includes(word);
    const month = MONTH_NAMES.findIndex((m) => m === word || m.slice(0, 3) === word) + 1;
    return text.includes(word) || (typos && misspelt(word, text)) || (month > 0 && +(v.date || "").slice(5, 7) === month);
  });
}

// One letter wrong, missing, extra or swapped. Only for words of four or more, and never for numbers.
function oneEdit(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (x, y) => a.slice(i + x) === b.slice(i + y);
  return rest(1, 1) || rest(1, 0) || rest(0, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2));
}
const misspelt = (word, text) => word.length >= 4 && !/\d/.test(word)
  && text.split(/[^\p{L}\p{N}]+/u).some((w) => oneEdit(word, w) || oneEdit(word, w.slice(0, word.length)));
// Exact matches, or close ones when there are none.
export function search(list, query) {
  const exact = list.filter((v) => matchVideo(v, query));
  if (exact.length) return { list: exact, close: false };
  const close = list.filter((v) => matchVideo(v, query, true));
  return { list: close, close: close.length > 0 };
}

// For an empty OnThisDay: earlier years' videos within a few days of today, else from the same month.
export function nearbyDays(videos, today, span = 3) {
  const day = (d) => Date.UTC(2000, +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  const earlier = videos.filter((v) => v.date && v.date.slice(0, 4) < today.slice(0, 4));
  const close = earlier.filter((v) => { const gap = Math.abs(day(v.date) - day(today)); return Math.min(gap, 366 - gap) <= span; });
  if (close.length) return { list: close, label: `within ${span} days of today` };
  return { list: earlier.filter((v) => v.date.slice(5, 7) === today.slice(5, 7)), label: "from this month" };
}
