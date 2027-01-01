// Asks the Worker to save every thumbnail it does not have yet, a few at a time. No DOM here.
export const storedThumb = (id) => `/thumb/${encodeURIComponent(id)}`;

let running = false, waiting = null;
export async function storeThumbs(videos, call, stored = () => {}) {
  waiting = videos;
  if (running) return;
  running = true;
  try {
    while (waiting) {
      const list = waiting; waiting = null;
      const have = new Set((await call("/api/thumbs")).ids);
      const missing = [...new Map(list.filter((v) => !have.has(v.id)).map((v) => [v.id, { id: v.id, src: v.thumb }])).values()];
      for (let i = 0; i < missing.length; i += 10) {
        const reply = await call("/api/thumbs", undefined, { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ videos: missing.slice(i, i + 10) }) });
        stored(reply.stored);
      }
    }
  } catch {} // the next visit carries on where this one stopped
  finally { running = false; waiting = null; }
}
