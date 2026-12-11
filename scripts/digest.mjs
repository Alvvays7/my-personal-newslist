// Plain-English morning briefing ("digest"). Code gathers stories and checks Claude's lines; Claude only writes the lines.
// Usage:
//   node scripts/digest.mjs prep [hours] [--fetch]  -> data/digest/<date>/stories.txt + stories.json (last 24h by default);
//                                          --fetch first downloads the last 24h of news for every search
//   (Claude writes data/digest/<date>/lines.json, see the skill)
//   node scripts/digest.mjs build <dir>    -> checks lines.json, then writes digest.md (chat) and digest.html (page)
// Checks (build refuses on any problem, nothing written):
//   - every line points to real story ids of the SAME item
//   - at most MAX_LINES lines per item, at most MAX_WORDS words per line
//   - every number in a line appears in its stories' headlines (or their dates), within 2% (so "$50K" may stand for "$50,000")
//   - no advice wording
import fs from "node:fs";
import path from "node:path";
import { fetchPrices, computePrice, priceLine } from "./prices.mjs";
import { loadWatchlist } from "./watchlist.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export const MAX_LINES = 5, MAX_WORDS = 16, TOL = 0.02;
const ADVICE = /\b(you should|we recommend|buy now|sell now|time to (buy|sell)|good time to|consider (buying|selling))\b/i;
const readJson = f => JSON.parse(fs.readFileSync(f, "utf8"));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- numbers ----------
// "$50K" -> 50000, "1,001" -> 1001, "2.5 billion" -> 2.5e9, "−3.2%" -> 3.2 (sign ignored: direction words carry it)
const MULT = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, tn: 1e12, trillion: 1e12 };
export function numbers(text) {
  const out = [];
  const re = /(\d[\d,]*(?:\.\d+)?)\s*(k|m|mn|b|bn|t|tn|thousand|million|billion|trillion)?(?:st|nd|rd|th)?\b/gi;
  for (const m of text.matchAll(re)) {
    const raw = m[1].replace(/,/g, "");
    if (!/\d/.test(raw)) continue;
    out.push(+raw * (m[2] ? MULT[m[2].toLowerCase()] : 1));
  }
  return out;
}
const close = (a, b) => a === b || (b !== 0 && Math.abs(a - b) / Math.abs(b) <= TOL);

// ---------- prep ----------
export function prepStories(feed, watchlist, nowMs, hours = 24) {
  const byItem = {};
  for (const i of watchlist.items) byItem[i.id] = [];
  for (const st of Object.values(feed.stories || {})) {
    if (nowMs - Date.parse(st.published) > hours * 3600e3 || Date.parse(st.published) > nowMs + 3600e3) continue;
    for (const item of new Set(st.matches.map(m => m.item))) if (byItem[item]) byItem[item].push(st);
  }
  const out = { generated_at: new Date(nowMs).toISOString().replace(/\.\d+Z$/, "Z"), hours, items: [] };
  for (const i of watchlist.items) {
    const list = byItem[i.id].sort((a, b) => (a.published < b.published ? 1 : -1))
      .map((s, n) => ({ id: `${i.id}-${n + 1}`, title: s.title, outlet: s.outlet, url: s.url, published: s.published }));
    out.items.push({ id: i.id, name: i.name, stories: list });
  }
  return out;
}
export function storiesText(prep) {
  return prep.items.map(i => `## ${i.name} (item id: ${i.id}) — ${i.stories.length} stories\n` +
    (i.stories.length ? i.stories.map(s => `[${s.id}] ${s.published.slice(0, 16).replace("T", " ")} | ${s.title} | ${s.outlet}`).join("\n") : "(none)")).join("\n\n") + "\n";
}

