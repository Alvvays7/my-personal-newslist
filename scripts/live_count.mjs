// Live news counter. Run every 30 minutes (step 6 schedules it).
// Usage: node scripts/live_count.mjs            (all searches in watchlist.json)
//        node scripts/live_count.mjs --no-fetch (recompute status from saved state only)
//
// Each run, per search: broad searches ask for the LAST HOUR (stays under the 100 cap even for "oil price"),
// themes ask for the LAST 24 HOURS (under the cap by definition, so they work from the first run);
// save every article (deduped), and log the run. Then:
//   rolling 24h count  vs  baseline (median of previous full days, approved spike rule)
// Broad searches (news_queries): baseline only from our own runs -> LEARNING for the first 7 full days.
// Themes: baseline from downloaded history (data/news_counts/<slug>.json) until our own runs replace it.
// Writes data/state/live_status.json for the skill.
import fs from "node:fs";
import path from "node:path";
import { slug, parseItems, searchQuery } from "./news_counts.mjs";
import { RULE, baselineAt, judge } from "./spike.mjs";
import { loadWatchlist, HOME, newsEdition } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STATE = path.join(HOME, "data/state");
const CAP = 100, MIN = 60e3, DAY = 864e5, FULL = 0.9;
// one key per article, whatever the title format ("Title - Outlet" or "Title") and whatever characters
// the outlet name has (e.g. "Crude Oil Prices Today | OilPrice.com"): letters and digits only, so nothing is counted twice
const alnum = s => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export const articleKey = (title, outlet) => {
  const t = outlet && title.endsWith(" - " + outlet) ? title.slice(0, -(outlet.length + 3)) : title;
  return alnum(t) + alnum(outlet);
};
// bring saved articles to the current key (keeps the earliest time seen). Safe to run many times.
export function normalizeArticles(state) {
  const out = {};
  for (const [k, t] of Object.entries(state.articles)) {
    // old keys were "title|outlet", and titles or outlets can contain "|" too: prefer the split where the title
    // ends with " - <outlet>" (the old suffix), else the last "|"
    let key = k;
    if (k.includes("|")) {
      const cuts = [...k.matchAll(/\|/g)].map(m => m.index);
      const i = cuts.find(c => { const o = k.slice(c + 1); return o && k.slice(0, c).endsWith(" - " + o); }) ?? cuts[cuts.length - 1];
      key = articleKey(k.slice(0, i), k.slice(i + 1));
    }
    if (!out[key] || t < out[key]) out[key] = t;
  }
  state.articles = out;
  return state;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");

// ---------- coverage: which minutes did our runs cover? (a run covers the hour before it) ----------
export function coveredShare(runs, from, to) {
  const ivs = runs.map(r => [Date.parse(r.at) - (r.window_h || 1) * 60 * MIN, Date.parse(r.at)])
    .map(([a, b]) => [Math.max(a, from), Math.min(b, to)]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let total = 0, end = from;
  for (const [a, b] of ivs) { if (b <= end) continue; total += b - Math.max(a, end); end = b; }
  return total / (to - from);
}

// ---------- daily counts from saved live state ----------
export function liveDays(state, nowMs) {
  if (!state.runs.length) return [];
  const first = Date.parse(state.runs[0].at.slice(0, 10) + "T00:00:00Z");
  const today = Date.parse(iso(nowMs).slice(0, 10) + "T00:00:00Z");
  const days = [];
  for (let t = first; t < today; t += DAY) {           // full past days only
    const date = iso(t).slice(0, 10);
    const cov = coveredShare(state.runs, t, t + DAY);
    const count = Object.values(state.articles).filter(p => p.slice(0, 10) === date).length;
    const capped = state.runs.some(r => r.capped && Date.parse(r.at) > t && Date.parse(r.at) - (r.window_h || 1) * 60 * MIN < t + DAY);
    days.push(cov >= FULL ? { date, count, capped, coverage: +cov.toFixed(2) } : { date, gap: true, coverage: +cov.toFixed(2) });
  }
  return days;
}

// ---------- status for one search ----------
export function status(state, historyDays, nowMs, rule = RULE) {
  const own = liveDays(state, nowMs);
  // themes: downloaded history first, our own full days replace it date by date
  const byDate = new Map((historyDays || []).map(d => [d.date, d]));
  for (const d of own) if (!d.gap || !byDate.has(d.date)) byDate.set(d.date, d);
  const today = iso(nowMs).slice(0, 10);
  const days = [...byDate.values()].filter(d => d.date < today).sort((a, b) => a.date < b.date ? -1 : 1);
  const b = baselineAt(days, days.length, rule);
  const from = nowMs - DAY, cov = coveredShare(state.runs, from, nowMs);
  const count = Object.values(state.articles).filter(p => { const t = Date.parse(p); return t > from && t <= nowMs; }).length;
  const capped = state.runs.some(r => r.capped && Date.parse(r.at) > from);
  const base = { query: state.query, at: iso(nowMs), last24h: count, coverage_24h: +cov.toFixed(2),
    baseline: b && b.baseline, baseline_days: b ? b.days : days.filter(d => !d.gap).length,
    baseline_from: historyDays ? "downloaded history + own runs" : "own runs only" };
  if (cov < FULL) return { ...base, status: "NO_DATA", why: "Our runs covered less than 90% of the last 24 hours." };
  return { ...base, ...judge(count, capped, b, rule) };
}

// ---------- readable stories for the feed page (data/state/feed.json) ----------
// The counts above keep only keys; the feed needs title, outlet, link and time. Kept for FEED_DAYS days.
export const FEED_DAYS = 7;
export function addToFeed(fetched, s, at, file = path.join(STATE, "feed.json"), nowMs = Date.now()) {
  const feed = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : { source: "Google News RSS search", stories: {} };
  for (const it of fetched) {
    const k = articleKey(it.title, it.outlet);
    const st = feed.stories[k] ??= { title: it.title, outlet: it.outlet, url: it.url, published: it.published.replace(/\.\d+Z$/, "Z"), first_seen: at, matches: [] };
    if (!st.matches.some(m => m.item === s.item && m.query === s.query)) st.matches.push({ item: s.item, query: s.query });
  }
  for (const [k, st] of Object.entries(feed.stories)) if (nowMs - Date.parse(st.published) > FEED_DAYS * DAY) delete feed.stories[k];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(feed) + "\n");
}

// ---------- fetch one hour ----------
// broad searches: last 1 hour (stays under the cap). themes: last 24 hours (a theme is under the cap per day by definition),
// so a theme has a full 24h count from its very first run.
export async function fetchWindow(query, hours) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery(query))}+when:${hours === 24 ? "1d" : "1h"}&${newsEdition()}`;
  for (const wait of [60, 180, null]) {
    const res = await fetch(url);
    if (res.ok) return parseItems(await res.text());
    if (res.status !== 429 || wait === null) throw new Error(`HTTP ${res.status} for "${query}"`);
    await sleep(wait * 1000);
  }
}

// One live run over every search in the watchlist. Returns one status per search,
// plus the articles fetched this run (themes ask for 24h, so these double as headlines).
export async function runLive(wl, { fetchNews = true, log = console.log } = {}) {
  const searches = wl.items.flatMap(i => [
    ...(i.news_queries || []).map(q => ({ item: i.id, query: q, kind: "broad" })),
    ...(i.themes || []).map(q => ({ item: i.id, query: q, kind: "theme" }))]);
  fs.mkdirSync(STATE, { recursive: true });
  const out = [];
  for (const s of searches) {
    const file = path.join(STATE, `live_${slug(s.query)}.json`);
    const state = fs.existsSync(file) ? normalizeArticles(JSON.parse(fs.readFileSync(file, "utf8")))
      : { query: s.query, source: "Google News RSS search", articles: {}, runs: [] };
    let fetched = [], fetchError = null;
    if (fetchNews) {
      try {
        const window_h = s.kind === "theme" ? 24 : 1;
        fetched = await fetchWindow(s.query, window_h);
        const at = iso(Date.now());
        for (const it of fetched) state.articles[articleKey(it.title, it.outlet)] ??= it.published.replace(/\.\d+Z$/, "Z");
        state.runs.push({ at, window_h, returned: fetched.length, capped: fetched.length >= CAP });
        fs.writeFileSync(file, JSON.stringify(state) + "\n");
        addToFeed(fetched, s, at);
      } catch (e) { fetchError = e.message; log(`fetch failed: ${e.message} (this run is NOT counted as covered)`); }
      await sleep(8000);
    }
    const hf = path.join(HOME, "data/news_counts", `${slug(s.query)}.json`);
    const hj = s.kind === "theme" && fs.existsSync(hf) ? JSON.parse(fs.readFileSync(hf, "utf8")) : null;
    const hist = hj ? hj.days.filter(d => d.date !== hj.partial_day) : null; // the day it was downloaded was incomplete
    const st = { item: s.item, kind: s.kind, ...status(state, hist, Date.now()), fetch_error: fetchError };
    out.push({ ...st, fetched });
    log(`${s.item.padEnd(5)} ${s.kind.padEnd(5)} "${s.query}": ${st.status}  last24h=${st.last24h} coverage=${st.coverage_24h} baseline=${st.baseline ?? "-"} (${st.baseline_days} days, ${st.baseline_from})`);
  }
  fs.writeFileSync(path.join(STATE, "live_status.json"),
    JSON.stringify({ generated_at: iso(Date.now()), rule: RULE, searches: out.map(({ fetched, ...r }) => r) }, null, 2) + "\n");
  return out;
}

if (process.argv[1] && process.argv[1].endsWith("live_count.mjs")) {
  const wl = loadWatchlist();
  await runLive(wl, { fetchNews: !process.argv.includes("--no-fetch") });
}
