// Plain-English morning briefing ("digest"). Code gathers stories and checks Claude's lines; Claude only writes the lines.
// Usage:
//   node scripts/digest.mjs prep [hours] [--fetch] [--again]  -> data/digest/<date>/stories.txt + stories.json: stories of
//                                          the last 24h not shown before (data/state/shown.json); --fetch first downloads
//                                          the last 24h for every search; --again redoes the latest news (after a like);
//                                          --fresh ignores what was shown before (a first-day view of the last 24h)
//   (Claude writes data/digest/<date>/lines.json, see the skill)
//   node scripts/digest.mjs build <dir>    -> checks lines.json, then writes digest.md (chat) and digest.html (page)
// Checks (build refuses on any problem, nothing written):
//   - every line points to real story ids of the SAME item
//   - at most MAX_LINES lines per item, at most MAX_WORDS words per line
//   - every number in a line appears in its stories' headlines (or their dates), within 2% (so "$50K" may stand for "$50,000")
//   - no advice wording
import fs from "node:fs";
import path from "node:path";
import { fetchPrices, computePrice, priceLine, shortPrice, priceSources, longSeries } from "./prices.mjs";
import { lastTimeLine, lastTimeDeep, lastTimeCases, rateLine, rateDeep, rateCases, confirmHit, eventOutcomes, eventLine, eventDeep, eventCases, MAX_PAST } from "./last_time.mjs";
import { topicsOfDay } from "./topics.mjs";
import { baselineDays } from "./headlines.mjs";
import { slug, isNotNews, searchQuery, parseItems } from "./news_counts.mjs";
import { loadWatchlist, HOME, newsEdition } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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
// ---------- what the user has already seen ----------
// data/state/shown.json: { builds: [{ at, urls: [every story url shown to Claude that time], lines: [{ item, text }] }] }
// Each build remembers every story that was in that day's list (not only the ones with a line), so the next news has
// only stories that came out since. Kept 7 days.
export const SHOWN_DAYS = 7;
export function shownFile() { return path.join(HOME, "data/state/shown.json"); }
export function loadShown(f = shownFile()) { try { const s = JSON.parse(fs.readFileSync(f, "utf8")); return Array.isArray(s.builds) ? s : { builds: [] }; } catch { return { builds: [] }; } }
// pure: what to leave out and what was said last time. again = redo the latest news (after a like/dislike)
export function seenBefore(shown, again = false) {
  const prior = again ? shown.builds.slice(0, -1) : shown.builds;
  const last = prior.at(-1);
  return { urls: new Set(prior.flatMap(b => b.urls)), since: last ? last.at : null, told: last ? last.lines : [] };
}
// pure: add this build (replacing a build of the same news), drop builds older than SHOWN_DAYS
export function addShown(shown, prep, lines, nowMs) {
  const urls = prep.items.flatMap(i => i.stories.map(s => s.url));
  const told = prep.items.flatMap(i => (lines.items[i.id] || []).map(l => ({ item: i.name, text: l.text })));
  const keep = shown.builds.filter(b => b.at !== prep.generated_at && nowMs - Date.parse(b.at) < SHOWN_DAYS * 864e5);
  return { builds: [...keep, { at: prep.generated_at, urls, lines: told }] };
}

