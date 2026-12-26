// Recomputes every number in a run from its saved raw downloads. Any mismatch = FAIL.
// Usage: node scripts/verify.mjs [run-dir or card-dir ...]   (no argument: every run in data/runs and every card in docs/examples/cards/)
// Exit code 1 if any run has a problem.
//
// Checks:
//  1. every series has its raw file, and the raw file parses
//  2. latest price, every move (from, to, % change), the 24h change: equal to the raw data
//  3. news levels (24h count, baseline, ratio, status): recomputed from the run's news snapshot
//  4. spike history: recomputed from the snapshot and the raw prices
//  5. fact-checks: numbers in "why" must come from the run's data, or the check must cite an outside source;
//     a VERIFIED / PARTLY VERIFIED / DISPUTED check can't cite only the article's own outlet
//  6. phone texts and briefing.md: every number must be a number from briefing.json
import fs from "node:fs";
import path from "node:path";
import { parse, iso } from "./sources.mjs";
import { status, normalizeArticles } from "./live_count.mjs";
import { historyBlock } from "./history.mjs";
import { slug } from "./news_counts.mjs";
import { HOME } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const r2 = x => +x.toFixed(2);
const RUN_DATA_HOSTS = ["coingecko.com", "finance.yahoo.com", "fred.stlouisfed.org"];
const MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";

// ---------- outlet matching (for self-citation) ----------
const strip = s => s.replace(/^www\./, "").replace(/\.(com|co|org|net|news|io|uk|co\.uk)$/g, "").replace(/[^a-z0-9]/g, "");
const key = url => strip(url.toLowerCase().replace(/^https?:\/\//, "").split("/")[0]);   // a url's host
const outletKey = o => strip(o.split("|").pop().trim().toLowerCase());                      // a name, may contain "/"
export function isSameOutlet(outlet, src) {
  const k = outletKey(outlet); if (k.length < 3) return false;
  const host = key(src.url || ""), name = (src.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return host === k || host.includes(k) || name.includes(k);
}

// ---------- numbers in text ----------
const NUM = /[-+−]?\$?\d[\d,]*(?:\.\d+)?%?/g;
const norm = t => t.replace(/[−]/g, "-").replace(/[$,+%]/g, "");
// strip things that contain numbers but aren't data: urls, paths, dates, times, month-day, horizon tags
export function stripNonData(text, quoted = []) {
  let t = text.replace(/https?:\/\/[^\s)]+/g, " ").replace(/data\/runs\/\S+/g, " "); // links first, before words inside them
  for (const q of quoted.filter(Boolean).sort((a, b) => b.length - a.length)) t = t.split(q).join(" ");
  return t
    .replace(/\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?(?: UTC)?/g, " ")
    .replace(/\b\d{1,2}:\d{2}\b(?: UTC)?/g, " ")
    .replace(new RegExp(`\\b(?:${MONTHS})[a-z]*\\.? \\d{1,2}(?:-\\d{1,2})?\\b`, "g"), " ")
    .replace(/[+]?\b\d+d\b/g, " ").replace(/\b24h\b/g, " ");
}
const matches = (tok, values) => {
  const n = norm(tok), d = (n.split(".")[1] || "").length;
  const loc = v => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false });
  return values.some(v => v.toFixed(d) === n || loc(v) === n || (d === 0 && Math.round(v) === +n)); // same rounding as the display
};

// ---------- load a run ----------
function loadRaw(dir, s, k, problems) {
  const f = path.join(dir, "raw", s.raw || "");
  if (!s.raw || !fs.existsSync(f)) { problems.push(`series ${k}: raw file missing (${s.raw})`); return null; }
  const text = fs.readFileSync(f, "utf8");
  try {
    if (s.frequency === "live") return JSON.parse(text)[s.id];
    return k.startsWith("fred:") ? parse.fred(text) : k.startsWith("yahoo:") ? parse.yahoo(text) : parse.coingeckoHistory(text);
  } catch (e) { problems.push(`series ${k}: raw file doesn't parse (${e.message})`); return null; }
}

