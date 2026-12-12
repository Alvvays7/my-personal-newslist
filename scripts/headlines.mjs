// Daily headline samples per search, for the topic flag (scripts/topics.mjs).
// Google News gives up to 100 headlines per search per calendar day (a sample across the day).
// Stored in data/state/headlines_<slug>.json as { query, days: { "YYYY-MM-DD": [{t, o}] } }.
// The baseline uses only days that are fully over everywhere (up to 2 days ago), so it never overlaps "today".
import fs from "node:fs";
import path from "node:path";
import { slug, parseItems, searchQuery, isNotNews } from "./news_counts.mjs";
import { HOME, newsEdition } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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

// one calendar day of a search, full stories (also used by the news catch-up after days away)
export async function fetchDayItems(query, day) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery(query))}+after:${day}+before:${addDays(day, 1)}&${newsEdition()}`;
  for (const wait of [60, 180, null]) {
    const res = await fetch(url);
    if (res.ok) return parseItems(await res.text());
    if (res.status !== 429 || wait === null) throw new Error(`HTTP ${res.status}`);
    await sleep(wait * 1000);
  }
}
async function fetchDay(query, day) {
  return (await fetchDayItems(query, day)).map(i => ({ t: i.title, o: i.outlet }));
}

// save without losing days another run wrote meanwhile (a background download and the morning run can overlap)
function saveMerged(f, h, oldest) {
  let disk = {};
  try { disk = JSON.parse(fs.readFileSync(f, "utf8")).days || {}; } catch {}
  h.days = { ...disk, ...h.days };
  if (oldest) for (const d of Object.keys(h.days)) if (d < oldest) delete h.days[d];
  fs.writeFileSync(f, JSON.stringify(h));
}

export const QUICK_DAYS = 3;
// download missing baseline days (slow pace: about 8 s per day; all at once ~4 min per search)
// quick (the morning run): only the newest QUICK_DAYS missing days, so the flag catches up over a few mornings
// even if the full download (`node scripts/headlines.mjs`) never runs
export async function fillHistory(query, { nowMs = Date.now(), log = console.error, quick = false, pause = 8000, maxDays = QUICK_DAYS } = {}) {
  fs.mkdirSync(STATE, { recursive: true });
  const f = historyFile(query);
  const h = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { query, source: "Google News RSS search, one day at a time (max 100 per day)", days: {} };
  const missing = wantedDays(nowMs).filter(d => !h.days[d]).reverse(); // newest first
  // the full download from setup saves after every day: if it touched this file in the last 3 minutes it is still
  // running, so the morning run leaves this search to it (two downloads at once risk Google blocking both)
  const age = fs.existsSync(f) ? nowMs - fs.statSync(f).mtimeMs : Infinity; // a few seconds "in the future" = clock rounding
  const busy = quick && age > -5000 && age < 180e3;
  const todo = busy ? [] : quick ? missing.slice(0, maxDays) : missing;
  if (busy && missing.length) log(`"${query}": past headlines are downloading in the background (topic flag still learning)`);
  else if (quick && missing.length > todo.length) log(`"${query}": topic flag still learning (${missing.length} past days missing, ${todo.length} downloaded now)`);
  if (!quick && missing.length > 3) log(`"${query}": downloading ${missing.length} days of past headlines (about ${Math.ceil(missing.length * pause / 60000)} min, first time only)`);
  for (const [k, d] of todo.entries()) {
    try { h.days[d] = await fetchDay(query, d); saveMerged(f, h); }
    catch (e) { log(`"${query}" ${d}: ${e.message} (left as a gap)`); }
    if (k < todo.length - 1) await sleep(pause);
  }
  saveMerged(f, h, addDays(new Date(nowMs).toISOString().slice(0, 10), -KEEP_DAYS));
  return h;
}

// the baseline days for a given moment, oldest first (pure)
export function baselineDays(h, nowMs) {
  // drop not-news pages from days saved before that filter existed, so old and new days are judged alike
  return wantedDays(nowMs).filter(d => h.days[d]).map(d => h.days[d].filter(x => !isNotNews(x.t)));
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
