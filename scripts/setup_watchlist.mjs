// First-run setup: turns "I follow Bitcoin, Nvidia, oil and AI chips" into a working watchlist.json.
// Claude does the talking; this script does the lookups and proves every source works before saving.
//   node scripts/setup_watchlist.mjs find "<name>"      price sources that match (CoinGecko coins, Yahoo tickers, FRED oil)
//   node scripts/setup_watchlist.mjs news "<search>"    how many news stories that search finds in 24h + 20 headlines spread over the day
//   node scripts/setup_watchlist.mjs save <plan.json>   checks every item for real, then writes watchlist.json
// plan.json: [{ "name": "Bitcoin", "kind": "crypto", "price": { "source": "coingecko", "id": "bitcoin" }, "news": "bitcoin" },
//             { "name": "AI chips", "kind": "topic", "news": "AI chips" }]
// kind: crypto | stock | commodity | topic (a topic has no price). Max 15 items (Google News needs a slow pace).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as src from "./sources.mjs";
import { fetchWindow } from "./live_count.mjs";
import { WATCHLIST } from "./watchlist.mjs";

export const KINDS = ["crypto", "stock", "commodity", "topic"], MAX_ITEMS = 15;
// free FRED daily series we know well (long history, named source)
// same-day prices for commodities: Yahoo front-month futures (what news quotes; it is the futures price, not spot)
export const COMMODITY_FUTURES = [
  { words: ["oil", "crude", "wti"], id: "CL=F", name: "Oil (WTI crude futures, US benchmark)" },
  { words: ["oil", "crude", "brent"], id: "BZ=F", name: "Oil (Brent crude futures, global benchmark)" },
  { words: ["gold"], id: "GC=F", name: "Gold futures" },
  { words: ["silver"], id: "SI=F", name: "Silver futures" },
  { words: ["gas", "natural gas"], id: "NG=F", name: "Natural gas futures" },
  { words: ["copper"], id: "HG=F", name: "Copper futures" },
];
// official daily spot prices, but published days late: only if the user wants the official series
export const FRED_COMMODITIES = [
  { words: ["oil", "crude", "wti"], id: "DCOILWTICO", name: "Oil (WTI, US benchmark)" },
  { words: ["oil", "crude", "brent"], id: "DCOILBRENTEU", name: "Oil (Brent, global benchmark)" },
];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = { "user-agent": "Mozilla/5.0 (personal newslist)" };

export const itemId = (name, taken) => {
  // any language: keep letters and marks (café, 北京, मुंबई), drop the rest
  const base = [...name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "")].slice(0, 24).join("").replace(/-$/, "") || "item";
  let id = base, n = 2; while (taken.has(id)) id = `${base}-${n++}`;
  taken.add(id); return id;
};

// pure: check the plan's shape before any network call
export function checkPlan(plan) {
  const problems = [];
  if (!Array.isArray(plan) || !plan.length) return ["plan must be a non-empty list of items"];
  if (plan.length > MAX_ITEMS) problems.push(`${plan.length} items, max ${MAX_ITEMS}`);
  const names = new Set();
  plan.forEach((it, i) => {
    const w = `item ${i + 1} (${it.name || "no name"})`;
    if (!it.name || !String(it.name).trim()) problems.push(`${w}: needs a name`);
    else if (names.has(it.name.toLowerCase())) problems.push(`${w}: listed twice`); else names.add(it.name.toLowerCase());
    if (!KINDS.includes(it.kind)) problems.push(`${w}: kind must be one of ${KINDS.join(", ")}`);
    if (!it.news || !String(it.news).trim()) problems.push(`${w}: needs a news search`);
    if (it.kind === "topic" && it.price) problems.push(`${w}: a topic has no price`);
    if (it.kind && it.kind !== "topic") {
      const p = it.price || {};
      if (!["coingecko", "yahoo", "fred"].includes(p.source) || !p.id) problems.push(`${w}: needs price {source: coingecko|yahoo|fred, id} (use "find")`);
    }
  });
  return problems;
}