export function verifyRun(dir, { texts = true } = {}) {
  const problems = [], skipped = [];
  const b = JSON.parse(fs.readFileSync(path.join(dir, "briefing.json"), "utf8"));
  const raw = {};
  for (const [k, s] of Object.entries(b.series)) raw[k] = loadRaw(dir, s, k, problems);
  // a date can appear twice (CoinGecko daily adds a "now" point dated today): prefer the point with the same value
  const at = (k, date, value) => Array.isArray(raw[k]) ? (raw[k].find(p => p.date === date && p.value === value) || raw[k].find(p => p.date === date)) : null;
  const dataValues = []; // every number the briefing is allowed to show

  for (const it of b.items) {
    const P = m => problems.push(`${it.id}: ${m}`);
    // latest
    if (it.latest) {
      const s = b.series[it.latest.series], r = raw[it.latest.series];
      if (r && s.frequency === "live") {
        if (r.usd !== it.latest.value) P(`latest ${it.latest.value} != raw ${r.usd}`);
        if (iso(r.last_updated_at * 1000) !== it.latest.date) P(`latest time ${it.latest.date} != raw ${iso(r.last_updated_at * 1000)}`);
      } else if (r) {
        const l = r[r.length - 1];
        if (l.date !== it.latest.date || l.value !== it.latest.value) P(`latest ${it.latest.date} ${it.latest.value} != raw last point ${l.date} ${l.value}`);
      }
      dataValues.push(it.latest.value);
    }
    // moves
    for (const m of it.moves) {
      const r = raw[m.series];
      if (!r) continue;
      if (m.computed) {
        const f = at(m.series, m.from.date, m.from.value), t = at(m.series, m.to.date, m.to.value);
        if (!f || f.value !== m.from.value) P(`move "${m.label}": from ${m.from.date} ${m.from.value} not in raw (raw: ${f ? f.value : "no such date"})`);
        if (!t || t.value !== m.to.value) P(`move "${m.label}": to ${m.to.date} ${m.to.value} not in raw (raw: ${t ? t.value : "no such date"})`);
        if (f && t && r2((t.value / f.value - 1) * 100) !== m.change_pct) P(`move "${m.label}": change ${m.change_pct}% but raw gives ${r2((t.value / f.value - 1) * 100)}%`);
      } else {
        if (r2(r.usd_24h_change) !== m.change_pct) P(`move "${m.label}": ${m.change_pct}% != raw ${r2(r.usd_24h_change)}%`);
        if (r.usd !== m.to.value) P(`move "${m.label}": to ${m.to.value} != raw ${r.usd}`);
      }
      dataValues.push(m.change_pct, m.to.value); if (m.from) dataValues.push(m.from.value);
    }
    // news levels
    for (const l of it.news_level) {
      const sf = path.join(dir, "raw/news", `live_${slug(l.query)}.json`), cf = path.join(dir, "raw/news", `counts_${slug(l.query)}.json`);
      dataValues.push(l.last24h, l.coverage_24h, l.baseline_days, ...(l.baseline != null ? [l.baseline] : []), ...(l.ratio != null ? [l.ratio] : []));
      if (!fs.existsSync(sf)) { skipped.push(`${it.id}: news level "${l.query}" (no snapshot; run made before snapshots existed)`); continue; }
      const cj = l.kind === "theme" && fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, "utf8")) : null;
      const re = status(normalizeArticles(JSON.parse(fs.readFileSync(sf, "utf8"))), cj ? cj.days.filter(d => d.date !== cj.partial_day) : null, Date.parse(l.at));
      for (const f of ["last24h", "coverage_24h", "baseline", "baseline_days", "status", "ratio"])
        if ((re[f] ?? null) !== (l[f] ?? null)) P(`news level "${l.query}": ${f} is ${l[f]} but recomputes to ${re[f]}`);
    }
    // spike + history
    if (it.spike) {
      const l = it.news_level.find(x => x.query === it.spike.query);
      if (!l || l.status !== "SPIKE") P(`spike on "${it.spike.query}" but its news level is not SPIKE`);
      else for (const f of ["last24h", "baseline", "ratio"]) if (l[f] !== it.spike[f]) P(`spike ${f} ${it.spike[f]} != news level ${l[f]}`);
      const h = it.spike.history, cf = path.join(dir, "raw/news", `counts_${slug(it.spike.query)}.json`);
      if (h && h.price_series) {
        if (!fs.existsSync(cf) || !Array.isArray(raw[h.price_series])) skipped.push(`${it.id}: spike history (no snapshot)`);
        else {
          const re = historyBlock({ query: it.spike.query, countsFile: JSON.parse(fs.readFileSync(cf, "utf8")), priceKey: h.price_series, price: raw[h.price_series], today: b.generated_at.slice(0, 10) });
          if (JSON.stringify(re) !== JSON.stringify(h)) P(`spike history does not recompute from raw data`);
        }
        for (const c of h.cases) { dataValues.push(c.articles, c.ratio); if (c.start) dataValues.push(c.start.value); for (const a of Object.values(c.after)) if (a) dataValues.push(a.value, a.change_pct); }
      }
      dataValues.push(it.spike.last24h, it.spike.ratio, it.spike.baseline);
    }
    // fact-checks
    it.news.forEach((n, i) => {
      const c = n.check, id = `${it.id}#${i}`;
      if (["VERIFIED", "PARTLY VERIFIED", "DISPUTED"].includes(c.label) && c.checked_against.length && c.checked_against.every(s => isSameOutlet(n.outlet, s)))
        problems.push(`${id}: ${c.label} but the only sources are the article's own outlet (${n.outlet})`);
      if (!c.why) return;
      const external = c.checked_against.some(s => !RUN_DATA_HOSTS.some(h => (s.url || "").includes(h)));
      if (external) return; // numbers may come from the cited outside source
      // only the last ~400 points: old prices (e.g. 40 years of oil) would let almost any number "match"
      const runVals = Object.values(raw).flatMap(r => Array.isArray(r) ? r.slice(-400).map(p => p.value) : r ? [r.usd, r.usd_24h_change] : []);
      const titleNums = (stripNonData(n.title).match(NUM) || []).map(norm);
      for (const tok of stripNonData(c.why).match(NUM) || []) {
        if (titleNums.includes(norm(tok))) continue; // quoting the headline
        if (matches(tok, [...runVals, ...dataValues])) continue;
        if (tok.endsWith("%") && pairChange(raw, +norm(tok))) continue;
        problems.push(`${id}: number "${tok}" in "why" is not in this run's data and no outside source is cited`);
      }
    });
  }

  // label counts are numbers too
  const counts = {}; for (const it of b.items) for (const n of it.news) counts[n.check.label] = (counts[n.check.label] || 0) + 1;
  dataValues.push(...Object.values(counts), Object.values(counts).reduce((a, c) => a + c, 0));

  // texts
  if (texts) {
    const quoted = [...b.items.flatMap(it => [it.name, ...it.news.flatMap(n => [n.title, n.outlet, n.check.why, ...n.check.checked_against.map(s => s.name)]),
      ...it.notes, ...it.moves.map(m => m.label), ...it.news_level.map(l => l.query), ...(it.spike ? [it.spike.query, it.spike.history && it.spike.history.note] : [])]),
      ...b.errors, ...Object.values(b.series).flatMap(s => [s.name, s.measures, s.does_not_measure, s.source]), "Receipts",
      // fixed wording from render.mjs / push_text.mjs
      "learning (needs 7 full days of runs)", "no data yet (runs didn't cover the last 24h)", "can't tell (100-article cap)", "in the last 24h", "in 24h"];
    for (const f of ["push.txt", "short.md", "briefing.md"]) {
      const fp = path.join(dir, f);
      if (!fs.existsSync(fp)) continue;
      for (const tok of stripNonData(fs.readFileSync(fp, "utf8"), quoted).match(NUM) || [])
        if (!matches(tok, dataValues)) problems.push(`${f}: number "${tok}" is not in briefing.json`);
    }
  }
  return { problems, skipped };
}

