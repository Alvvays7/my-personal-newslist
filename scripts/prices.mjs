// One price line per item for the morning news. Downloads are saved in <dir>/raw; every number shown is
// recomputed from those saved files (computePrice) and the build refuses if the two disagree.
//   crypto  (CoinGecko): price now + 24h change as CoinGecko reports it
//   stock   (Yahoo):     last daily close vs the one before (or "today so far" while the market is open)
//   FRED    (oil etc.):  last daily value vs the one before; FRED is often a few days behind, so the date is always shown
// Topics have no price.
import fs from "node:fs";
import path from "node:path";
import * as src from "./sources.mjs";
import { lastTime, afterRateChange } from "./last_time.mjs";

// the US Fed's target rate (New York Fed), saved once per run; missing = no rate history line
const fedRates = rawDir => { const f = path.join(rawDir, "nyfed_effr.json"); try { return fs.existsSync(f) ? src.parse.nyfed(fs.readFileSync(f, "utf8")) : null; } catch { return null; } };
const withSource = (x, source) => x && { ...x, source };

// long daily history for a coin (CoinGecko's free history is only a year): Yahoo "<SYMBOL>-USD", set at setup;
// the two biggest coins are known. Used only if its last close is within 10% of CoinGecko's price (the same coin).
export const COIN_YAHOO = { bitcoin: "BTC-USD", ethereum: "ETH-USD" };
export const coinHistoryTicker = item => item.history && item.history.source === "yahoo" ? item.history.id : COIN_YAHOO[item.price.id] || null;

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const fdate = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;
const r = (x, n) => +x.toFixed(n);

export async function fetchPrices(watchlist, dir) {
  const rawDir = path.join(dir, "raw"); fs.mkdirSync(rawDir, { recursive: true });
  const errors = {};
  const cg = watchlist.items.filter(i => i.price && i.price.source === "coingecko").map(i => i.price.id);
  if (cg.length) try { await src.coingeckoPrices(cg, rawDir); } catch (e) { for (const i of watchlist.items) if (i.price && i.price.source === "coingecko") errors[i.id] = e.message; }
  // a year of daily prices per coin, for the week / month / year changes (a failure only leaves those out)
  for (const id of cg) { try { await src.coingeckoHistory(id, rawDir); } catch {} await new Promise(r => setTimeout(r, 1500)); }
  for (const i of watchlist.items) if (i.price && i.price.source === "coingecko" && coinHistoryTicker(i)) { try { await src.yahoo(coinHistoryTicker(i), rawDir); } catch {} }
  if (watchlist.items.some(i => i.price)) { try { await src.nyfedRates(rawDir); } catch {} }
  for (const i of watchlist.items) {
    if (!i.price || i.price.source === "coingecko") continue;
    try { i.price.source === "yahoo" ? await src.yahoo(i.price.id, rawDir) : await src.fred(i.price.id, rawDir); }
    catch (e) { errors[i.id] = e.message; }
  }
  const out = {};
  for (const i of watchlist.items) out[i.id] = errors[i.id] ? { error: errors[i.id] } : computePrice(i, rawDir);
  return out;
}

// pure: change over the last week, month and year, from a daily series [{date, value}] (oldest first).
// Uses the last real value on or before each date (never invented); if none within 7 days of it, that one is a gap.
export const PERIODS = [["1 week", d => d.setUTCDate(d.getUTCDate() - 7)], ["1 month", d => d.setUTCMonth(d.getUTCMonth() - 1)], ["1 year", d => d.setUTCFullYear(d.getUTCFullYear() - 1)]];
export function periodChanges(series, asOf, value) {
  return PERIODS.map(([label, back]) => {
    const d = new Date(asOf + "T00:00:00Z"); back(d); const target = d.toISOString().slice(0, 10);
    const before = series.filter(p => p.date <= target).at(-1);
    if (before && (Date.parse(target) - Date.parse(before.date)) / 864e5 <= 7 && before.value) return { label, pct: r((value / before.value - 1) * 100, 2), from: before.date };
    // a free history that starts a day or two after the date (CoinGecko: 365 days): say the real start date instead
    const after = series.find(p => p.date > target);
    if (after && (Date.parse(after.date) - Date.parse(target)) / 864e5 <= 2 && after.value) return { label: `since ${fdate(after.date)}, ${after.date.slice(0, 4)}`, pct: r((value / after.value - 1) * 100, 2), from: after.date };
    return { label, pct: null };
  });
}

