// Videos by ID. The index is rebuilt only when the list or the playlists are replaced. The first copy of an ID wins.
export function videoIndex() {
  let videos, playlists, own = new Map(), other = new Map();
  return (id, list, lists) => {
    if (list !== videos) { videos = list; own = byId(list); }
    if (lists !== playlists) { playlists = lists; other = byId((lists || []).flatMap((p) => p.videos)); }
    return own.get(id) || other.get(id);
  };
}
const byId = (list) => {
  const map = new Map();
  for (const v of list) if (!map.has(v.id)) map.set(v.id, v);
  return map;
};