// ---------- claim cards (mode "receipts") ----------
// Recomputes every fact from the card's raw downloads, re-fills the sentence and notes from the spec,
// and re-renders the HTML: the saved card.html must match byte for byte.
export async function verifyCard(dir) {
  const problems = [];
  const { computeFact, fill, resolvePoint, VERDICTS, loadSeries } = await import("./card_core.mjs");
  const { renderCard } = await import("./render_card.mjs");
  const card = JSON.parse(fs.readFileSync(path.join(dir, "card.json"), "utf8"));
  const spec = card.spec;
  if (!VERDICTS.includes(card.verdict.label)) problems.push(`verdict "${card.verdict.label}" is not an allowed verdict`);
  if (card.verdict.label !== spec.verdict.label) problems.push(`verdict "${card.verdict.label}" differs from the spec ("${spec.verdict.label}")`);
  const digits = t => /\d/.test(t.replace(/\{\w+\.\w+\}/g, ""));
  if (digits(spec.verdict.sentence)) problems.push(`the spec sentence has typed digits`);
  (spec.notes || []).forEach((n, i) => { if (digits(n)) problems.push(`spec note ${i} has typed digits`); });
  if (!card.chart && card.verdict.label !== "CAN'T TELL") problems.push(`only a CAN'T TELL card may have no chart`);
  if (!!card.chart !== !!spec.chart) problems.push(`chart present on the card but not in the spec, or the other way round`);
  const data = {}, counts = {};
  for (const [k, s] of Object.entries(card.series)) {
    const f = path.join(dir, "raw", s.raw || "");
    if (!s.raw || !fs.existsSync(f)) { problems.push(`series ${k}: raw file missing (${s.raw})`); continue; }
    try {
      if (k.startsWith("news:")) counts[k.slice(5)] = JSON.parse(fs.readFileSync(f, "utf8"));
      else data[k] = loadSeries(dir, k, s);
    } catch (e) { problems.push(`series ${k}: raw file doesn't parse (${e.message})`); }
  }
  if (problems.length) return { problems, skipped: [] };
  const facts = {};
  for (const f of spec.facts || []) {
    let re; try { re = { ...f, ...computeFact(f, data, counts) }; } catch (e) { problems.push(`fact ${f.id}: ${e.message}`); continue; }
    facts[f.id] = re;
    if (JSON.stringify(re) !== JSON.stringify(card.facts[f.id])) problems.push(`fact ${f.id}: stored ${JSON.stringify(card.facts[f.id])} but raw data gives ${JSON.stringify(re)}`);
  }
  if (Object.keys(card.facts).length !== (spec.facts || []).length) problems.push(`card has facts that are not in the spec`);
  try {
    const sentence = fill(spec.verdict.sentence, facts, card.series);
    if (sentence !== card.verdict.sentence) problems.push(`sentence on the card is "${card.verdict.sentence}" but the data gives "${sentence}"`);
    (spec.notes || []).forEach((n, i) => { const t = fill(n, facts, card.series); if (t !== card.notes[i]) problems.push(`note ${i} is "${card.notes[i]}" but the data gives "${t}"`); });
  } catch (e) { problems.push(`placeholders: ${e.message}`); }
  if (spec.chart && card.chart) {
    const s = data[spec.chart.series];
    if (spec.chart.highlight) {
      const hf = resolvePoint(s, spec.chart.highlight.from).date, ht = resolvePoint(s, spec.chart.highlight.to).date;
      if (hf !== card.chart.highlight.from || ht !== card.chart.highlight.to) problems.push(`chart highlight ${JSON.stringify(card.chart.highlight)} != data ${hf}..${ht}`);
    }
    (spec.chart.marks || []).forEach((m, i) => { const d = m.fact ? facts[m.fact] && facts[m.fact].date : m.date; if (d !== card.chart.marks[i].date) problems.push(`chart mark ${i} date ${card.chart.marks[i].date} != ${d}`); });
  }
  const hf = path.join(dir, "card.html");
  if (!fs.existsSync(hf)) problems.push("card.html missing");
  else if (!problems.length && fs.readFileSync(hf, "utf8") !== renderCard(card, data)) problems.push("card.html does not match a fresh render of card.json (edited by hand?)");
  return { problems, skipped: [] };
}

