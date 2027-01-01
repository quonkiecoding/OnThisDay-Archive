// Duration categories for regular uploads (never YouTube Shorts detection).
// Length is in seconds (0 = unknown, so it belongs to neither category).
export const SHORT_MAX = 180;   // 3 minutes
export const LONG_MIN = 1200;   // 20 minutes

export const isShort = (v, max = SHORT_MAX) => v.length > 0 && v.length <= max;
export const isLong = (v, min = LONG_MIN) => v.length >= min;

// ArchiveTube Shorts are actual YouTube Shorts: marked only after checking youtube.com/shorts/<id>.
// `short` stays undefined until checked; regular under-3-minute uploads are never Shorts by length alone.
// Shorts are turned off: every upload is a regular video. To bring them back, return `v.short === true`.
export const isYouTubeShort = () => false;
export const needsShortCheck = (v) => typeof v.short !== "boolean" && v.length > 0 && v.length <= SHORT_MAX;

export function durationLabel(seconds) {
  if (seconds >= 3600) return `${seconds / 3600} hour${seconds === 3600 ? "" : "s"}`;
  if (seconds >= 60) return `${seconds / 60} min`;
  return `${seconds} sec`;
}

// YouTube-style age between two "YYYY-MM-DD" days. "" for no date or a date in the future.
export function timeAgo(date, today) {
  if (!date) return "";
  const [y, m, d] = date.split("-").map(Number), [ty, tm, td] = today.split("-").map(Number);
  const days = Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 864e5);
  if (days < 0) return "";
  if (days === 0) return "Today";
  // A month is complete on the same day number, or on the last day of a shorter month.
  const lastDay = td === new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  const months = (ty - y) * 12 + tm - m - (td < d && !lastDay ? 1 : 0);
  const [n, unit] = months >= 12 ? [Math.floor(months / 12), "year"] : months >= 1 ? [months, "month"]
    : days >= 7 ? [Math.floor(days / 7), "week"] : [days, "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

// Search suggestions: the closest titles first (whole, then start, then whole words), newest first within each.
export function rankSuggestions(list, text, dateOf) {
  const q = text.trim().toLowerCase();
  const esc = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const score = (v) => {
    const title = v.title.toLowerCase(), name = title.replace(/^[\d\s._:-]+/, "");
    return title === q || name === q ? 3 : title.startsWith(q) || name.startsWith(q) ? 2
      : new RegExp(`(^|\\W)${esc}(\\W|$)`).test(title) ? 1 : 0;
  };
  return list.map((v) => [score(v), dateOf(v) || "", v]).sort((a, b) => b[0] - a[0] || b[1].localeCompare(a[1])).map((x) => x[2]);
}
