// The 30-minute check. Code only: counts news for every search and decides if there is a NEW spike.
// Usage: node scripts/watch.mjs
// Last line of output is either
//   NO_ALERT
//   ALERT <item ids, comma-separated>
// A spike on the same search is alerted at most once per 24 hours (data/state/alerted.json).
import fs from "node:fs";
import path from "node:path";
import { runLive } from "./live_count.mjs";
import { buildFeed } from "./feed.mjs";
import { loadWatchlist, HOME } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const AF = path.join(HOME, "data/state/alerted.json");
const wl = loadWatchlist();
const res = await runLive(wl);
const alerted = fs.existsSync(AF) ? JSON.parse(fs.readFileSync(AF, "utf8")) : {};
const now = Date.now();
const fresh = res.filter(s => s.status === "SPIKE" && !(alerted[s.query] && now - Date.parse(alerted[s.query]) < 864e5));
for (const s of fresh) alerted[s.query] = new Date(now).toISOString();
fs.writeFileSync(AF, JSON.stringify(alerted, null, 2) + "\n");
buildFeed(); // refresh data/feed.html with the stories this check saved
const failed = res.filter(s => s.fetch_error).length;
if (failed) console.log(`note: ${failed} search(es) failed this run; they are not counted as covered.`);
console.log(fresh.length ? `ALERT ${[...new Set(fresh.map(s => s.item))].join(",")}` : "NO_ALERT");
