// One place that loads the user's watchlist. watchlist.json is personal (not in git);
// watchlist.example.json shows the format.
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export const WATCHLIST = path.join(ROOT, "watchlist.json");
export function loadWatchlist(file = WATCHLIST) {
  if (!fs.existsSync(file)) throw new Error('No watchlist yet. Ask Claude: "set up my watchlist" (or copy watchlist.example.json to watchlist.json).');
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