// is pct the change between some two dates (within ~400 days) of a daily series in this run?
function pairChange(raw, pct) {
  const d = (String(pct).split(".")[1] || "").length;
  for (const r of Object.values(raw)) if (Array.isArray(r)) {
    const s = r.slice(-400);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++)
      if (((s[j].value / s[i].value - 1) * 100).toFixed(d) === pct.toFixed(d)) return true;
  }
  return false;
}

if (process.argv[1] && process.argv[1].endsWith("verify.mjs")) {
  let dirs = process.argv.slice(2);
  if (!dirs.length) {
    dirs = fs.readdirSync(path.join(HOME, "data/runs")).sort().map(r => path.join(HOME, "data/runs", r));
    const cd = path.join(ROOT, "docs/examples/cards");
    if (fs.existsSync(cd)) dirs.push(...fs.readdirSync(cd).map(c => path.join(cd, c)).filter(c => fs.existsSync(path.join(c, "card.json"))));
  }
  let bad = 0;
  for (const d of dirs) {
    const { problems, skipped } = fs.existsSync(path.join(d, "card.json")) ? await verifyCard(d) : verifyRun(d);
    console.log(`${problems.length ? "FAIL" : "PASS"}  ${path.basename(d)}${skipped.length ? `  (${skipped.length} not recomputable: ${skipped.join("; ")})` : ""}`);
    for (const p of problems) console.log("   - " + p);
    if (problems.length) bad++;
  }
  process.exit(bad ? 1 : 0);
}
