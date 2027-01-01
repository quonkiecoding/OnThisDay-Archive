// Reads device test reports: `npm run report` (every .json in reports/) or `npm run report file.json …`.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export function summarise(reports) {
  const out = [];
  for (const r of reports) {
    out.push(`## ${r.device}: ${r.name || "unnamed"} (${r.createdAt})`, `${r.env.width}x${r.env.height} ${r.env.userAgent}`);
    const all = [...r.auto, ...r.player, ...r.manual];
    for (const c of all) if (c.status === "fail" || c.note) out.push(`- ${c.status.toUpperCase()} ${c.id}: ${[c.detail, c.note].filter(Boolean).join(" | ")}${c.expected ? ` (expected: ${c.expected})` : ""}`);
    const open = r.manual.filter((c) => c.status === "unanswered" || c.status === "skip").map((c) => c.id);
    if (open.length) out.push(`- Not checked: ${open.join(", ")}`);
    if (!r.auto.length) out.push("- Automatic checks were not run.");
  }
  const hashes = reports.filter((r) => r.sync).map((r) => r.sync.server.hash);
  if (hashes.length > 1) out.push(new Set(hashes).size === 1 ? "Server activity is the same in every report."
    : "Server activity differs between reports. It may have changed between runs: rerun the checks close together.");
  return out.join("\n");
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const files = process.argv.slice(2).length ? process.argv.slice(2)
    : existsSync("reports") ? readdirSync("reports").filter((f) => f.endsWith(".json")).map((f) => `reports/${f}`) : [];
  const reports = files.map((f) => JSON.parse(readFileSync(f, "utf8"))).filter((r) => r.app === "onthisday-testlab");
  console.log(reports.length ? summarise(reports) : "No reports found. Put the downloaded files in reports/.");
}
