// Where things live. Code: ROOT (this folder, or the installed plugin; replaced on update).
// Personal files: HOME = $RECEIPTS_HOME or ~/.receipts (watchlist.json, delivery.json, data/). Never in git, kept on update.
// watchlist.example.json (in ROOT) shows the format.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export const HOME = path.resolve(process.env.RECEIPTS_HOME || path.join(os.homedir(), ".receipts"));
export const WATCHLIST = path.join(HOME, "watchlist.json");
export function loadWatchlist(file = WATCHLIST) {
  if (!fs.existsSync(file)) throw new Error(`No watchlist yet in ${HOME}. Ask Claude: "set up my watchlist".`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}