export const MAX_HOURS = 7 * 24, MAX_STORIES = 150;
// pure: the window in hours. asked: the user's number of hours (or null); gap: ms since they last asked (or null)
export function catchUpHours(asked, gap) {
  if (asked) return Math.min(Math.max(Math.round(asked), 1), MAX_HOURS);
  if (gap && gap > 24 * 3600e3) return Math.min(Math.ceil(gap / 3600e3), MAX_HOURS);
  return 24;
}
// pure: the calendar days (UTC, oldest first) to fetch one by one, beyond the last 24 hours the normal search covers
export function missedDays(nowMs, hours) {
  if (hours <= 24) return [];
  const out = [];
  for (let t = nowMs - hours * 3600e3; t < nowMs - 24 * 3600e3 + 864e5; t += 864e5) {
    const d = new Date(Math.min(t, nowMs - 24 * 3600e3)).toISOString().slice(0, 10);
    if (!out.includes(d)) out.push(d);
  }
  return out;
}
export function prepStories(feed, watchlist, nowMs, hours = 24, seen = { urls: new Set(), since: null, told: [] }) {
  const byItem = {};
  for (const i of watchlist.items) byItem[i.id] = [];
  for (const st of Object.values(feed.stories || {})) {
    if (nowMs - Date.parse(st.published) > hours * 3600e3 || Date.parse(st.published) > nowMs + 3600e3) continue;
    if (isNotNews(st.title)) continue; // price widgets etc. saved before that filter existed
    if (seen.urls.has(st.url)) continue; // already shown last time
    for (const item of new Set(st.matches.map(m => m.item))) if (byItem[item]) byItem[item].push(st);
  }
  const out = { generated_at: new Date(nowMs).toISOString().replace(/\.\d+Z$/, "Z"), hours, since: seen.since, told: seen.told, items: [] };
  for (const i of watchlist.items) {
    const list = byItem[i.id].sort((a, b) => (a.published < b.published ? 1 : -1))
      .filter((s, n, all) => all.length <= MAX_STORIES || Math.floor(n * MAX_STORIES / all.length) !== Math.floor((n - 1) * MAX_STORIES / all.length)) // long windows: an even sample over time
      .map((s, n) => ({ id: `${i.id}-${n + 1}`, title: s.title, outlet: s.outlet, url: s.url, published: s.published }));
    out.items.push({ id: i.id, name: i.name, stories: list });
  }
  return out;
}
export function storiesText(prep) {
  const told = (prep.told || []).length ? `ALREADY TOLD THE USER (${whenText(prep.since)}). Don't repeat these. Mention one again only if a story below adds
something new, and say what is new.\n${prep.told.map(t => `- ${t.item}: ${t.text}`).join("\n")}\n\n` : "";
  const big = i => (i.price && i.price.last_time ? ` — BIG DAY: ${i.price.last_time.direction} ${Math.abs(i.price.last_time.move)}%, one of its biggest daily moves` : "") +
    (i.price && i.price.rate_history ? ` — the US Fed ${i.price.rate_history.direction === "up" ? "raised" : "cut"} rates ${i.price.rate_history.date}` : "");
  return told + "Story times below are UTC.\n\n" + prep.items.map(i => `## ${i.name} (item id: ${i.id}) — ${i.stories.length} stories${big(i)}\n` +
    ((i.topics && i.topics.topics) || []).map(x => `TOPIC FLAG (shown by the page, don't repeat the numbers): ${topicLine(x, i.name)}\n`).join("") +
    (i.stories.length ? i.stories.map(s => `[${s.id}] ${s.published.slice(0, 16).replace("T", " ")} | ${s.title} | ${s.outlet}`).join("\n") : "(none)")).join("\n\n") + "\n";
}

// ---------- check ----------
// ---------- names ----------
const NAME_SKIP = new Set(("jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august " +
  "september october november december monday tuesday wednesday thursday friday saturday sunday ceo cfo cto coo").split(" "));
