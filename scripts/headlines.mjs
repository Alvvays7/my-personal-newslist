// Daily headline samples per search, for the topic flag (scripts/topics.mjs).
// Google News gives up to 100 headlines per search per calendar day (a sample across the day).
// Stored in data/state/headlines_<slug>.json as { query, days: { "YYYY-MM-DD": [{t, o}] } }.
// The baseline uses only days that are fully over everywhere (up to 2 days ago), so it never overlaps "today".
import fs from "node:fs";
import path from "node:path";
import { slug, parseItems, searchQuery, isNotNews } from "./news_counts.mjs";
import { HOME, newsEdition } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { TOPIC_RULE } from "./topics.mjs";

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
// the full download (setup) marks each search it is working on: "<file>.downloading" = {pid, at}, refreshed every day
// it saves and removed at the end. The morning run leaves a search alone only while that marker is fresh and its
// process is alive (a file just touched by an earlier morning run is not a download).
export const markerFile = f => f + ".downloading";
export function downloadBusy(f, nowMs = Date.now()) {
  const m = markerFile(f);
  if (!fs.existsSync(m)) return false;
  try {
    const { pid, at } = JSON.parse(fs.readFileSync(m, "utf8"));
    if (!(nowMs - at < 180e3)) return false;
    try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
  } catch { return false; }
}
// the morning run fetches a few past days only when that gets the topic flag working today (enough days); with
// fewer it would make the user wait for nothing, so it fetches none and the background download does them (pure)
export function quickDays(h, nowMs, maxDays = QUICK_DAYS) {
  const days = wantedDays(nowMs), have = days.filter(d => h.days[d]).length, missing = days.length - have;
  const n = Math.min(maxDays, missing);
  return have + n >= TOPIC_RULE.MIN_BASE_DAYS ? n : 0;
}
// start the full download in the background (detached: it carries on after the news is shown). Not when one is
// already running for any of these searches. NEWSLIST_NO_BACKGROUND=1 turns it off (tests).
export function startBackground(queries, nowMs = Date.now()) {
  if (process.env.NEWSLIST_NO_BACKGROUND === "1") return false;
  if (queries.some(q => downloadBusy(historyFile(q), nowMs))) return false;
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], { detached: true, stdio: "ignore", windowsHide: true, env: process.env });
  child.unref();
  return true;
}
// download missing baseline days (slow pace: about 8 s per day; all at once ~4 min per search)
// quick (the morning run): only the newest QUICK_DAYS missing days, so the flag catches up over a few mornings
// even if the full download (`node scripts/headlines.mjs`) never runs
export async function fillHistory(query, { nowMs = Date.now(), log = console.error, quick = false, pause = 8000, maxDays = QUICK_DAYS } = {}) {
  fs.mkdirSync(STATE, { recursive: true });
  const f = historyFile(query);
  const h = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : { query, source: "Google News RSS search, one day at a time (max 100 per day)", days: {} };
  const missing = wantedDays(nowMs).filter(d => !h.days[d]).reverse(); // newest first
  // while the full download from setup works on this search, the morning run leaves it alone (two downloads at
  // once risk Google blocking both)
  const busy = quick && downloadBusy(f, nowMs);
  const mark = () => { if (!quick) fs.writeFileSync(markerFile(f), JSON.stringify({ pid: process.pid, at: Date.now() })); };
  const todo = busy ? [] : quick ? missing.slice(0, quickDays(h, nowMs, maxDays)) : missing;
  if (busy && missing.length) log(`"${query}": past headlines are downloading in the background (topic flag still learning)`);
  else if (quick && missing.length > todo.length) log(`"${query}": topic flag still learning (${missing.length} past days missing, ${todo.length} downloaded now${todo.length ? "" : "; the rest download in the background"})`);
  if (!quick && missing.length > 3) log(`"${query}": downloading ${missing.length} days of past headlines (about ${Math.ceil(missing.length * pause / 60000)} min, first time only)`);
  try {
    for (const [k, d] of todo.entries()) {
      mark();
      try { h.days[d] = await fetchDay(query, d); saveMerged(f, h); }
      catch (e) { log(`"${query}" ${d}: ${e.message} (left as a gap)`); }
      if (k < todo.length - 1) await sleep(pause);
    }
  } finally { if (!quick) fs.rmSync(markerFile(f), { force: true }); }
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
