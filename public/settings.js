const $ = (s) => document.querySelector(s);
let toastTimer;
function toast(text) {
  const t = $("#toast");
  t.textContent = text; t.className = "show";
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ""), 4000);
}
async function status() {
  const res = await fetch("/api/settings");
  if (res.status === 401) return location.reload();
  const s = await res.json();
  $("#redirect").textContent = s.redirect;
  $("#id").value = s.id;
  $("#progress").value = s.saved + s.connected;
  $("#state").textContent = s.connected ? "All set. Your videos are ready." : s.saved ? "Keys saved. Now connect YouTube (step 5)." : "Follow the five steps to get started.";
  document.querySelectorAll("details").forEach((d, i) => (d.open = s.connected ? false : s.saved ? i === 4 : i === 0));
}
async function save(body, done) {
  const res = await fetch("/api/settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return toast(data.error || "Could not save. Try again.");
  $("#secret").value = "";
  toast(done);
  status();
}
async function read(file) {
  try {
    const { web } = JSON.parse(await file.text());
    if (!web) return toast("That is not a Web application client. See step 3.");
    $("#id").value = web.client_id; $("#secret").value = web.client_secret;
    toast("File read. Press Save keys.");
  } catch { toast("Could not read that file."); }
}
$("#file").onchange = (e) => e.target.files[0] && read(e.target.files[0]);
$("#drop").ondragover = (e) => e.preventDefault();
$("#drop").ondrop = (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) read(e.dataTransfer.files[0]); };
$("#form").onsubmit = (e) => { e.preventDefault(); save({ id: $("#id").value, secret: $("#secret").value }, "Keys saved."); };
$("#remove").onclick = (e) => {
  if (e.target.dataset.sure) return save({ remove: true }, "Keys removed.");
  e.target.dataset.sure = 1; e.target.textContent = "Tap again to remove";
};
$("#copy").onclick = () => navigator.clipboard.writeText($("#redirect").textContent).then(() => toast("Copied."));
$("#reveal").onclick = (e) => {
  const input = $("#secret"), show = input.type === "password";
  input.type = show ? "text" : "password";
  e.target.textContent = show ? "Hide" : "Show";
  e.target.setAttribute("aria-label", show ? "Hide secret" : "Show secret");
};
status();