// pure: the item's long daily history from the saved downloads (a coin: its Yahoo history, only if within 10% of
// CoinGecko's price), or null
export function longSeries(item, rawDir) {
  if (!item.price) return null;
  const { source, id } = item.price;
  if (source === "coingecko") {
    const tk = coinHistoryTicker(item), yf = tk && path.join(rawDir, `yahoo_${tk}.json`), pf = path.join(rawDir, "coingecko_price.json");
    if (!yf || !fs.existsSync(yf) || !fs.existsSync(pf)) return null;
    const long = src.parse.yahoo(fs.readFileSync(yf, "utf8")), now = (JSON.parse(fs.readFileSync(pf, "utf8"))[id] || {}).usd;
    return long.length && now && Math.abs(long.at(-1).value / now - 1) <= 0.1 ? long : null;
  }
  const f = path.join(rawDir, source === "yahoo" ? `yahoo_${id}.json` : `fred_${id}.csv`);
  if (!fs.existsSync(f)) return null;
  const text = fs.readFileSync(f, "utf8");
  return source === "yahoo" ? src.parse.yahoo(text) : src.parse.fred(text);
}

// pure (reads only the saved files): the numbers for one item, or null for a topic
export function computePrice(item, rawDir) {
  if (!item.price) return null;
  const { source, id } = item.price;
  if (source === "coingecko") {
    const f = path.join(rawDir, "coingecko_price.json");
    if (!fs.existsSync(f)) return { error: "no CoinGecko download" };
    const p = JSON.parse(fs.readFileSync(f, "utf8"))[id];
    if (!p || typeof p.usd !== "number") return { error: `CoinGecko returned no price for "${id}"` };
    const as_of = new Date(p.last_updated_at * 1000).toISOString().replace(/\.\d+Z$/, "Z");
    const hf = path.join(rawDir, `coingecko_${id}_365d.json`); // full precision (tiny coins), not the 2-decimal parser
    const hist = fs.existsSync(hf) ? JSON.parse(fs.readFileSync(hf, "utf8")).prices.map(([t, v]) => ({ date: new Date(t).toISOString().slice(0, 10), value: v })) : null;
    const change = typeof p.usd_24h_change === "number" ? r(p.usd_24h_change, 2) : null;
    // last time: the long Yahoo history, only if it is clearly the same coin
    const tk = coinHistoryTicker(item), yf = tk && path.join(rawDir, `yahoo_${tk}.json`);
    let lt = null, rh = null;
    if (yf && fs.existsSync(yf)) {
      const long = src.parse.yahoo(fs.readFileSync(yf, "utf8")), last = long.at(-1);
      if (last && Math.abs(last.value / p.usd - 1) <= 0.1) {
        lt = withSource(lastTime(long, change, as_of.slice(0, 10)), `Yahoo Finance ${tk}`);
        rh = withSource(afterRateChange(long, fedRates(rawDir), as_of.slice(0, 10)), `New York Fed (rates), Yahoo Finance ${tk}`);
      }
    }
    return { source: "CoinGecko", series: id, value: p.usd, change_pct: change,
      basis: "24h", as_of, currency: "USD", periods: hist ? periodChanges(hist, as_of.slice(0, 10), p.usd) : null, last_time: lt, rate_history: rh };
  }
  const f = path.join(rawDir, source === "yahoo" ? `yahoo_${id}.json` : `fred_${id}.csv`);
  if (!fs.existsSync(f)) return { error: `no ${source} download` };
  const text = fs.readFileSync(f, "utf8");
  const s = source === "yahoo" ? src.parse.yahoo(text) : src.parse.fred(text);
  if (s.length < 2) return { error: `${source} returned too little data for "${id}"` };
  const a = s[s.length - 2], b = s[s.length - 1];
  // an index (Nifty 50, S&P 500) is points, not money
  const meta = source === "yahoo" ? JSON.parse(text).chart.result[0].meta : {};
  const cur = source === "yahoo" ? (meta.instrumentType === "INDEX" ? "points" : (meta.currency || "USD")) : "USD";
  return { source: source === "yahoo" ? "Yahoo Finance" : "FRED", series: id, value: b.value, prev: a.value, prev_date: a.date,
    change_pct: r((b.value / a.value - 1) * 100, 2), basis: "day", as_of: b.date, currency: cur, periods: periodChanges(s, b.date, b.value),
    last_time: withSource(lastTime(s, (b.value / a.value - 1) * 100, b.date), source === "yahoo" ? `Yahoo Finance ${id}` : `FRED ${id}`),
    rate_history: withSource(afterRateChange(s, fedRates(rawDir), b.date), `New York Fed (rates), ${source === "yahoo" ? "Yahoo Finance" : "FRED"} ${id}`) };
}

