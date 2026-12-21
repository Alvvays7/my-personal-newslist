// Price fetchers. Each saves the raw download in <rawDir> (so tests can recompute later)
// and returns { series: [{date, value}], meta }. Blanks are dropped, never filled.
import fs from "node:fs";
import path from "node:path";

const UA = { "User-Agent": "Mozilla/5.0 (receipts skill)" };
const day = ms => new Date(ms).toISOString().slice(0, 10);
export const iso = t => new Date(t).toISOString().replace(/\.\d+Z$/, "Z");

async function get(url, rawFile, opts = {}) {
  const res = await fetch(url, { headers: UA, ...opts });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const text = await res.text();
  fs.writeFileSync(rawFile, text);
  return text;
}

// ---- parsers: work on saved files too (tests use these) ----
export const parse = {
  fred(text) {
    return text.trim().split("\n").slice(1).map(l => l.split(","))
      .filter(([, v]) => v !== "" && v !== ".").map(([d, v]) => ({ date: d, value: +v }));
  },
  yahoo(text) {
    const r = JSON.parse(text).chart.result[0], c = r.indicators.quote[0].close;
    return r.timestamp.map((t, i) => ({ date: day(t * 1000), value: c[i] }))
      .filter(p => p.value != null).map(p => ({ ...p, value: +p.value.toFixed(4) }));
  },
  // New York Fed: the Fed's target rate (upper end) for every day since 2015
  nyfed(text) {
    return JSON.parse(text).refRates.filter(x => x.effectiveDate && typeof x.targetRateTo === "number")
      .map(x => ({ date: x.effectiveDate, value: x.targetRateTo })).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  },
  coingeckoHistory(text) {
    return JSON.parse(text).prices.map(([t, v]) => ({ date: day(t), value: +v.toFixed(2) }));
  }
};

export async function fred(id, rawDir) {
  const f = path.join(rawDir, `fred_${id}.csv`);
  const series = parse.fred(await get(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`, f));
  return { series, raw: path.basename(f), retrieved: iso(Date.now()) };
}

export async function yahoo(ticker, rawDir) {
  const f = path.join(rawDir, `yahoo_${ticker}.json`);
  const text = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}?range=10y&interval=1d`, f);
  const meta = JSON.parse(text).chart.result[0].meta;
  const p = meta.currentTradingPeriod && meta.currentTradingPeriod.regular;
  const marketOpen = !!p && Date.now() / 1000 > p.start && Date.now() / 1000 < p.end;
  return { series: parse.yahoo(text), raw: path.basename(f), retrieved: iso(Date.now()),
    name: meta.longName || meta.shortName || ticker, exchange: meta.fullExchangeName, currency: meta.currency, marketOpen };
}

export async function coingeckoPrices(ids, rawDir) {
  const f = path.join(rawDir, "coingecko_price.json");
  const j = JSON.parse(await get(`https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(",")}&vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true`, f));
  return { prices: j, raw: path.basename(f), retrieved: iso(Date.now()) };
}

// the US Fed's target rate from the New York Fed's free data service (official, no key)
export async function nyfedRates(rawDir) {
  const f = path.join(rawDir, "nyfed_effr.json");
  const series = parse.nyfed(await get(`https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json?startDate=2015-01-01&endDate=${day(Date.now())}`, f, { signal: AbortSignal.timeout(30000) }));
  return { series, raw: path.basename(f), retrieved: iso(Date.now()) };
}

export async function coingeckoHistory(id, rawDir) {
  const f = path.join(rawDir, `coingecko_${id}_365d.json`);
  const series = parse.coingeckoHistory(await get(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=365&interval=daily`, f));
  return { series, raw: path.basename(f), retrieved: iso(Date.now()) };
}

// Plain-language definitions for series we know. Unknown ones say so instead of guessing.
export const KNOWN = {
  "fred:DCOILWTICO": { name: "WTI crude oil spot price (DCOILWTICO)", unit: "USD per barrel",
    measures: "Daily spot price of WTI crude, the main U.S. oil benchmark, in dollars of each year (not inflation-adjusted).",
    does_not_measure: "Brent (the global benchmark), fuel prices, or prices in other currencies." },
  "fred:DCOILBRENTEU": { name: "Brent crude oil spot price (DCOILBRENTEU)", unit: "USD per barrel",
    measures: "Daily spot price of Brent crude, the main global oil benchmark, in dollars of each year.",
    does_not_measure: "WTI, fuel prices, or prices in other currencies." },
  "fred:CBBTCUSD": { name: "Coinbase Bitcoin (CBBTCUSD)", unit: "USD",
    measures: "Daily Bitcoin price on the Coinbase exchange, since Dec 2014.",
    does_not_measure: "Prices on other exchanges; history before Dec 2014." }
};