// pure: plan -> watchlist.json format used by every other script
// country / language: the user's news country (IN, GB, US...) and language (en, hi, zh...); kept from the old list when not given
export function buildWatchlist(plan, old = {}, country, language) {
  const taken = new Set();
  return {
    version: 1,
    news_country: country || old.news_country || "US",
    news_language: language || old.news_language || "en",
    check_every_minutes: old.check_every_minutes || 30,
    items: plan.map(it => {
      const out = { id: itemId(it.name, taken), name: it.name, kind: it.kind };
      if (it.price) out.price = { source: it.price.source, id: it.price.id };
      if (it.history) out.history = it.history;
      out.news_queries = [it.news];
      if (it.themes && it.themes.length) out.themes = it.themes;
      return out;
    }),
  };
}

async function find(q) {
  const ql = q.toLowerCase();
  console.log(`Price sources for "${q}":`);
  try {
    const j = await (await fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`, { headers: UA })).json();
    const c = (j.coins || []).slice(0, 3);
    console.log("  crypto (coingecko):" + (c.length ? "" : " none"));
    for (const x of c) console.log(`    {"source":"coingecko","id":"${x.id}"}  ${x.name} (${x.symbol})${x.market_cap_rank ? `, rank #${x.market_cap_rank}` : ""}`);
  } catch (e) { console.log(`  crypto: lookup failed (${e.message})`); }
  await sleep(1500);
  try {
    const j = await (await fetch(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=5&newsCount=0`, { headers: UA })).json();
    const s = (j.quotes || []).filter(x => x.symbol).slice(0, 5);
    console.log("  stocks, funds, futures (yahoo):" + (s.length ? "" : " none"));
    for (const x of s) console.log(`    {"source":"yahoo","id":"${x.symbol}"}  ${x.shortname || x.longname || ""} [${x.quoteType || "?"}, ${x.exchDisp || x.exchange || "?"}]`);
  } catch (e) { console.log(`  yahoo: lookup failed (${e.message})`); }
  const fut = COMMODITY_FUTURES.filter(c => c.words.some(w => ql.includes(w)));
  if (fut.length) { console.log("  commodities, same-day (yahoo futures; USE THIS by default, tell the user it is the futures price):"); for (const c of fut) console.log(`    {"source":"yahoo","id":"${c.id}"}  ${c.name}`); }
  const f = FRED_COMMODITIES.filter(c => c.words.some(w => ql.includes(w)));
  if (f.length) { console.log("  commodities, official spot (fred; published several days late, only if the user asks):"); for (const c of f) console.log(`    {"source":"fred","id":"${c.id}"}  ${c.name}`); }
  console.log('Pick the one the user means. If unsure (e.g. two companies), ask them. A plain topic ("AI chips") needs no price: kind "topic".');
}

export const NEWS_SAMPLE = 20;
// n items evenly spread over a list, first and last included (pure)
export const spread = (a, n) => a.length <= n ? a : Array.from({ length: n }, (_, k) => a[Math.round(k * (a.length - 1) / (n - 1))]);
async function news(q) {
  const items = await fetchWindow(q, 24);
  console.log(`"${q}": ${items.length}${items.length >= 100 ? "+ (Google's cap: a busy search; fine, the morning news reads a 100-story sample)" : ""} stories in the last 24 hours`);
  // spread across the whole list (Google puts the best matches first; the morning news reads all of them)
  spread(items, NEWS_SAMPLE).forEach((it, n) => console.log(`  ${n + 1}. ${it.title} (${it.outlet})`));
  if (!items.length) console.log("  None: try a broader search.");
  else console.log(`Count how many of these ${Math.min(NEWS_SAMPLE, items.length)} are really about the item. Under 3 in 4: try specific words joined with OR
(e.g. "container shipping OR freight rates OR Maersk" instead of "shipping industry"), check again, keep the better one.`);
}