// lower-case words of a text, possessives and dots removed ("Webb's" -> webb, "U.S." -> us); hyphens split
export const nameWords = t => t.normalize("NFC").replace(/[’']s\b/g, "").replace(/\./g, "").split(/[^\p{L}\p{M}\p{N}&]+/u).filter(Boolean).map(w => w.toLowerCase());
// the names in a line: words starting with a capital (not the first word, unless it is an acronym), months/days skipped
const STARTERS = new Set("the a an this that these those its his her their our new top big last next more most some many two three few one".split(" "));
export function lineNames(text) {
  const toks = text.normalize("NFC").replace(/[’']s\b/g, "").replace(/\b([A-Z])\.(?=[A-Z]\.)/g, "$1").replace(/\./g, (m, i, s) => /[A-Z]/.test(s[i - 1] || "") && /[A-Z]/.test(s[i + 1] || "") ? "" : m)
    .split(/[^\p{L}\p{M}\p{N}&]+/u).filter(Boolean);
  // the first word counts when it is an acronym, or starts a two-word name ("Real Madrid", "Max Verstappen");
  // a one-word name at the very start ("Waymo is...") can't be told from "Scientists say..." and is not checked
  const firstIsName = w => /^\p{Lu}{2,}$/u.test(w) || (toks[1] && /^\p{Lu}/u.test(toks[1]) && !STARTERS.has(w.toLowerCase()));
  return toks.filter((w, i) => /^\p{Lu}/u.test(w) && (i > 0 || firstIsName(w)) && !NAME_SKIP.has(w.toLowerCase()));
}
// same name allowing small spelling changes: Japan/Japanese, Europe/European, Venezuela/Venezuelans, Man/Manchester
export const sameName = (a, b) => { a = a.toLowerCase(); b = b.toLowerCase(); if (a === b) return true;
  if (a.length >= 3 && b.startsWith(a)) return true; // short forms: "Man" City = Manchester City
  if (a.length < 4 || b.length < 4) return false; const n = Math.max(4, Math.min(a.length, b.length) - 2); return a.slice(0, n) === b.slice(0, n); };

// "top": up to MAX_TOP of the day's biggest lines, as pointers to lines already checked below ({ item, line })
export const MAX_TOP = 3;
export function checkTop(prep, lines) {
  const top = lines.top; if (top === undefined) return [];
  if (!Array.isArray(top)) return ["top: must be a list of { item, line }"];
  const problems = [], seen = new Set();
  if (top.length > MAX_TOP) problems.push(`top: ${top.length} lines, max ${MAX_TOP}`);
  top.forEach((t, n) => {
    const arr = (lines.items || {})[t && t.item];
    if (!Array.isArray(arr) || !Number.isInteger(t.line) || t.line < 1 || t.line > arr.length) problems.push(`top ${n + 1}: no line ${t && t.line} in item "${t && t.item}"`);
    else if (seen.has(t.item + ":" + t.line)) problems.push(`top ${n + 1}: the same line twice`);
    seen.add(t && t.item + ":" + t.line);
  });
  return problems;
}

export function checkLines(prep, lines, maxLines = MAX_LINES) {
  const problems = [];
  const items = Object.fromEntries(prep.items.map(i => [i.id, i]));
  for (const [itemId, arr] of Object.entries(lines.items || {})) {
    const item = items[itemId];
    if (!item) { problems.push(`unknown item "${itemId}"`); continue; }
    if (!Array.isArray(arr)) { problems.push(`${itemId}: must be a list of lines`); continue; }
    if (arr.length > maxLines) problems.push(`${itemId}: ${arr.length} lines, max ${maxLines}${maxLines < MAX_LINES ? " (the user's level or length setting)" : ""}`);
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
      // names (capitalized words, acronyms) must be in its headlines too (or their outlets, or the item's own name)
      const known = [...src.flatMap(s => [...nameWords(s.title), ...nameWords(s.outlet || "")]), ...nameWords(item.name)]; // "the WSJ reports" is fine
      for (const nm of lineNames(l.text)) if (!known.some(k => sameName(nm, k))) problems.push(`${where}: name "${nm}" is not in its headlines ("${l.text}")`);
    });
  }
  for (const i of prep.items) if (!(i.id in (lines.items || {}))) problems.push(`item "${i.id}" missing (use [] if nothing is worth a line)`);
  return problems;
}

// ---------- topic flag ----------
export const MAX_TOPICS = 2, NEW_AFTER_DAYS = 7;
// numbers only (pure): today's sample vs the stored daily samples
export function computeTopics(today, history, nowMs, query) {
  const r = topicsOfDay(today, baselineDays(history, nowMs), query);
  return { query, status: r.status, base_days: r.base_days || 0, topics: r.topics.slice(0, MAX_TOPICS) };
}
// "new" = not flagged for this search in the last NEW_AFTER_DAYS days (pure; updates the seen map)
export function markNew(t, seen, today) {
  const s = seen[t.query] ||= {};
  for (const x of t.topics) {
    const last = s[x.term];
    x.new = !last || (Date.parse(today) - Date.parse(last)) / 864e5 > NEW_AFTER_DAYS;
    s[x.term] = today;
  }
  return t;
}
export function topicLine(x, name) {
  const pct = v => v * 100 < 1 ? "under 1%" : Math.round(v * 100) + "%";
  return x.new ? `⚡ New today: "${x.term}" is in ${pct(x.share)} of ${name} headlines (usually ${pct(x.base_share)}).`
               : `Still big: "${x.term}" is in ${pct(x.share)} of ${name} headlines (usually ${pct(x.base_share)}).`;
}
export function checkTopics(prep, rawDir) {
  const problems = [];
  for (const i of prep.items) {
    if (!i.topics) continue;
    const q = i.topics.query, tf = path.join(rawDir, `today_${slug(q)}.json`), hf = path.join(rawDir, `headlines_${slug(q)}.json`);
    if (!fs.existsSync(tf) || !fs.existsSync(hf)) { problems.push(`${i.id}: topic downloads missing`); continue; }
    const re = computeTopics(readJson(tf).items, readJson(hf), Date.parse(prep.generated_at), q);
    const strip = t => JSON.stringify({ ...t, topics: t.topics.map(({ new: _, ...x }) => x) });
    if (strip(re) !== strip(i.topics)) problems.push(`${i.id}: topics ${strip(i.topics)} do not match the saved downloads (${strip(re)})`);
  }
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

// ---------- step 3: "history" in lines.json (one big event a day, past dates suggested by Claude) ----------
// { "line": {"item": "bitcoin", "line": 1}, "event": "big crypto exchange hacks", "items": ["bitcoin"],
//   "words": ["hack", "stolen", "theft"], "past": [{ "date": "2025-02-21", "name": "Bybit" }, ...] }
const dayAdd = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export function checkHistoryRequest(prep, lines, watchlist) {
  const h = lines.history, problems = [];
  if (!h) return problems;
  const today = prep.generated_at.slice(0, 10), priced = new Set(watchlist.items.filter(i => i.price).map(i => i.id));
  if (!h.line || !(lines.items[h.line.item] || [])[h.line.line - 1]) problems.push("history.line must point to a line you wrote ({item, line})");
  if (typeof h.event !== "string" || h.event.split(/\s+/).length > 6 || !h.event.trim()) problems.push("history.event: what kind of event, plural, at most 6 words (\"big crypto exchange hacks\")");
  if (!Array.isArray(h.items) || !h.items.length || h.items.some(x => !priced.has(x))) problems.push("history.items: ids of items with a price that this event is about");
  if (!Array.isArray(h.words) || !h.words.length || h.words.some(w => typeof w !== "string" || !w.trim())) problems.push("history.words: words a headline about such an event uses (\"hack\", \"stolen\")");
  if (!Array.isArray(h.past) || !h.past.length || h.past.length > MAX_PAST) problems.push(`history.past: 1-${MAX_PAST} past events`);
  else for (const e of h.past) if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || "") || e.date >= dayAdd(today, -31) || typeof e.name !== "string" || !e.name.trim()) problems.push(`history.past: ${JSON.stringify(e)} needs a "date" (YYYY-MM-DD, over a month ago) and a "name"`);
  return problems;
}
const eventFile = (rawDir, k) => path.join(rawDir, `event_${k}.xml`);
// pure: the confirmed past events from the saved searches; refuses if a search is missing
export function confirmedPast(lines, rawDir) {
  const h = lines.history, idx = path.join(rawDir, "events.json");
  if (!fs.existsSync(idx)) return { problems: ["history: run `digest.mjs history <folder>` first (it checks each past date in Google News)"] };
  const saved = JSON.parse(fs.readFileSync(idx, "utf8"));
  if (JSON.stringify(saved.past) !== JSON.stringify(h.past) || JSON.stringify(saved.words) !== JSON.stringify(h.words)) return { problems: ["history changed since it was checked: run `digest.mjs history <folder>` again"] };
  const past = [];
  h.past.forEach((e, k) => {
    const f = eventFile(rawDir, k); if (!fs.existsSync(f)) return;
    const hit = confirmHit(parseItems(fs.readFileSync(f, "utf8")), e.name, h.words);
    if (hit) past.push({ date: e.date, name: e.name, proof: { title: hit.title, outlet: hit.outlet, url: hit.url } });
  });
  return { problems: [], past };
}
// pure: per item, what it did a month after each confirmed event
export function eventHistory(prep, lines, watchlist, rawDir) {
  if (!lines.history) return { problems: [], events: {} };
  const { problems, past } = confirmedPast(lines, rawDir);
  if (problems.length) return { problems, events: {} };
  const events = {}, asOf = prep.generated_at.slice(0, 10);
  for (const id of lines.history.items) { const it = watchlist.items.find(i => i.id === id); events[id] = eventOutcomes(longSeries(it, rawDir), past, asOf); }
  return { problems: [], events, event: lines.history.event };
}

// ---------- render ----------
// items with no lines and no History line (an item with a History line has its own section)
const quietOnPage = (prep, lines, ev) => prep.items.filter(i => !(lines.items[i.id] || []).length &&
  !(i.price && !i.price.error && (lastTimeLine(i.price.last_time, i.name) || rateLine(i.price.rate_history, i.name))) &&
  !(ev && ev.events && eventLine(ev.events[i.id], ev.event, i.name)));
function eventHtml(ev, i) {
  const e = ev && ev.events ? ev.events[i.id] : null;
  if (!e) return "";
  const l = eventDeep(e, ev.event, i.name);
  if (!l) return `<div class="skip">Only ${e.cases.length} past ${esc(ev.event)} could be confirmed with prices: too few to compare.</div>`;
  return `<div class="hist">${esc(l)}<details><summary>every case, with the headline that proves the date</summary><ul>${eventCases(e).map(c => `<li>${esc(c.text)}: <a href="${esc(c.proof.url)}" target="_blank" rel="noopener">${esc(c.proof.title)}</a> <span>${esc(c.proof.outlet)}</span></li>`).join("")}</ul><div>Past events were suggested by Claude and kept only if a headline from that day confirms them. Some real ones may be missing.</div></details></div>`;
}
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// the user's own local day (they read it in the morning where they live)
const dayName = iso => { const d = new Date(iso); return `${DAYS[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`; };
const localDate = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// "Dec 12, 08:05" in the user's own time zone
export const whenText = iso => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const windowText = prep => prep.since && Date.parse(prep.generated_at) - Date.parse(prep.since) <= prep.hours * 3600e3
  ? `New since you last asked (${whenText(prep.since)})` : prep.hours >= 48 ? `Last ${Math.round(prep.hours / 24)} days` : `Last ${prep.hours} hours`;
// simple mode (default): the price alone next to the name ("Silver · $43.29"); the full line (moves, source, date)
// is in detailed mode and always on the page. A price over 3 days old still says how old.
// simple: no links, sources or times in the chat (they are on the page and "links" gives them); a catch-up says how
// many days it covers. One plain topic flag, only on an item that has lines.
export function plainFlags(flags) {
  const fresh = flags.filter(x => x.new);
  return fresh.filter(x => !fresh.some(y => y !== x && y.term.length > x.term.length && y.term.includes(x.term))).slice(0, 1);
}
export const plainTopicLine = x => `⚡ Lots of news today about "${x.term}".`;
export function renderMd(prep, lines, { detailed = false, ev = null } = {}) {
  const sub = detailed ? `${windowText(prep)}. Tap a line's link to read the original.` : prep.hours >= 48 && !(prep.since && Date.parse(prep.generated_at) - Date.parse(prep.since) <= prep.hours * 3600e3) ? `Catching up on the last ${Math.round(prep.hours / 24)} days.` : "";
  let md = `# Your news: ${dayName(prep.generated_at)}\n${sub ? `_${sub}_\n` : ""}`;
  const link = (i, l) => { if (!detailed) return ""; const first = i.stories.find(s => s.id === l.stories[0]); return ` [read](${first.url})${l.stories.length > 1 ? ` (+${l.stories.length - 1} more)` : ""}`; };
  const top = (lines.top || []).map(t => { const i = prep.items.find(x => x.id === t.item); return { i, l: lines.items[t.item][t.line - 1] }; });
  if (top.length) md += `\n## Top today\n` + top.map(({ i, l }, n) => `${n + 1}. ${i.name}: ${l.text}${link(i, l)}`).join("\n") + "\n";
  const quiet = [];
  for (const i of prep.items) {
    const arr = lines.items[i.id] || [], all = (i.topics && i.topics.topics) || [];
    const flags = detailed ? all : arr.length ? plainFlags(all) : [];
    // simple: a quiet item is only named in the "Nothing new" line, with its price ("Silver $43.29")
    // a big day with enough history gets its own "History:" line (made by code, recomputed at build)
    const ok = i.price && !i.price.error;
    const evi = ev && ev.events ? ev.events[i.id] : null;
    const hist = [ok ? (detailed ? lastTimeDeep : lastTimeLine)(i.price.last_time, i.name) : null, ok ? (detailed ? rateDeep : rateLine)(i.price.rate_history, i.name) : null,
      evi ? (detailed ? eventDeep : eventLine)(evi, ev.event, i.name) : null].filter(Boolean).join("_\n_") || null;
    if (!arr.length && !hist) quiet.push(!detailed && i.price ? `${i.name} ${shortPrice(i.price, Date.parse(prep.generated_at))}` : i.name);
    if (!arr.length && !hist && (!detailed || (!i.price && !flags.length))) continue;
    if (detailed || !i.price) { md += `\n**${i.name}**\n`; if (i.price) md += `_${priceLine(i.price, Date.parse(prep.generated_at))}_\n`; }
    else md += `\n**${i.name}** · ${shortPrice(i.price, Date.parse(prep.generated_at))}\n`;
    for (const x of flags) md += `${detailed ? topicLine(x, i.name) : plainTopicLine(x)}\n`;
    for (const l of arr) md += `- ${l.text}${link(i, l)}\n`;
    if (hist) md += `_${hist}_\n`;
  }
  if (quiet.length) md += `\n_Nothing new worth your time: ${quiet.join(", ")}._\n`;
  return md;
}

export function renderHtml(prep, lines, { detailed = false, ev = null } = {}) {
  const sections = prep.items.map(i => {
    const arr = lines.items[i.id] || [], byId = Object.fromEntries(i.stories.map(s => [s.id, s]));
    const used = new Set(arr.flatMap(l => l.stories));
    if (!arr.length && !i.price && !((i.topics && i.topics.topics) || []).length) return ""; // (an item with a price always has a section)
    const body = arr.length ? arr.map(l => `<li><div class="line">${esc(l.text)}</div><details><summary>${l.stories.length} source${l.stories.length > 1 ? "s" : ""}</summary><ul>${
      l.stories.map(id => byId[id]).map(s => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a> <span>${esc(s.outlet)}</span></li>`).join("")}</ul></details></li>`).join("")
      : "";
    const now = Date.parse(prep.generated_at);
    const head = i.price && !detailed ? `<h2>${esc(i.name)} <span class="sp">${esc(shortPrice(i.price, now))}</span></h2>` : `<h2>${esc(i.name)}</h2>${i.price ? `<div class="price">${esc(priceLine(i.price, now))}</div>` : ""}`;
    const src = i.price && !detailed && !i.price.error ? ` · price: ${esc(priceSources([i.price]))}` : "";
    const lt = i.price && !i.price.error ? i.price.last_time : null, ltl = lastTimeDeep(lt, i.name);
    const histHtml = ltl ? `<div class="hist">${esc(ltl)}<details><summary>every case (${esc(lt.source)})</summary><ul>${lastTimeCases(lt).map(c => `<li>${esc(c)}</li>`).join("")}</ul></details></div>`
      : lt && !lt.enough ? `<div class="skip">A big day, but only ${lt.cases.length} similar days in its history: too few to compare.</div>` : "";
    const rh = i.price && !i.price.error ? i.price.rate_history : null, rhl = rateDeep(rh, i.name);
    const rateHtml = rhl ? `<div class="hist">${esc(rhl)}<details><summary>every case (${esc(rh.source)})</summary><ul>${rateCases(rh).map(c => `<li>${esc(c)}</li>`).join("")}</ul></details></div>`
      : rh && !rh.enough ? `<div class="skip">${esc(rh.bank)} changed rates, but only ${rh.cases.length} similar changes in this item's history: too few to compare.</div>` : "";
    return `<section>${head}${((i.topics && i.topics.topics) || []).map(x => `<div class="topic${x.new ? " new" : ""}">${esc(topicLine(x, i.name))}</div>`).join("")}<ul class="lines">${body}</ul>${histHtml}${rateHtml}${eventHtml(ev, i)}<div class="skip">${i.stories.length} stories read, ${i.stories.length - used.size} not shown (repeats, smaller stories, or not about ${esc(i.name)})${src}</div></section>`;
  }).join("");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>My Personal Newslist: ${esc(dayName(prep.generated_at))}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0e1116;color:#e8edf3;font:17px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:640px;margin:0 auto;padding:22px 18px 40px}h1{font-size:24px;margin:0}h1 b{color:#f2b84b}.sub{color:#9aa5b1;font-size:14px;margin:4px 0 8px}
section{border-top:1px solid #2a313c;padding:14px 0 6px}h2{font-size:15px;letter-spacing:.08em;text-transform:uppercase;color:#f2b84b;margin:0 0 6px}
ul.lines{list-style:none;margin:0;padding:0}ul.lines>li{padding:7px 0}.line{font-weight:600}.line.quiet{font-weight:400;color:#9aa5b1}
details{font-size:13px;color:#9aa5b1;margin-top:2px}summary{cursor:pointer}details ul{margin:6px 0 0;padding-left:18px}details a{color:#c9d1d9}details span{color:#6e7681}
.sp{color:#c9d1d9;font-weight:400}.hist{font-size:14px;color:#c9d1d9;margin:4px 0 6px;font-style:italic}.price{color:#c9d1d9;font-size:14px;margin:-2px 0 6px}.topic{font-size:14px;color:#9aa5b1;margin:0 0 6px}.topic.new{color:#f2b84b;font-weight:600}.skip{color:#6e7681;font-size:12.5px;margin:4px 0 6px}.top ol{margin:0;padding-left:22px}.top li{padding:4px 0;font-weight:600}.top b{color:#f2b84b}footer{color:#6e7681;font-size:12px;margin-top:18px}
</style></head><body><main>
<h1><b>My Personal Newslist</b></h1>
<div class="sub">${esc(dayName(prep.generated_at))} · ${esc(windowText(prep).toLowerCase())}</div>
${(lines.top || []).length ? `<section class="top"><h2>Top today</h2><ol>${lines.top.map(t => `<li><b>${esc(prep.items.find(x => x.id === t.item).name)}:</b> ${esc(lines.items[t.item][t.line - 1].text)}</li>`).join("")}</ol></section>` : ""}
${sections}
${quietOnPage(prep, lines, ev).length ? `<section><div class="line quiet">Nothing new worth your time: ${esc(quietOnPage(prep, lines, ev).map(i => i.name).join(", "))}.</div></section>` : ""}
<footer>Lines are short rewrites of real headlines (Google News search). Every number in a line was checked against its headlines. Open "sources" to see the originals.</footer>
</main></body></html>
`;
}

// ---------- CLI ----------
if (process.argv[1] && process.argv[1].endsWith("digest.mjs")) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "prep") {
    // the window: what the user asked for (prep 72 = 3 days), else since they last asked if that is over a day ago
    // (up to 7 days: "what did I miss?"), else the last 24 hours
    const fresh = process.argv.includes("--fresh");
    const shownBefore = fresh ? { urls: new Set(), since: null, told: [] } : seenBefore(loadShown(), process.argv.includes("--again"));
    const now = Date.now(), lastAt = shownBefore.since;
    const hours = catchUpHours(+arg || null, lastAt ? now - Date.parse(lastAt) : null);
    const feedFile = path.join(HOME, "data/state/feed.json");
    const todaySample = {};
    const PAUSE = 2000; // between Google News searches (proved 2026-12-26: 41 searches 2 s apart, none refused)
    if (process.argv.includes("--fetch")) {
      // the morning run: get the last 24 hours for every search (Google gives at most 100 per search, a sample of the day),
      // saved for the feed; the main search's sample is also today's input for the topic flag
      const { fetchWindow, addToFeed } = await import("./live_count.mjs");
      const wl = loadWatchlist();
      for (const i of wl.items) for (const q of [...(i.news_queries || []), ...(i.themes || [])]) {
        try { const got = await fetchWindow(q, 24); addToFeed(got, { item: i.id, query: q }, new Date().toISOString().replace(/\.\d+Z$/, "Z"));
          if (q === (i.news_queries || [])[0]) todaySample[i.id] = { query: q, fetched_at: new Date(now).toISOString(), items: got.map(g => ({ t: g.title, o: g.outlet })) };
          console.error(`fetched "${q}": ${got.length}${got.length >= 100 ? " (Google's cap: a 100-story sample of the day)" : ""}`); }
        catch (e) { console.error(`fetch failed for "${q}": ${e.message}`); }
        await new Promise(r => setTimeout(r, PAUSE));
      }
      // days away: one search per missed day (Google gives 100 per search; a week-long search skips whole days)
      const days = missedDays(now, hours);
      if (days.length) {
        const { fetchDayItems } = await import("./headlines.mjs");
        const searches = wl.items.reduce((n, i) => n + (i.news_queries || []).length + (i.themes || []).length, 0);
        console.error(`catching up ${days.length} more day(s): about ${Math.ceil(days.length * searches * 2.5 / 60)} min more (longer if Google asks us to slow down)`);
        for (const i of wl.items) for (const q of [...(i.news_queries || []), ...(i.themes || [])]) for (const d of days) {
          try { const got = await fetchDayItems(q, d); addToFeed(got, { item: i.id, query: q }, new Date().toISOString().replace(/\.\d+Z$/, "Z")); }
          catch (e) { console.error(`fetch failed for "${q}" on ${d}: ${e.message} (left as a gap)`); }
          await new Promise(r => setTimeout(r, PAUSE));
        }
      }
    }
    if (!fs.existsSync(feedFile)) { console.error("No saved stories yet. Run this again with --fetch: node \"" + fileURLToPath(import.meta.url) + "\" prep --fetch"); process.exit(1); }
    const prep = prepStories(readJson(feedFile), loadWatchlist(), now, hours, shownBefore);
    // one folder per news: a second ask the same day gets "<date>_HHMM", so the earlier news and its page stay
    // (--again redoes the latest folder in place)
    const day = path.join(HOME, "data/digest", localDate(now));
    const latest = [day, ...(fs.existsSync(path.dirname(day)) ? fs.readdirSync(path.dirname(day)).filter(n => n.startsWith(localDate(now) + "_")).sort().map(n => path.join(path.dirname(day), n)) : [])].filter(fs.existsSync).at(-1);
    const hm = new Date(now).toTimeString().slice(0, 5).replace(":", "");
    const dir = !latest ? day : process.argv.includes("--again") || !fs.existsSync(path.join(latest, "digest.md")) ? latest : `${day}_${hm}`;
    fs.mkdirSync(dir, { recursive: true });
    const prices = await fetchPrices(loadWatchlist(), dir);
    for (const i of prep.items) i.price = prices[i.id] || null;
    // topic flag: today's sample vs the stored daily samples (downloaded the first time, ~4 min per item)
    const { fillHistory, baselineDays: baseDays, startBackground } = await import("./headlines.mjs");
    const { TOPIC_RULE } = await import("./topics.mjs");
    const short = [];
    const seenFile = path.join(HOME, "data/state/topics_seen.json"), seen = fs.existsSync(seenFile) ? readJson(seenFile) : {};
    fs.mkdirSync(path.join(dir, "raw"), { recursive: true });
    for (const i of prep.items) {
      const t = todaySample[i.id]; i.topics = null;
      if (!t) continue;
      const h = await fillHistory(t.query, { nowMs: now, quick: true, maxDays: hours > 24 ? 0 : undefined }); // a catch-up run is long enough already
      fs.writeFileSync(path.join(dir, "raw", `today_${slug(t.query)}.json`), JSON.stringify(t));
      fs.writeFileSync(path.join(dir, "raw", `headlines_${slug(t.query)}.json`), JSON.stringify(h));
      i.topics = markNew(computeTopics(t.items, h, Date.parse(prep.generated_at), t.query), seen, localDate(now));
      if (baseDays(h, now).length < TOPIC_RULE.MIN_BASE_DAYS) short.push(t.query);
    }
    // the topic flag still lacks past days: download them in the background, after this news, not before it
    if (short.length && startBackground(short, now)) console.error(`past headlines for the topic flag are downloading in the background (${short.length} search${short.length > 1 ? "es" : ""}, about ${Math.ceil(short.length * 4)} min; the news does not wait)`);
    fs.writeFileSync(seenFile, JSON.stringify(seen, null, 2) + "\n");
    fs.writeFileSync(path.join(dir, "stories.json"), JSON.stringify(prep, null, 2) + "\n");
    const { loadLikes, likesText } = await import("./likes.mjs");
    fs.writeFileSync(path.join(dir, "stories.txt"), likesText(loadLikes(), loadWatchlist().items) + storiesText(prep));
    console.log(dir);
    for (const i of prep.items) {
      console.log(`  ${i.name}: ${i.stories.length} ${i.stories.length === 1 ? "story" : "stories"}${i.price ? " · " + priceLine(i.price, now) : ""}${i.price && i.price.last_time ? " · BIG DAY" : ""}`);
      for (const x of (i.topics && i.topics.topics) || []) console.log(`    ${topicLine(x, i.name)}`);
      if (i.topics && i.topics.status === "LEARNING") console.log(`    (topic flag: not enough past days yet)`);
    }
  } else if (cmd === "build") {
    const dir = path.resolve(arg);
    const prep = readJson(path.join(dir, "stories.json")), lines = readJson(path.join(dir, "lines.json"));
    const { loadLikes } = await import("./likes.mjs");
    const { maxLinesFor, isDeep } = await import("./likes.mjs");
    const likes = loadLikes();
    const ev = eventHistory(prep, lines, loadWatchlist(), path.join(dir, "raw"));
    const problems = [...checkHistoryRequest(prep, lines, loadWatchlist()), ...ev.problems, ...checkLines(prep, lines, maxLinesFor(likes)), ...checkTop(prep, lines), ...checkPrices(prep, loadWatchlist(), path.join(dir, "raw")), ...checkTopics(prep, path.join(dir, "raw"))];
    if (problems.length) { console.error("REFUSED, nothing written:\n- " + problems.join("\n- ")); process.exit(1); }
    fs.writeFileSync(path.join(dir, "digest.md"), renderMd(prep, lines, { detailed: isDeep(likes), ev }));
    fs.writeFileSync(path.join(dir, "digest.html"), renderHtml(prep, lines, { detailed: isDeep(likes), ev }));
    fs.mkdirSync(path.dirname(shownFile()), { recursive: true });
    fs.writeFileSync(shownFile(), JSON.stringify(addShown(loadShown(), prep, lines, Date.now())));
    console.log(`wrote ${dir}/digest.md and digest.html`);
  } else if (cmd === "history") {
    // check each past date Claude suggested in Google News (a day either side), save every search for the build
    const dir = path.resolve(arg), rawDir = path.join(dir, "raw");
    const prep = readJson(path.join(dir, "stories.json")), lines = readJson(path.join(dir, "lines.json"));
    const problems = checkHistoryRequest(prep, lines, loadWatchlist());
    if (!lines.history) problems.push('lines.json has no "history"');
    if (problems.length) { console.error("REFUSED:\n- " + problems.join("\n- ")); process.exit(1); }
    const h = lines.history;
    fs.mkdirSync(rawDir, { recursive: true });
    console.log(`checking ${h.past.length} past "${h.event}" in Google News (about 3 seconds each)...`);
    for (const [k, e] of h.past.entries()) {
      const url = `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery(`${e.name} ${h.words[0]}`))}+after:${dayAdd(e.date, -1)}+before:${dayAdd(e.date, 2)}&${newsEdition()}`;
      let text = "";
      for (const wait of [30, 90, null]) { const res = await fetch(url); if (res.ok) { text = await res.text(); break; } if (wait === null) break; await new Promise(z => setTimeout(z, wait * 1000)); }
      fs.writeFileSync(eventFile(rawDir, k), text);
      const hit = text && confirmHit(parseItems(text), e.name, h.words);
      console.log(`  ${e.date} ${e.name}: ${hit ? `confirmed by "${hit.title}" (${hit.outlet})` : "NOT confirmed (left out)"}`);
      await new Promise(z => setTimeout(z, 2500));
    }
    fs.writeFileSync(path.join(rawDir, "events.json"), JSON.stringify({ past: h.past, words: h.words }));
    const { events } = eventHistory(prep, lines, loadWatchlist(), rawDir);
    for (const [id, ev] of Object.entries(events)) console.log(`  ${id}: ${ev ? `${ev.cases.length} usable cases${ev.enough ? "" : " (under 5: no line)"}` : "no long price history: no line"}`);
  } else if (cmd === "links") {
    // "send me the links": each line of a built news with its stories' links (optionally one item)
    const dir = path.resolve(arg), want = process.argv[4];
    const prep = readJson(path.join(dir, "stories.json")), lines = readJson(path.join(dir, "lines.json"));
    if (want && !prep.items.some(i => i.id === want)) { console.error(`no item "${want}" in this news (ids: ${prep.items.map(i => i.id).join(", ")})`); process.exit(1); }
    for (const i of prep.items) {
      if (want && i.id !== want) continue;
      if (!(lines.items[i.id] || []).length) console.log(`${i.name}: no lines in this news (${path.basename(dir)}). If the user means lines from an earlier news, use that folder.`);
      for (const l of lines.items[i.id] || []) {
        console.log(`${i.name}: ${l.text}`);
        for (const id of l.stories) { const st = i.stories.find(x => x.id === id); if (st) console.log(`  ${st.outlet || "link"}: ${st.url}`); }
      }
    }
  } else { console.error("usage: node scripts/digest.mjs prep [hours] | build <dir> | history <dir> | links <dir> [item]"); process.exit(1); }
}
