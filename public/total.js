// Optional sidebar counter: the length of all your uploads added up. Off unless turned on in Settings.
// The number is worked out once per video sync and kept on this device until the next one.
export const TOTAL_ON_KEY = "onthisday.total.on", TOTAL_KEY = "onthisday.total.v1";

export const totalOf = (library) => ({
  syncedAt: library.syncedAt,
  seconds: library.videos.reduce((sum, v) => sum + (v.length || 0), 0),
  count: library.videos.length,
  unknown: library.videos.filter((v) => !v.length).length,
});

// A new total only for a newer or different finished sync. syncedAt 0 is a sync that stopped half way.
export const nextTotal = (kept, library) =>
  library?.syncedAt && library.syncedAt !== kept?.syncedAt ? totalOf(library) : kept || null;

const number = (n) => n.toLocaleString("en-GB");
export function totalText({ seconds, count, unknown, syncedAt }) {
  const hours = Math.floor(seconds / 3600), minutes = Math.floor(seconds / 60) % 60;
  return {
    time: `${hours ? `${number(hours)} h ` : ""}${minutes} min`,
    short: hours ? `${number(hours)}h` : `${minutes}m`,
    detail: `${number(count)} video${count === 1 ? "" : "s"}${seconds >= 86400 ? `, ${(seconds / 86400).toFixed(1)} days nonstop` : ""}`,
    missing: unknown ? `${number(unknown)} without a length yet` : "",
    synced: `As of sync on ${new Date(syncedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`,
  };
}

// Optional upload size under the total. sizes: { id: [bytes of the uploaded file, or 0, "hd" | "sd"] }.
export const SIZE_ON_KEY = "onthisday.size.on", SIZES_KEY = "onthisday.sizes.v1";
// Typical upload bytes per second: about 8 Mbit/s for HD (1080p30), 2.5 Mbit/s for SD.
const RATE = { hd: 1e6, sd: 312500 };
export function sizeText(videos, sizes) {
  const real = [];
  let bytes = 0, realBytes = 0, realRate = 0;
  // Real file sizes, where there are any, correct the typical rates for this channel.
  for (const v of videos) {
    const [size, quality] = sizes[v.id] || [];
    if (size && v.length) { realBytes += size; realRate += v.length * RATE[quality || "hd"]; }
  }
  const scale = realRate ? realBytes / realRate : 1;
  for (const v of videos) {
    const [size, quality] = sizes[v.id] || [];
    if (size) { bytes += size; real.push({ title: v.title, size }); }
    else bytes += (v.length || 0) * RATE[quality || "hd"] * scale;
  }
  const gb = bytes / 1e9;
  return {
    size: `${real.length === videos.length ? "" : "≈ "}${gb.toLocaleString("en-GB", { maximumFractionDigits: gb < 10 ? 1 : 0 })} GB`,
    counts: [`${real.length.toLocaleString("en-GB")} with real file size`,
      `${(videos.length - real.length).toLocaleString("en-GB")} estimated`],
    real,
  };
}