// ---------- check ----------
export function checkLines(prep, lines) {
  const problems = [];
  const items = Object.fromEntries(prep.items.map(i => [i.id, i]));
  for (const [itemId, arr] of Object.entries(lines.items || {})) {
    const item = items[itemId];
    if (!item) { problems.push(`unknown item "${itemId}"`); continue; }
    if (!Array.isArray(arr)) { problems.push(`${itemId}: must be a list of lines`); continue; }
    if (arr.length > MAX_LINES) problems.push(`${itemId}: ${arr.length} lines, max ${MAX_LINES}`);
    const byId = Object.fromEntries(item.stories.map(s => [s.id, s]));
    arr.forEach((l, n) => {
      const where = `${itemId} line ${n + 1}`;
      if (!l.text || !l.text.trim()) { problems.push(`${where}: empty`); return; }
      const words = l.text.trim().split(/\s+/).length;
      if (words > MAX_WORDS) problems.push(`${where}: ${words} words, max ${MAX_WORDS} ("${l.text}")`);
      if (ADVICE.test(l.text)) problems.push(`${where}: reads like advice ("${l.text}")`);
      if (!Array.isArray(l.stories) || !l.stories.length) { problems.push(`${where}: no story ids`); return; }
      const src = l.stories.map(id => byId[id]);
      l.stories.forEach((id, k) => { if (!src[k]) problems.push(`${where}: story "${id}" is not one of ${itemId}'s stories`); });
      if (src.some(s => !s)) return;
      // headline numbers + the stories' years; a day of the month only when written as a date ("Dec 11")
      const allowed = src.flatMap(s => [...numbers(s.title), +s.published.slice(0, 4)]);
      const days = src.map(s => +s.published.slice(8, 10));
      const DATE = /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})\b/g;
      for (const m of l.text.matchAll(DATE)) if (!days.includes(+m[1]) && !allowed.includes(+m[1])) problems.push(`${where}: date day ${m[1]} is not a day of its stories ("${l.text}")`);
      for (const v of numbers(l.text.replace(DATE, ""))) if (!allowed.some(a => close(v, a))) problems.push(`${where}: number ${v} is not in its headlines ("${l.text}")`);
    });
  }
  for (const i of prep.items) if (!(i.id in (lines.items || {}))) problems.push(`item "${i.id}" missing (use [] if nothing is worth a line)`);
  return problems;
}

// every price shown must equal a fresh recompute from the saved downloads
export function checkPrices(prep, watchlist, rawDir) {
  const problems = [], byId = Object.fromEntries(watchlist.items.map(i => [i.id, i]));
  for (const i of prep.items) {
    if (!i.price || i.price.error) continue;
    const re = byId[i.id] ? computePrice(byId[i.id], rawDir) : null;
    if (JSON.stringify(re) !== JSON.stringify(i.price)) problems.push(`${i.id}: price ${JSON.stringify(i.price)} does not match the saved download (${JSON.stringify(re)})`);
  }
  return problems;
}

// ---------- render ----------
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// the user's own local day (they read it in the morning where they live)
const dayName = iso => { const d = new Date(iso); return `${DAYS[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`; };
const localDate = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export function renderMd(prep, lines) {
  let md = `# Your news: ${dayName(prep.generated_at)}\n_Last ${prep.hours} hours. Tap a line's link to read the original._\n`;
  for (const i of prep.items) {
    const arr = lines.items[i.id] || [], byId = Object.fromEntries(i.stories.map(s => [s.id, s]));
    md += `\n**${i.name}**\n`;
    if (i.price) md += `_${priceLine(i.price)}_\n`;
    if (!arr.length) { md += `- Nothing new worth your time.\n`; continue; }
    for (const l of arr) { const first = byId[l.stories[0]]; md += `- ${l.text} [read](${first.url})${l.stories.length > 1 ? ` (+${l.stories.length - 1} more)` : ""}\n`; }
  }
  return md;
}

