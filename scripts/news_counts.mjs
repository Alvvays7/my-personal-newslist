// Daily news counts for a search query, from Google News RSS (free, no key).
// Usage: node scripts/news_counts.mjs "bitcoin quantum" 60
// Saves each raw day file in data/raw/news/<slug>/ and the counts in data/news_counts/<slug>.json
//
// What this measures: how many articles Google News returns for the query, per UTC day.
// What it does NOT measure: all articles in the world. Google returns at most 100 per search,
// so a day whose search hit 100 is marked "capped" (true count is at least that).
import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { HOME, newsEdition } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CAP = 100;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// file-name form of a search. Plain words keep a readable name ("oil price" -> "oil-price"); anything else
// (accents, other scripts, symbols like C++ or AT&T) keeps its letters plus a fingerprint of the exact search,
// so two different searches never share files.
export const slug = q => {
  const plain = q.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (plain && /^[a-z0-9 -]+$/i.test(q.trim())) return plain;
  const letters = q.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${letters || "q"}-${createHash("sha1").update(q.normalize("NFC")).digest("hex").slice(0, 8)}`;
};
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const nowIso = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

// Pages that are never news (price widgets, converters, betting markets) but fill up to half of a coin's
// 100-story sample. Excluded in the search itself (more room for real news) and dropped again here as a backstop.
// An exclusion is skipped when the user's own search uses its words (someone following prediction markets).
export const NOT_NEWS = ["live exchange rate", "prediction market", "live charts", "quote & history", "rate today in"];
export function searchQuery(q) {
  const low = q.toLowerCase();
  return [q, ...NOT_NEWS.filter(p => !p.split(" ").some(w => w.length > 2 && low.includes(w))).map(p => `-"${p}"`)].join(" ");
}
const NOT_NEWS_TITLE = /live exchange rate|price, live charts|stock price, news, quote (?:&|and) history|price range on .+ prediction market|prediction & odds|\| prediction markets?$|to usd converter|stock quote,? price and forecast/i;
// daily city price pages: "Silver Rate Today in Delhi (12 Dec 2026)", "Gold rate today in Hyderabad, December 12: ...",
// "Bengaluru Bullion Rates Dec 12" (a date right after the city; "Inflation rate today in the US..." is kept)
const CITY_RATES = /\b(?:[Rr]ates?|[Pp]rices?) [Tt]oday [Ii]n [^,(:]{2,30}[,(:] *(?:\d{1,2} [A-Z][a-z]{2,8} \d{4}|[A-Z][a-z]{2,8} \d{1,2}\b)|^[A-Z][a-z]+ Bullion Rates [A-Z][a-z]{2} \d/;
export const isNotNews = title => NOT_NEWS_TITLE.test(title) || CITY_RATES.test(title);

export function parseItems(xml) {
  const unx = s => s.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const tag = (s, t) => (s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "";
  const clean = (title, outlet) => outlet && title.endsWith(" - " + outlet) ? title.slice(0, -(outlet.length + 3)) : title;
  const one = s => s.replace(/\s+/g, " ").trim(); // some titles (social posts) carry line breaks
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, it]) => ({
    title: one(clean(unx(tag(it, "title")), unx(tag(it, "source")))), outlet: one(unx(tag(it, "source"))), url: unx(tag(it, "link")),
    published: new Date(tag(it, "pubDate")).toISOString()
  })).filter(i => !isNotNews(i.title));
}

async function fetchWindow(query, day, dir) {
  const file = path.join(dir, `${day}.xml`);
  const today = new Date().toISOString().slice(0, 10);
  // reuse saved files for days that are fully over (2+ days ago); refetch recent ones
  if (fs.existsSync(file) && day < addDays(today, -1)) return fs.readFileSync(file, "utf8");
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery(query))}+after:${day}+before:${addDays(day, 1)}&${newsEdition()}`;
  // Google limits fast requests (HTTP 429). Go slow, and on 429 wait longer and retry a few times.
  let res;
  for (const wait of [60, 180, 600, null]) {
    res = await fetch(url);
    if (res.status !== 429 || wait === null) break;
    console.error(`429 on ${day}, waiting ${wait}s`);
    await sleep(wait * 1000);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${day}`);
  const xml = await res.text();
  fs.writeFileSync(file, xml);
  console.error(`saved ${query} ${day} (${parseItems(xml).length} items)`);
  await sleep(8000); // be polite
  return xml;
}

export async function dailyCounts(query, days) {
  const dir = path.join(HOME, "data/raw/news", slug(query));
  fs.mkdirSync(dir, { recursive: true });
  const today = new Date().toISOString().slice(0, 10);
  const first = addDays(today, -days);
  const seen = new Map();          // unique articles (title + outlet)
  const cappedDays = new Set();
  // fetch one extra window on each side: the search windows don't line up exactly with UTC days
  for (let d = addDays(first, -1); d <= today; d = addDays(d, 1)) {
    const items = parseItems(await fetchWindow(query, d, dir));
    if (items.length >= CAP) { cappedDays.add(d); cappedDays.add(addDays(d, 1)); }
    for (const it of items) seen.set(it.title + "|" + it.outlet, it);
  }
  const counts = {};
  for (let d = first; d <= today; d = addDays(d, 1)) counts[d] = 0;
  for (const it of seen.values()) { const d = it.published.slice(0, 10); if (d in counts) counts[d]++; }
  return {
    query, source: "Google News RSS search", unit: "articles per UTC day", retrieved: nowIso(),
    measures: "Articles Google News returns for this search, per UTC day.",
    does_not_measure: "Every article published. Max 100 per search, so 'capped' days are at least the number shown.",
    partial_day: today,
    days: Object.entries(counts).map(([date, n]) => ({ date, count: n, capped: cappedDays.has(date) }))
  };
}

if (process.argv[1] && process.argv[1].endsWith("news_counts.mjs")) {
  const [query, n = "60"] = process.argv.slice(2);
  if (!query) { console.error('usage: node scripts/news_counts.mjs "<query>" [days]'); process.exit(1); }
  const out = await dailyCounts(query, +n);
  const dir = path.join(HOME, "data/news_counts"); fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${slug(query)}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
  console.log("wrote", file, "days:", out.days.length);
}
