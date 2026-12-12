// Step A of the skill: collect everything with CODE (no number is typed by Claude).
// Usage: node scripts/collect.mjs [--headlines 3]
// Writes data/runs/<UTC time>/briefing.json (+ raw/ with every download). News checks are left as NOT CHECKED:
// Claude fills them in afterwards (see .claude/skills/receipts/EXTRAS.md), then apply_checks.mjs validates and render.mjs renders.
import fs from "node:fs";
import path from "node:path";
import * as src from "./sources.mjs";
import { runLive, fetchWindow } from "./live_count.mjs";
import { slug } from "./news_counts.mjs";
import { historyBlock, onOrBefore } from "./history.mjs";
import { loadWatchlist, HOME } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEEP_RUNS = 10;
const nHead = +(process.argv[process.argv.indexOf("--headlines") + 1] || 3) || 3;
const iso = src.iso, now = Date.now(), today = iso(now).slice(0, 10);
const pct = (a, b) => +((b / a - 1) * 100).toFixed(2);
const minus = (date, { y = 0, d = 0 }) => { const t = new Date(date + "T00:00:00Z"); t.setUTCFullYear(t.getUTCFullYear() - y); t.setUTCDate(t.getUTCDate() - d); return t.toISOString().slice(0, 10); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const runId = iso(now).replace(/[-:]/g, "").slice(0, 13) + "Z";
const runDir = path.join(HOME, "data/runs", runId), rawDir = path.join(runDir, "raw");
fs.mkdirSync(rawDir, { recursive: true });
const wlAll = loadWatchlist();
// --items btc,wti : only these items (used for spike alerts, so only the spiking item is fact-checked)
const only = process.argv.includes("--items") ? process.argv[process.argv.indexOf("--items") + 1].split(",") : null;
const wl = only ? { ...wlAll, items: wlAll.items.filter(i => only.includes(i.id)) } : wlAll;
if (!wl.items.length) { console.error("no matching items in watchlist.json"); process.exit(1); }
const errors = [];
const series = {};
const seriesData = {}; // key -> [{date,value}] (kept in memory for moves/history)

function move(label, key, from, to) {
  if (!from || !to || from.date === to.date) return null;
  return { label, series: key, from: { date: from.date, value: from.value }, to: { date: to.date, value: to.value },
    change_pct: pct(from.value, to.value), computed: true };
}
const last = s => s[s.length - 1];
async function safe(what, fn) { try { return await fn(); } catch (e) { errors.push(`${what}: ${e.message}`); console.error(`FAILED ${what}: ${e.message}`); return null; } }

// ---------- 1. news levels (spike detector), also fetches theme headlines ----------
console.log("== news levels");
const live = await runLive(wl);
// snapshot the news state used for these numbers, so verify.mjs can recompute them later
const snapDir = path.join(rawDir, "news"); fs.mkdirSync(snapDir, { recursive: true });
for (const s of live) for (const f of [path.join(HOME, "data/state", `live_${slug(s.query)}.json`), path.join(HOME, "data/news_counts", `${slug(s.query)}.json`)])
  if (fs.existsSync(f)) fs.copyFileSync(f, path.join(snapDir, (f.includes("news_counts") ? "counts_" : "") + path.basename(f)));

// ---------- 2. prices ----------
console.log("== prices");
const cgIds = wl.items.filter(i => i.price && i.price.source === "coingecko").map(i => i.price.id);
const cg = cgIds.length ? await safe("CoinGecko prices", () => src.coingeckoPrices(cgIds, rawDir)) : null;

const items = [];
for (const it of wl.items) {
  const out = { id: it.id, name: it.name, kind: it.kind, latest: null, moves: [], news: [], news_level: [], spike: null, notes: [] };
  const p = it.price || {};
  let daily = null, dailyKey = null; // the daily series used for history

  if (p.source === "coingecko" && cg && cg.prices[p.id]) {
    const c = cg.prices[p.id], key = `coingecko:${p.id}`;
    series[key] = { name: `${it.name} price, USD`, source: "CoinGecko", id: p.id, url: `https://www.coingecko.com/en/coins/${p.id}`,
      retrieved: cg.retrieved, raw: cg.raw, unit: "USD", frequency: "live",
      measures: `Average ${it.name} price across many exchanges.`, does_not_measure: "The exact price on any single exchange." };
    out.latest = { value: c.usd, date: iso(c.last_updated_at * 1000), series: key };
    out.moves.push({ label: "24 hours", series: key, from: null, to: { date: out.latest.date, value: c.usd },
      change_pct: +c.usd_24h_change.toFixed(2), computed: false });
    const h = await safe(`CoinGecko history ${p.id}`, () => src.coingeckoHistory(p.id, rawDir));
    if (h) {
      const hk = `coingecko:${p.id}:365d`;
      series[hk] = { name: `${it.name} price, USD, daily, last 365 days`, source: "CoinGecko", id: p.id,
        url: `https://www.coingecko.com/en/coins/${p.id}`, retrieved: h.retrieved, raw: h.raw, unit: "USD", frequency: "daily",
        measures: `Daily ${it.name} price across exchanges.`, does_not_measure: "Anything older than 365 days (free plan limit)." };
      seriesData[hk] = h.series; daily = h.series; dailyKey = hk;
      const e = last(h.series);
      out.moves.push(move("7 days", hk, onOrBefore(h.series, minus(e.date, { d: 7 })), e));
      // the free download is 365 days, which can start a day after "exactly 1 year ago": use its first point, dates are shown
      const y1 = onOrBefore(h.series, minus(e.date, { y: 1 })) || h.series[0];
      out.moves.push(move(y1.date === minus(e.date, { y: 1 }) ? "1 year" : "About 1 year (whole free download)", hk, y1, e));
      out.moves = out.moves.filter(Boolean);
    }
    await sleep(2500); // CoinGecko free tier is rate limited
  } else if (p.source === "yahoo") {
    const y = await safe(`Yahoo ${p.id}`, () => src.yahoo(p.id, rawDir));
    if (y) {
      const key = `yahoo:${p.id}`;
      series[key] = { name: `${y.name} (${p.id}), daily, ${y.currency}`, source: "Yahoo Finance (unofficial endpoint)", id: p.id,
        url: `https://finance.yahoo.com/quote/${p.id}/history`, retrieved: y.retrieved, raw: y.raw, unit: y.currency, frequency: "daily",
        measures: `${y.name} share price on ${y.exchange}, adjusted for splits.`,
        does_not_measure: "Dividends (this is not total return). The newest point is a live price if the market is open." };
      seriesData[key] = y.series; daily = y.series; dailyKey = key;
      const e = last(y.series);
      out.latest = { value: e.value, date: e.date, series: key };
      for (const m of [move("1 day", key, y.series[y.series.length - 2], e), move("1 year", key, onOrBefore(y.series, minus(e.date, { y: 1 })), e),
        move(`Since ${y.series[0].date.slice(0, 4)} (10-year download)`, key, y.series[0], e)]) if (m) out.moves.push(m);
      if (y.marketOpen) out.notes.push("The market was open when this was collected: the latest price is live, not a closing price.");
    }
  } else if (p.source === "fred") {
    const f = await safe(`FRED ${p.id}`, () => src.fred(p.id, rawDir));
    if (f) {
      const key = `fred:${p.id}`, k = src.KNOWN[key] || {};
      series[key] = { name: k.name || p.id, source: "FRED", id: p.id, url: `https://fred.stlouisfed.org/series/${p.id}`,
        retrieved: f.retrieved, raw: f.raw, unit: k.unit || "see source", frequency: "see source",
        measures: k.measures || "Not described here yet: read the definition on the source page before trusting a check.",
        does_not_measure: k.does_not_measure || "Unknown: check the source page." };
      seriesData[key] = f.series; daily = f.series; dailyKey = key;
      const e = last(f.series);
      out.latest = { value: e.value, date: e.date, series: key };
      for (const m of [move("1 day", key, f.series[f.series.length - 2], e), move("1 year", key, onOrBefore(f.series, minus(e.date, { y: 1 })), e),
        move(`Since ${f.series[0].date.slice(0, 4)} (full series)`, key, f.series[0], e)]) if (m) out.moves.push(m);
      if (e.date < minus(today, { d: 3 })) out.notes.push(`Latest data point is from ${e.date}: this series lags.`);
    }
  }
  if (it.history && it.history.source === "fred") {
    const f = await safe(`FRED ${it.history.id}`, () => src.fred(it.history.id, rawDir));
    if (f) {
      const key = `fred:${it.history.id}`, k = src.KNOWN[key] || {};
      series[key] = { name: k.name || it.history.id, source: "FRED", id: it.history.id, url: `https://fred.stlouisfed.org/series/${it.history.id}`,
        retrieved: f.retrieved, raw: f.raw, unit: k.unit || "see source", frequency: "daily",
        measures: k.measures || "See source page.", does_not_measure: k.does_not_measure || "See source page." };
      seriesData[key] = f.series; daily = f.series; dailyKey = key; // longest history wins
      const m = move(`Since ${f.series[0].date.slice(0, 4)} (full series)`, key, f.series[0], last(f.series));
      if (m) out.moves.push(m);
      out.notes.push(`The long-range move uses ${series[key].name}, which ends on ${last(f.series).date}.`);
    }
  }
  if (!out.latest) out.notes.push("No price could be collected this run (see errors).");

  // ---------- 3. news level + spike ----------
  for (const s of live.filter(s => s.item === it.id)) {
    const { fetched, item, ...lvl } = s;
    out.news_level.push(lvl);
    if (s.status === "SPIKE" && !out.spike) {
      const cf = path.join(HOME, "data/news_counts", `${slug(s.query)}.json`);
      const countsFile = s.kind === "theme" && fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, "utf8")) : null;
      out.spike = { query: s.query, kind: s.kind, last24h: s.last24h, baseline: s.baseline, ratio: s.ratio,
        history: daily ? historyBlock({ query: s.query, countsFile, priceKey: dailyKey, price: daily, today })
          : { query: s.query, cases: [], note: "No daily price series for this item, so no history." } };
    }
  }

  // ---------- 4. headlines: spiking search first, then broad searches (last 24h) ----------
  const seen = new Set(), add = (arr, query) => { for (const n of arr) {
    const k = n.title.toLowerCase().slice(0, 60); if (seen.has(k) || out.news.length >= nHead + (out.spike ? 2 : 0)) continue; seen.add(k);
    out.news.push({ title: n.title, outlet: n.outlet, url: n.url, published: n.published.replace(/\.\d+Z$/, "Z"), query,
      check: { label: "NOT CHECKED", why: "", checked_against: [] } }); } };
  if (out.spike) add(live.find(s => s.item === it.id && s.query === out.spike.query).fetched, out.spike.query);
  for (const q of it.news_queries || []) {
    const fetched = await safe(`news "${q}"`, () => fetchWindow(q, 24));
    if (fetched) { fs.writeFileSync(path.join(rawDir, `news_${slug(q)}.json`), JSON.stringify(fetched, null, 1)); add(fetched, q); }
    await sleep(8000);
  }
  items.push(out);
  console.log(`${it.id}: price ${out.latest ? out.latest.value : "-"}, ${out.moves.length} moves, ${out.news.length} headlines${out.spike ? ", SPIKE" : ""}`);
}

const briefing = { mode: items.some(i => i.spike) ? "alert" : "briefing", version: 2, run: runId, generated_at: iso(now),
  watchlist: wl.items.map(i => i.id), errors, series, items };
const file = path.join(runDir, "briefing.json");
fs.writeFileSync(file, JSON.stringify(briefing, null, 2) + "\n");

// keep only the last KEEP_RUNS runs (raw downloads are big)
const runs = fs.readdirSync(path.join(HOME, "data/runs")).sort();
for (const r of runs.slice(0, Math.max(0, runs.length - KEEP_RUNS))) fs.rmSync(path.join(HOME, "data/runs", r), { recursive: true });

console.log(`\nwrote ${file}  mode=${briefing.mode}  errors=${errors.length}`);
