// Thumbnails are saved once in their own Durable Object and served from /thumb/<id>.
const ID = /^[A-Za-z0-9_-]{1,64}$/;
export const THUMB_BATCH = 10; // keeps one request within the Worker's limit of 50 outside fetches
const MAX_BYTES = 500000;
const box = (env) => env.ACTIVITY.get(env.ACTIVITY.idFromName("thumbs"));
const address = (id = "") => `https://store/thumbs${id && `?id=${id}`}`;

// Only YouTube's image server, and only this video's own picture.
const ours = (id, src) => typeof src === "string" && /^https:\/\/i\d*\.ytimg\.com\/vi(_webp)?\//.test(src) && src.split("/")[4] === id;
const choices = (id, src) => {
  const url = ours(id, src) ? src : `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
  return url.endsWith("/mqdefault.jpg") ? [url.replace("/mqdefault.", "/hqdefault."), url] : [url];
};
// YouTube answers a missing picture with a grey image and status 404, so only a 200 is kept.
async function download(id, src) {
  for (const url of choices(id, src)) {
    const res = await fetch(url, { redirect: "manual" }).catch(() => null);
    const type = res?.headers.get("Content-Type") || "";
    if (res?.status !== 200 || !type.startsWith("image/")) { await res?.body?.cancel(); continue; }
    const data = await res.arrayBuffer();
    if (data.byteLength && data.byteLength <= MAX_BYTES) return { type, data };
  }
  return null;
}
// An empty save records a miss, so the same video is not asked for again for a day.
const save = (env, id, found) => box(env).fetch(address(id), { method: "PUT",
  ...(found && { body: found.data, headers: { "Content-Type": found.type } }) });
const picture = (body, type) => new Response(body, { headers: { "Content-Type": type,
  "Cache-Control": "private, max-age=31536000, immutable" } });

export async function serveThumb(env, id) {
  const none = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!ID.test(id) || !env.ACTIVITY) return none();
  const kept = await box(env).fetch(address(id));
  if (kept.ok) return picture(kept.body, kept.headers.get("Content-Type"));
  const found = await download(id);
  if (!found) return none();
  await save(env, id, found);
  return picture(found.data, found.type);
}

export const storedIds = async (env) => (await box(env).fetch(address())).json();

// Saves a batch. `fresh(ids)` asks YouTube for new links, only for the ones whose saved link failed.
export async function keepThumbs(env, videos, fresh) {
  const list = videos.filter((v) => ID.test(v?.id)).slice(0, THUMB_BATCH), stored = [], failed = [];
  const keep = async (id, found) => { await save(env, id, found); if (found) stored.push(id); };
  await Promise.all(list.map(async ({ id, src }) => {
    const found = await download(id, src);
    if (found) await keep(id, found); else failed.push(id);
  }));
  const links = failed.length ? await fresh(failed).catch(() => null) : null;
  if (links) await Promise.all(failed.map(async (id) => keep(id, links[id] ? await download(id, links[id]) : null)));
  return stored;
}
