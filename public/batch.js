// Long lists are built a batch at a time, as the end of the list comes near.
const BATCH = 60;
let jobs = [];
// Queues one card per item. Nothing is built until mount().
export function queueCards(parent, items, make) {
  for (const item of items) jobs.push(() => parent.append(make(item)));
  return parent;
}
// Builds at least `wanted` cards (so Back can restore its place), then more on scroll.
export function mount(root, wanted = 0) {
  const todo = jobs;
  jobs = [];
  if (!todo.length) return;
  const end = document.createElement("div");
  end.className = "batch-end";
  let done = 0;
  const watcher = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) more(BATCH); }, { rootMargin: "600px" });
  function more(count) {
    for (const job of todo.slice(done, done + count)) job();
    done = Math.min(todo.length, done + count);
    root.dataset.rows = done;
    watcher.unobserve(end);
    if (done < todo.length) { root.append(end); watcher.observe(end); } else end.remove();
  }
  more(Math.max(BATCH, wanted));
}
