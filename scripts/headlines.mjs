// Daily headline samples per search, for the topic flag (scripts/topics.mjs).
// Google News gives up to 100 headlines per search per calendar day (a sample across the day).
// Stored in data/state/headlines_<slug>.json as { query, days: { "YYYY-MM-DD": [{t, o}] } }.
// The baseline uses only days that are fully over everywhere (up to 2 days ago), so it never overlaps "today".
import fs from "node:fs";
import path from "node:path";
import { slug, parseItems } from "./news_counts.mjs";
import { HOME, newsEdition } from "./watchlist.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const STATE = path.join(HOME, "data/state");
export const HISTORY_DAYS = 28, KEEP_DAYS = 40;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const historyFile = q => path.join(STATE, `headlines_${slug(q)}.json`);

// the days the baseline should have, oldest first (pure)
export function wantedDays(nowMs, n = HISTORY_DAYS) {
  const last = addDays(new Date(nowMs).toISOString().slice(0, 10), -2);
  return Array.from({ length: n }, (_, i) => addDays(last, i - n + 1));
}

async function fetchDay(query, day) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}+after:${day}+before:${addDays(day, 1)}&${newsEdition()}`;
  for (const wait of [60, 180, null]) {
    const res = await fetch(url);
    if (res.ok) return parseItems(await res.text()).map(i => ({ t: i.title, o: i.outlet }));
    if (res.status !== 429 || wait === null) throw new Error(`HTTP ${res.status}`);
    await sleep(wait * 1000);
  }
}

// download any missing baseline days (slow pace: about 8 s per day; first time ~4 min per search)
// quick: (the morning run) only fetch a few missing recent days; a long first download is left to `node scripts/headlines.mjs`
export async function fillHistory(query, { nowMs = Date.now(), log = console.error, quick = false } = {}) {
  fs.mkdirSync(STATE, { recursive: true });
  const f = historyFile(query);
  const h = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { query, source: "Google News RSS search, one day at a time (max 100 per day)", days: {} };
  const missing = wantedDays(nowMs).filter(d => !h.days[d]);
  if (quick && missing.length > 3) {
    log(`"${query}": past headlines not downloaded yet (topic flag still learning). Run: node "${new URL(import.meta.url).pathname}"`);
    return h; // no write: a download running in the background owns the file
  }
  if (missing.length > 3) log(`"${query}": downloading ${missing.length} days of past headlines (about ${Math.ceil(missing.length * 8 / 60)} min, first time only)`);
  for (const d of missing) {
    try { h.days[d] = await fetchDay(query, d); fs.writeFileSync(f, JSON.stringify(h)); }
    catch (e) { log(`"${query}" ${d}: ${e.message} (left as a gap)`); }
    await sleep(8000);
  }
  const oldest = addDays(new Date(nowMs).toISOString().slice(0, 10), -KEEP_DAYS);
  for (const d of Object.keys(h.days)) if (d < oldest) delete h.days[d];
  fs.writeFileSync(f, JSON.stringify(h));
  return h;
}

// the baseline days for a given moment, oldest first (pure)
export function baselineDays(h, nowMs) {
  return wantedDays(nowMs).filter(d => h.days[d]).map(d => h.days[d]);
}

if (process.argv[1] && process.argv[1].endsWith("headlines.mjs")) {
  // node scripts/headlines.mjs   -> fills history for every item's main search (use after setup)
  const { loadWatchlist } = await import("./watchlist.mjs");
  for (const i of loadWatchlist().items) {
    const q = (i.news_queries || [])[0]; if (!q) continue;
    const h = await fillHistory(q);
    console.log(`${i.name}: ${Object.keys(h.days).length} days of headlines for "${q}"`);
  }
}
