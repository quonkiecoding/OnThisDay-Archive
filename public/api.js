// Calls the Worker. Errors carry the Worker's short code ("locked", "setup", "signin") or a readable sentence.
export async function api(path, params, options) {
  let res;
  try { res = await fetch(params ? `${path}?${new URLSearchParams(params)}` : path, options); }
  catch { throw new Error("No connection. Check your network."); }
  const data = await res.json().catch(() => undefined);
  if (!res.ok) throw new Error(data?.error || `The server returned error ${res.status}.`);
  if (data === undefined) throw new Error("The server sent a reply that could not be read.");
  return data;
}
