// Builds the news feed page: one self-contained HTML file, newest stories first, for every watchlist item.
// Usage: node scripts/feed.mjs            -> writes data/feed.html
// Reads (never fetches):
//   data/state/feed.json         stories saved by each 30-minute check (title, outlet, link, time, which search found it)
//   data/runs/*/briefing.json    stories that were fact-checked in a briefing (their label is shown)
//   data/state/live_status.json  news level per search (SPIKE / normal / LEARNING / CANT_TELL / NO_DATA)
// Stories that were never fact-checked are shown as NOT CHECKED. No numbers are computed here.
import fs from "node:fs";
import path from "node:path";
import { articleKey } from "./live_count.mjs";
import { loadWatchlist, HOME } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;

// pure: merge saved stories + checked stories into one sorted list
export function collectStories(feed, briefings) {
  const out = new Map();
  for (const [k, st] of Object.entries((feed && feed.stories) || {}))
    out.set(k, { ...st, matches: [...st.matches], check: null });
  // briefings oldest -> newest, so the newest check wins
  for (const b of briefings) for (const item of b.items || []) for (const n of item.news || []) {
    const k = articleKey(n.title, n.outlet);
    const st = out.get(k) || { title: n.title, outlet: n.outlet, url: n.url, published: n.published.replace(/\.\d+Z$/, "Z"), first_seen: b.generated_at, matches: [], check: null };
    if (!st.matches.some(m => m.item === item.id && m.query === n.query)) st.matches.push({ item: item.id, query: n.query });
    if (n.check && n.check.label !== "NOT CHECKED") st.check = { label: n.check.label, why: n.check.why, run: b.run };
    out.set(k, st);
  }
  return [...out.values()].sort((a, b) => (a.published < b.published ? 1 : a.published > b.published ? -1 : 0));
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function renderFeed({ stories, watchlist, status, builtAt }) {
  const items = watchlist.items.map(i => ({ id: i.id, name: i.name,
    levels: ((status && status.searches) || []).filter(s => s.item === i.id).map(s => ({ query: s.query, status: s.status, ratio: s.ratio ?? null, last24h: s.last24h })) }));
  const data = { builtAt, statusAt: status ? status.generated_at : null, items,
    stories: stories.map(s => ({ t: s.title, o: s.outlet, u: s.url, p: s.published, items: [...new Set(s.matches.map(m => m.item))], q: [...new Set(s.matches.map(m => m.query))], c: s.check })) };
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>My Personal Newslist: news feed</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0e1116;color:#e8edf3;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header{position:sticky;top:0;background:#0e1116ee;backdrop-filter:blur(6px);border-bottom:1px solid #2a313c;padding:12px 16px;z-index:2}
h1{margin:0 0 2px;font-size:18px}h1 b{color:#f2b84b}.sub{color:#9aa5b1;font-size:12.5px}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.chip{border:1px solid #2a313c;background:#161b22;color:#c9d1d9;border-radius:999px;padding:4px 11px;font-size:13px;cursor:pointer}
.chip.on{border-color:#f2b84b;color:#f2b84b}.chip .lv{font-size:11px;margin-left:6px;color:#9aa5b1}.chip .lv.SPIKE{color:#f85149;font-weight:700}
.row{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap}
input,select{background:#161b22;color:#e8edf3;border:1px solid #2a313c;border-radius:8px;padding:6px 9px;font-size:13px}input{flex:1;min-width:160px}
main{max-width:860px;margin:0 auto;padding:6px 16px 40px}
.day{color:#9aa5b1;font-size:12px;letter-spacing:.08em;text-transform:uppercase;margin:18px 0 6px}
.story{display:grid;grid-template-columns:58px 1fr;gap:10px;padding:10px 0;border-bottom:1px solid #1c222b}
.time{color:#9aa5b1;font-size:13px;padding-top:2px}
.title a{color:#e8edf3;text-decoration:none;font-weight:600}.title a:hover{text-decoration:underline}
.meta{color:#9aa5b1;font-size:12.5px;margin-top:3px;display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.tag{background:#161b22;border:1px solid #2a313c;border-radius:5px;padding:0 6px;font-size:11.5px}
.lab{border-radius:5px;padding:0 6px;font-size:11px;font-weight:700;letter-spacing:.03em;border:1px solid}
details{margin-top:4px;font-size:13px;color:#c9d1d9}summary{cursor:pointer;color:#9aa5b1;font-size:12px}
.empty{color:#9aa5b1;padding:30px 0;text-align:center}
footer{max-width:860px;margin:0 auto;padding:0 16px 30px;color:#6e7681;font-size:12px}
</style></head><body>
<header>
  <h1><b>My Personal Newslist</b> news feed</h1>
  <div class="sub" id="sub"></div>
  <div class="chips" id="chips"></div>
  <div class="row"><input id="q" placeholder="Search headlines or outlets" aria-label="Search"><select id="lab" aria-label="Fact-check label"><option value="">All labels</option></select></div>
</header>
<main id="list"></main>
<footer>Source: Google News RSS search, saved by each check (stories older than 7 days drop off). Fact-check labels come from the briefings;
stories not in a briefing show NOT CHECKED. News levels compare the last 24 hours with that search's normal day. Times are shown in your device's time zone.</footer>
<script id="data" type="application/json">${json}</script>
<script>
const D = JSON.parse(document.getElementById("data").textContent);
const LC = {"VERIFIED":"#3fb950","PARTLY VERIFIED":"#d29922","UNVERIFIED":"#9aa5b1","DISPUTED":"#f85149","OPINION":"#a371f7","NOT CHECKED":"#6e7681"};
const LV = {SPIKE:"spike", normal:"normal", LEARNING:"learning", CANT_TELL:"can't tell", NO_DATA:"not enough data"};
const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = (iso, o) => new Date(iso).toLocaleString(undefined, o);
let item = "", q = "", lab = "";
document.getElementById("sub").textContent = D.stories.length + " stories · page built " + fmt(D.builtAt, {month:"short", day:"numeric", hour:"2-digit", minute:"2-digit"}) +
  (D.statusAt ? " · news levels from " + fmt(D.statusAt, {month:"short", day:"numeric", hour:"2-digit", minute:"2-digit"}) : " · no news levels yet");
const chips = document.getElementById("chips");
function drawChips() {
  chips.innerHTML = [{id:"", name:"All", levels:[]}, ...D.items].map(i => {
    const rank = ["SPIKE", "normal", "CANT_TELL", "LEARNING", "NO_DATA"], lv = [...i.levels].sort((a, b) => rank.indexOf(a.status) - rank.indexOf(b.status))[0], sp = lv && lv.status === "SPIKE";
    return '<button class="chip' + (item === i.id ? " on" : "") + '" data-id="' + esc(i.id) + '" title="' + esc(i.levels.map(l => '"' + l.query + '": ' + (LV[l.status] || l.status) + (l.last24h != null ? ", " + l.last24h + " stories in 24h" : "")).join("\\n")) + '">' +
      esc(i.name) + (lv ? '<span class="lv ' + esc(lv.status) + '">' + esc(sp ? "SPIKE" : (LV[lv.status] || lv.status)) + "</span>" : "") + "</button>";
  }).join("");
}
chips.onclick = e => { const b = e.target.closest(".chip"); if (!b) return; item = b.dataset.id; drawChips(); draw(); };
const labs = [...new Set(D.stories.map(s => s.c ? s.c.label : "NOT CHECKED"))];
document.getElementById("lab").innerHTML += labs.map(l => '<option>' + esc(l) + '</option>').join("");
document.getElementById("lab").onchange = e => { lab = e.target.value; draw(); };
document.getElementById("q").oninput = e => { q = e.target.value.toLowerCase(); draw(); };
function draw() {
  const name = Object.fromEntries(D.items.map(i => [i.id, i.name]));
  const rows = D.stories.filter(s => (!item || s.items.includes(item)) && (!lab || (s.c ? s.c.label : "NOT CHECKED") === lab) && (!q || (s.t + " " + s.o).toLowerCase().includes(q)));
  let html = "", lastDay = "";
  for (const s of rows) {
    const day = fmt(s.p, {weekday:"long", month:"short", day:"numeric"});
    if (day !== lastDay) { html += '<div class="day">' + esc(day) + "</div>"; lastDay = day; }
    const L = s.c ? s.c.label : "NOT CHECKED";
    html += '<div class="story"><div class="time">' + esc(fmt(s.p, {hour:"2-digit", minute:"2-digit"})) + '</div><div><div class="title"><a href="' + esc(s.u) + '" target="_blank" rel="noopener">' + esc(s.t) + "</a></div>" +
      '<div class="meta"><span>' + esc(s.o) + "</span>" + s.items.map(i => '<span class="tag">' + esc(name[i] || i) + "</span>").join("") +
      '<span class="lab" style="color:' + LC[L] + ";border-color:" + LC[L] + '">' + esc(L) + "</span></div>" +
      (s.c && s.c.why ? "<details><summary>Why this label</summary>" + esc(s.c.why) + "</details>" : "") + "</div></div>";
  }
  document.getElementById("list").innerHTML = html || '<div class="empty">No stories match.</div>';
}
drawChips(); draw();
</script>
</body></html>
`;
}

export function buildFeed({ out = path.join(HOME, "data/feed.html"), nowMs = Date.now() } = {}) {
  const runsDir = path.join(HOME, "data/runs");
  const briefings = fs.existsSync(runsDir) ? fs.readdirSync(runsDir).sort().map(r => readJson(path.join(runsDir, r, "briefing.json"))).filter(Boolean) : [];
  const stories = collectStories(readJson(path.join(HOME, "data/state/feed.json")), briefings);
  const html = renderFeed({ stories, watchlist: loadWatchlist(), status: readJson(path.join(HOME, "data/state/live_status.json")), builtAt: new Date(nowMs).toISOString() });
  fs.writeFileSync(out, html);
  return { out, count: stories.length };
}

if (process.argv[1] && process.argv[1].endsWith("feed.mjs")) {
  const { out, count } = buildFeed();
  console.log(`wrote ${out} (${count} stories)`);
}