const money = (v, cur) => {
  const n = v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 })
    : v >= 1 ? v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : v.toLocaleString("en-US", { maximumSignificantDigits: 4 });
  return cur === "USD" ? "$" + n : `${n} ${cur}`;
};
// one plain line, e.g. "$46,495 · down 2.1% in 24h · 1 week up 3.0%, 1 month down 8.1%, 1 year up 40.2% · CoinGecko, Dec 12"  /  "$84.21 · down 0.6% since Dec 5 · FRED, Dec 8"
// nowMs: when the reader sees it. A daily price more than 3 days old (more than a weekend) says so.
export const OLD_DAYS = 3;
// simple mode: where the prices came from, once, at the end ("Yahoo Finance, Dec 11 · CoinGecko, Dec 13")
export function priceSources(prices) {
  const seen = new Map();
  for (const p of prices) if (p && !p.error) {
    const when = p.basis === "24h" ? (d => `${MON[d.getMonth()]} ${d.getDate()}`)(new Date(p.as_of)) : fdate(p.as_of);
    const k = `${p.source}, ${when}`; seen.set(k, true);
  }
  return [...seen.keys()].join(" · ");
}
// simple mode: the price alone ("$43.29"); "(5 days old)" only when it is old; a failure says so
export function shortPrice(p, nowMs = Date.now()) {
  if (!p) return null;
  if (p.error) return "price unavailable today";
  const age = p.basis === "day" ? Math.floor((nowMs - Date.parse(p.as_of + "T23:59:59Z")) / 864e5) + 1 : 0;
  return `${money(p.value, p.currency)}${age > OLD_DAYS ? ` (${age} days old)` : ""}`;
}
export function priceLine(p, nowMs = Date.now()) {
  if (!p) return null;
  if (p.error) return `price unavailable today (${p.error})`;
  const ch = p.change_pct == null ? "" : ` · ${p.change_pct > 0 ? "up" : p.change_pct < 0 ? "down" : "flat"}${p.change_pct ? " " + Math.abs(p.change_pct).toFixed(1) + "%" : ""} ${p.basis === "24h" ? "in 24h" : `since ${fdate(p.prev_date)}`}`;
  // CoinGecko gives a moment: show the reader's local day. Daily series give a trading day: show it as is.
  const when = p.basis === "24h" ? (d => `${MON[d.getMonth()]} ${d.getDate()}`)(new Date(p.as_of)) : fdate(p.as_of);
  const age = p.basis === "day" ? Math.floor((nowMs - Date.parse(p.as_of + "T23:59:59Z")) / 864e5) + 1 : 0;
  const word = v => v > 0 ? `up ${Math.abs(v).toFixed(1)}%` : v < 0 ? `down ${Math.abs(v).toFixed(1)}%` : "flat";
  const per = p.periods && p.periods.some(x => x.pct != null) ? ` · ${p.periods.map(x => `${x.label} ${x.pct == null ? "no data" : word(x.pct)}`).join(", ")}` : "";
  return `${money(p.value, p.currency)}${ch}${per} · ${p.source}, as of ${when}${age > OLD_DAYS ? ` (${age} days old)` : ""}`;
}
