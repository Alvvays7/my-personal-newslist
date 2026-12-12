// Where things live. Code: ROOT (this folder, or the installed plugin; replaced on update).
// Personal files: HOME = $NEWSLIST_HOME or ~/.my-personal-newslist (watchlist.json, delivery.json, data/). Never in git, kept on update.
// watchlist.example.json (in ROOT) shows the format.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const HOME = path.resolve(process.env.NEWSLIST_HOME || path.join(os.homedir(), ".my-personal-newslist"));
export const WATCHLIST = path.join(HOME, "watchlist.json");
export function loadWatchlist(file = WATCHLIST) {
  if (!fs.existsSync(file)) throw new Error(`No watchlist yet in ${HOME}. Ask Claude: "set up my watchlist".`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

// Google News edition: the user's news country (watchlist "news_country", 2 letters, default US) and language
// ("news_language", 2 letters, default en; e.g. hi, zh, ja, ar, es, fr, de, pt: all tested live 2026-12-12).
// Changes which outlets and languages Google returns, not what is true.
export function newsEdition(file = WATCHLIST) {
  let c = "US", l = "en";
  try { const w = JSON.parse(fs.readFileSync(file, "utf8")); if (/^[A-Z]{2}$/.test(w.news_country || "")) c = w.news_country; if (/^[a-z]{2}$/.test(w.news_language || "")) l = w.news_language; } catch {}
  if (/^[A-Z]{2}$/.test(process.env.NEWSLIST_NEWS_COUNTRY || "")) c = process.env.NEWSLIST_NEWS_COUNTRY; // setup's "news --country" check
  if (/^[a-z]{2}$/.test(process.env.NEWSLIST_NEWS_LANGUAGE || "")) l = process.env.NEWSLIST_NEWS_LANGUAGE; // setup's "news --language" check
  return `hl=${l}-${c}&gl=${c}&ceid=${c}:${l}`;
}