async function save(file, country, language) {
  const plan = JSON.parse(fs.readFileSync(file, "utf8"));
  const problems = checkPlan(plan);
  if (country && !/^[A-Z]{2}$/.test(country)) problems.push(`--country must be 2 capital letters, like IN, GB or US (got "${country}")`);
  if (language && !/^[a-z]{2}$/.test(language)) problems.push(`--language must be 2 small letters, like en, hi, zh or es (got "${language}")`);
  if (problems.length) { console.error("REFUSED, nothing saved:\n- " + problems.join("\n- ")); process.exit(1); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-setup-"));
  const live = [];
  for (const it of plan) {
    if (!it.price) { live.push(`${it.name}: news only`); continue; }
    try {
      const { source, id } = it.price;
      if (source === "coingecko") {
        const r = await src.coingeckoPrices([id], tmp);
        if (!r.prices[id] || typeof r.prices[id].usd !== "number") throw new Error(`CoinGecko has no price for "${id}"`);
        live.push(`${it.name}: $${r.prices[id].usd} (CoinGecko "${id}")`);
        // long history for "what happened last time": Yahoo <SYMBOL>-USD, only if it is the same coin (within 10%)
        try {
          const j = await (await fetch(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(id)}`, { headers: UA })).json();
          const c = (j.coins || []).find(x => x.id === id);
          if (c) {
            const tk = `${c.symbol.toUpperCase()}-USD`, y = await src.yahoo(tk, tmp), last = y.series.at(-1);
            if (last && Math.abs(last.value / r.prices[id].usd - 1) <= 0.1 && y.series.length >= 400) { it.history = { source: "yahoo", id: tk }; live.push(`  history: Yahoo "${tk}" since ${y.series[0].date}`); }
          }
        } catch {}
      } else if (source === "yahoo") {
        const r = await src.yahoo(id, tmp);
        const last = r.series[r.series.length - 1];
        if (!last) throw new Error(`Yahoo has no prices for "${id}"`);
        live.push(`${it.name}: ${+last.value.toFixed(2)} ${r.currency || ""} on ${last.date} (Yahoo "${id}", ${r.name})`);
      } else {
        const r = await src.fred(id, tmp);
        const last = r.series[r.series.length - 1];
        if (!last) throw new Error(`FRED has no data for "${id}"`);
        live.push(`${it.name}: ${last.value} on ${last.date} (FRED "${id}")`);
      }
    } catch (e) { problems.push(`${it.name}: price source failed: ${e.message}`); }
    await sleep(1500);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  if (problems.length) { console.error("REFUSED, nothing saved:\n- " + problems.join("\n- ")); process.exit(1); }
  const old = fs.existsSync(WATCHLIST) ? JSON.parse(fs.readFileSync(WATCHLIST, "utf8")) : {};
  const wl = buildWatchlist(plan, old, country, language);
  fs.mkdirSync(path.dirname(WATCHLIST), { recursive: true });
  fs.writeFileSync(WATCHLIST, JSON.stringify(wl, null, 2) + "\n");
  console.log(`saved ${WATCHLIST} (${wl.items.length} items, news country ${wl.news_country}, language ${wl.news_language}). Every price source answered just now:`);
  for (const l of live) console.log("  " + l);
}

if (process.argv[1] && process.argv[1].endsWith("setup_watchlist.mjs")) {
  const [cmd, arg] = process.argv.slice(2);
  const flag = f => { const i = process.argv.indexOf(f); return i > 0 ? process.argv[i + 1] : undefined; };
  const country = flag("--country"), language = flag("--language");
  if (country) process.env.NEWSLIST_NEWS_COUNTRY = country;
  if (language) process.env.NEWSLIST_NEWS_LANGUAGE = language;
  if (cmd === "find" && arg) await find(arg);
  else if (cmd === "news" && arg) await news(arg);
  else if (cmd === "save" && arg) await save(arg, country, language);
  else { console.error('usage: node scripts/setup_watchlist.mjs find "<name>" | news "<search>" [--country IN] [--language hi] | save <plan.json> [--country IN] [--language hi]'); process.exit(1); }
}
