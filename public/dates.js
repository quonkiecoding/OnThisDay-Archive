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
// When both day and month are <= 12 the date is ambiguous, so European DD-MM-YYYY is the default.
// This never changes how dates are read from titles (titleDate above stays strict).
const pad2 = (n) => String(n).padStart(2, "0");
function realDate(y, m, d) {
  if (!(y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return "";
  const t = new Date(Date.UTC(2000, m - 1, d));
  t.setUTCFullYear(y);
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${String(y).padStart(4, "0")}-${pad2(m)}-${pad2(d)}` : "";
}
export function parseUserDate(text) {
  const s = String(text ?? "").trim().replace(/[/.]/g, "-").replace(/\s+/g, "-");
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return realDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})-(\d{1,2})-(\d{4})$/.exec(s);
  if (!m) return "";
  const a = +m[1], b = +m[2], y = +m[3];
  // Only one part can be the month when the other is > 12; otherwise DD-MM (European) wins.
  const monthFirst = b > 12 && a <= 12;
  const day = monthFirst ? b : a, month = monthFirst ? a : b;
  return realDate(y, month, day);
}
export function formatUserDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}

export function seconds(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || "");
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}

// Search: every word must match, in any order. A typed date must equal the video's date, and a month
// name ("December", "dec") also matches videos dated in that month.
const MONTH_NAMES = "january february march april may june july august september october november december".split(" ");
export function matchVideo(v, query) {
  const raw = String(query ?? "").trim();
  const whole = parseUserDate(raw);
  if (whole) return v.date === whole;
  const text = `${v.title} ${v.date || ""}`.toLowerCase();
  const tokens = raw.toLowerCase().split(/\s+/).filter(Boolean);
  const dates = tokens.map(parseUserDate).filter(Boolean);
  if (dates.length && !dates.includes(v.date)) return false;
  return tokens.filter((t) => !parseUserDate(t)).every((word) => {
    const month = MONTH_NAMES.findIndex((m) => m === word || m.slice(0, 3) === word) + 1;
    return text.includes(word) || (month > 0 && +(v.date || "").slice(5, 7) === month);
  });
}

// For an empty OnThisDay: earlier years' videos within a few days of today, else from the same month.
export function nearbyDays(videos, today, span = 3) {
  const day = (d) => Date.UTC(2000, +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  const earlier = videos.filter((v) => v.date && v.date.slice(0, 4) < today.slice(0, 4));
  const close = earlier.filter((v) => { const gap = Math.abs(day(v.date) - day(today)); return Math.min(gap, 366 - gap) <= span; });
  if (close.length) return { list: close, label: `within ${span} days of today` };
  return { list: earlier.filter((v) => v.date.slice(5, 7) === today.slice(5, 7)), label: "from this month" };
}