export function renderHtml(prep, lines) {
  const sections = prep.items.map(i => {
    const arr = lines.items[i.id] || [], byId = Object.fromEntries(i.stories.map(s => [s.id, s]));
    const used = new Set(arr.flatMap(l => l.stories));
    const body = arr.length ? arr.map(l => `<li><div class="line">${esc(l.text)}</div><details><summary>${l.stories.length} source${l.stories.length > 1 ? "s" : ""}</summary><ul>${
      l.stories.map(id => byId[id]).map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a> <span>${esc(s.outlet)}</span></li>`).join("")}</ul></details></li>`).join("")
      : `<li><div class="line quiet">Nothing new worth your time.</div></li>`;
    return `<section><h2>${esc(i.name)}</h2>${i.price ? `<div class="price">${esc(priceLine(i.price))}</div>` : ""}<ul class="lines">${body}</ul><div class="skip">${i.stories.length} stories read, ${i.stories.length - used.size} not shown (repeats, smaller stories, or not about ${esc(i.name)})</div></section>`;
  }).join("");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Receipts: your news, ${esc(dayName(prep.generated_at))}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0e1116;color:#e8edf3;font:17px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:640px;margin:0 auto;padding:22px 18px 40px}h1{font-size:24px;margin:0}h1 b{color:#f2b84b}.sub{color:#9aa5b1;font-size:14px;margin:4px 0 8px}
section{border-top:1px solid #2a313c;padding:14px 0 6px}h2{font-size:15px;letter-spacing:.08em;text-transform:uppercase;color:#f2b84b;margin:0 0 6px}
ul.lines{list-style:none;margin:0;padding:0}ul.lines>li{padding:7px 0}.line{font-weight:600}.line.quiet{font-weight:400;color:#9aa5b1}
details{font-size:13px;color:#9aa5b1;margin-top:2px}summary{cursor:pointer}details ul{margin:6px 0 0;padding-left:18px}details a{color:#c9d1d9}details span{color:#6e7681}
.price{color:#c9d1d9;font-size:14px;margin:-2px 0 6px}.skip{color:#6e7681;font-size:12.5px;margin:4px 0 6px}footer{color:#6e7681;font-size:12px;margin-top:18px}
</style></head><body><main>
<h1><b>Receipts</b>: your news</h1>
<div class="sub">${esc(dayName(prep.generated_at))} · last ${prep.hours} hours</div>
${sections}
<footer>Lines are short rewrites of real headlines (Google News search). Every number in a line was checked against its headlines. Open "sources" to see the originals.</footer>
</main></body></html>
`;
}

// ---------- CLI ----------
if (process.argv[1] && process.argv[1].endsWith("digest.mjs")) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "prep") {
    const now = Date.now(), hours = +arg || 24;
    const feedFile = path.join(ROOT, "data/state/feed.json");
    if (process.argv.includes("--fetch")) {
      // the morning run: get the last 24 hours for every search (Google gives at most 100 per search, newest first),
      // saved for the feed only; the spike counter's numbers are not touched
      const { fetchWindow, addToFeed } = await import("./live_count.mjs");
      const wl = loadWatchlist();
      for (const i of wl.items) for (const q of [...(i.news_queries || []), ...(i.themes || [])]) {
        try { const got = await fetchWindow(q, 24); addToFeed(got, { item: i.id, query: q }, new Date().toISOString().replace(/\.\d+Z$/, "Z"));
          console.error(`fetched "${q}": ${got.length}${got.length >= 100 ? " (Google's cap: the 100 newest)" : ""}`); }
        catch (e) { console.error(`fetch failed for "${q}": ${e.message}`); }
        await new Promise(r => setTimeout(r, 8000));
      }
    }
    if (!fs.existsSync(feedFile)) { console.error("No saved stories yet. Run: node scripts/live_count.mjs"); process.exit(1); }
    const prep = prepStories(readJson(feedFile), loadWatchlist(), now, hours);
    const dir = path.join(ROOT, "data/digest", localDate(now));
    fs.mkdirSync(dir, { recursive: true });
    const prices = await fetchPrices(loadWatchlist(), dir);
    for (const i of prep.items) i.price = prices[i.id] || null;
    fs.writeFileSync(path.join(dir, "stories.json"), JSON.stringify(prep, null, 2) + "\n");
    fs.writeFileSync(path.join(dir, "stories.txt"), storiesText(prep));
    console.log(path.relative(ROOT, dir));
    for (const i of prep.items) console.log(`  ${i.name}: ${i.stories.length} stories${i.price ? " · " + priceLine(i.price) : ""}`);
  } else if (cmd === "build") {
    const dir = path.resolve(arg);
    const prep = readJson(path.join(dir, "stories.json")), lines = readJson(path.join(dir, "lines.json"));
    const problems = [...checkLines(prep, lines), ...checkPrices(prep, loadWatchlist(), path.join(dir, "raw"))];
    if (problems.length) { console.error("REFUSED, nothing written:\n- " + problems.join("\n- ")); process.exit(1); }
    fs.writeFileSync(path.join(dir, "digest.md"), renderMd(prep, lines));
    fs.writeFileSync(path.join(dir, "digest.html"), renderHtml(prep, lines));
    console.log(`wrote ${path.relative(ROOT, dir)}/digest.md and digest.html`);
  } else { console.error("usage: node scripts/digest.mjs prep [hours] | build <dir>"); process.exit(1); }
}
