// Renders a briefing as markdown (the phone message) and a single-file HTML page.
// Usage: node scripts/render.mjs <run-dir or briefing.json> [--draft]
// Refuses if any news item is NOT CHECKED (nothing goes out unchecked), unless --draft.
// Writes briefing.md and briefing.html next to the JSON.
import fs from "node:fs";
import path from "node:path";
import { verifyRun } from "./verify.mjs";

let file = process.argv[2];
if (!file) { console.error("usage: node scripts/render.mjs <run-dir|briefing.json> [--draft]"); process.exit(1); }
if (fs.statSync(file).isDirectory()) file = path.join(file, "briefing.json");
const draft = process.argv.includes("--draft");
const b = JSON.parse(fs.readFileSync(file, "utf8"));
const pre = verifyRun(path.dirname(file), { texts: false });
if (pre.problems.length) { console.error("REFUSED: verification failed:\n- " + pre.problems.join("\n- ")); process.exit(1); }
const unchecked = b.items.flatMap(i => i.news.filter(n => n.check.label === "NOT CHECKED").map(n => `${i.id}: ${n.title}`));
if (unchecked.length && !draft) { console.error(`REFUSED: ${unchecked.length} news item(s) not fact-checked yet:\n- ${unchecked.join("\n- ")}`); process.exit(1); }

const num = v => v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 })
  : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sign = p => (p > 0 ? "+" : "") + p.toFixed(2) + "%";
const when = d => d.length > 10 ? d.slice(0, 16).replace("T", " ") + " UTC" : d;
const S = k => b.series[k];
const usedSeries = i => [...new Set([i.latest && i.latest.series, ...i.moves.map(m => m.series), i.spike && i.spike.history && i.spike.history.price_series].filter(Boolean))];
const LEVEL = { SPIKE: "SPIKE", normal: "normal", LEARNING: "learning (needs 7 full days of runs)", NO_DATA: "no data yet (runs didn't cover the last 24h)", CANT_TELL: "can't tell (100-article cap)" };
const title = b.mode === "alert" ? "News spike alert" : "Briefing";
const spikes = b.items.filter(i => i.spike);

// ---------- markdown ----------
let md = `# ${title} · ${when(b.generated_at)}\n\n`;
if (draft && unchecked.length) md += `> DRAFT: ${unchecked.length} news item(s) not fact-checked.\n\n`;
for (const i of spikes) md += `> **SPIKE: ${i.name}.** ${i.spike.last24h} articles on "${i.spike.query}" in the last 24h, ${i.spike.ratio}x the normal ${i.spike.baseline}/day.\n\n`;
for (const i of b.items) {
  md += i.latest ? `## ${i.name}: ${num(i.latest.value)} ${S(i.latest.series).unit}\n_as of ${when(i.latest.date)}_\n\n` : `## ${i.name}: no price this run\n\n`;
  for (const m of i.moves) md += `- **${m.label}:** ${sign(m.change_pct)} ${m.from ? `(${m.from.date} ${num(m.from.value)} → ${m.to.date} ${num(m.to.value)})` : "(as reported by source)"}\n`;
  if (i.spike) {
    const h = i.spike.history;
    md += `\n**What happened after earlier "${i.spike.query}" spikes** (history only, not a forecast)\n`;
    for (const c of h.cases) md += `- ${c.spike_date}: ${[1, 7, 30].map(d => `${d}d ${c.after[d] ? sign(c.after[d].change_pct) : "n/a"}`).join(", ")}\n`;
    md += `_${h.note}_\n`;
  }
  if (i.news.length) {
    md += `\n**News**\n`;
    for (const n of i.news) {
      md += `- **[${n.check.label}]** [${n.title}](${n.url}) · ${n.outlet} · ${when(n.published)}\n`;
      if (n.check.why) md += `  ${n.check.why}${n.check.checked_against.length ? ` (checked against: ${n.check.checked_against.map(s => `[${s.name}](${s.url})`).join(", ")})` : ""}\n`;
    }
  }
  md += `\n_News level: ${i.news_level.map(l => `"${l.query}" ${LEVEL[l.status]}${l.ratio ? ` (${l.ratio}x)` : ""}`).join("; ")}_\n`;
  for (const note of i.notes) md += `_Note: ${note}_\n`;
  md += `_Data: ${usedSeries(i).map(k => `${S(k).name} (${S(k).source}, retrieved ${when(S(k).retrieved)})`).join("; ")}_\n\n`;
}
if (b.errors.length) md += `## Problems this run\n${b.errors.map(e => `- ${e}`).join("\n")}\n\n`;
md += `## What each series measures\n${Object.values(b.series).map(s => `- **${s.name}** (${s.source}): ${s.measures} Does not measure: ${s.does_not_measure}`).join("\n")}\n`;

// ---------- html ----------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const col = p => p > 0 ? "up" : p < 0 ? "down" : "";
const LABCOL = { "VERIFIED": "#3fb950", "PARTLY VERIFIED": "#d29922", "UNVERIFIED": "#9aa5b1", "DISPUTED": "#f85149", "OPINION": "#a371f7", "NOT CHECKED": "#6e7681" };
let body = "";
for (const i of spikes) body += `<div class="alert"><b>SPIKE · ${esc(i.name)}</b><br>${esc(i.spike.last24h)} articles on “${esc(i.spike.query)}” in the last 24h: ${esc(i.spike.ratio)}x the normal ${esc(i.spike.baseline)} per day.</div>`;
for (const i of b.items) {
  body += `<section class="item"><div class="head"><h2>${esc(i.name)}</h2>${i.latest ? `<div class="px">${esc(num(i.latest.value))} <small>${esc(S(i.latest.series).unit)}</small></div>` : `<div class="px mute">no price</div>`}</div>`;
  if (i.latest) body += `<div class="mute">as of ${esc(when(i.latest.date))}</div>`;
  body += `<table>${i.moves.map(m => `<tr><td>${esc(m.label)}</td><td class="${col(m.change_pct)}">${esc(sign(m.change_pct))}</td><td class="mute">${m.from ? `${esc(m.from.date)} ${esc(num(m.from.value))} → ${esc(m.to.date)} ${esc(num(m.to.value))}` : "as reported by source"}</td></tr>`).join("")}</table>`;
  if (i.spike) {
    const h = i.spike.history;
    body += `<h3>After earlier “${esc(i.spike.query)}” spikes <span class="mute">(history only, not a forecast)</span></h3>`;
    if (h.cases.length) body += `<table><tr><td class="mute">spike day</td>${[1, 7, 30].map(d => `<td class="mute">+${d}d</td>`).join("")}</tr>${h.cases.map(c => `<tr><td>${esc(c.spike_date)}</td>${[1, 7, 30].map(d => c.after[d] ? `<td class="${col(c.after[d].change_pct)}">${esc(sign(c.after[d].change_pct))}</td>` : `<td class="mute">n/a</td>`).join("")}</tr>`).join("")}</table>`;
    body += `<div class="note">${esc(h.note)}</div>`;
  }
  if (i.news.length) {
    body += `<h3>News</h3><ul class="news">`;
    for (const n of i.news) {
      body += `<li><span class="lab" style="color:${LABCOL[n.check.label]};border-color:${LABCOL[n.check.label]}">${esc(n.check.label)}</span> <a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a><div class="mute">${esc(n.outlet)} · ${esc(when(n.published))}</div>`;
      if (n.check.why) body += `<div class="why">${esc(n.check.why)}${n.check.checked_against.length ? ` <span class="mute">Checked against: ${n.check.checked_against.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.name)}</a>`).join(", ")}</span>` : ""}</div>`;
      body += `</li>`;
    }
    body += `</ul>`;
  }
  body += `<div class="note">News level: ${i.news_level.map(l => `“${esc(l.query)}” ${esc(LEVEL[l.status])}${l.ratio ? ` (${esc(l.ratio)}x)` : ""}`).join("; ")}</div>`;
  for (const note of i.notes) body += `<div class="note">${esc(note)}</div>`;
  body += `<div class="src">Data: ${usedSeries(i).map(k => `<a href="${esc(S(k).url)}" target="_blank" rel="noopener">${esc(S(k).name)}</a> (${esc(S(k).source)}, retrieved ${esc(when(S(k).retrieved))})`).join("; ")}</div></section>`;
}
if (b.errors.length) body += `<section class="item"><h3>Problems this run</h3><ul class="defs">${b.errors.map(e => `<li>${esc(e)}</li>`).join("")}</ul></section>`;
body += `<section class="item"><h3>What each series measures</h3><ul class="defs">${Object.values(b.series).map(s => `<li><b>${esc(s.name)}</b> (${esc(s.source)}): ${esc(s.measures)} <span class="mute">Does not measure: ${esc(s.does_not_measure)}</span></li>`).join("")}</ul></section>`;

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ${esc(when(b.generated_at))}</title>
<style>
:root{--bg:#0e1116;--card:#161b22;--line:#2a313c;--text:#e8edf3;--mute:#9aa5b1;--accent:#f2b84b;--up:#3fb950;--down:#f85149}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:20px 12px 40px}
.wrap{max-width:680px;margin:0 auto}h1{font-size:15px;color:var(--mute);text-transform:uppercase;letter-spacing:.08em;margin:0 0 12px}h1 b{color:var(--accent)}
.alert{border:2px solid var(--down);background:#2a1215;border-radius:12px;padding:12px 14px;margin-bottom:14px}.alert b{color:var(--down)}
.draft{color:var(--accent);border-left:3px solid var(--accent);padding:6px 10px;margin-bottom:12px}
.item{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:14px}
.head{display:flex;justify-content:space-between;align-items:baseline;gap:10px}h2{margin:0;font-size:20px}.px{font-size:22px;font-weight:700}.px small{font-size:12px;color:var(--mute);font-weight:400}
h3{font-size:13px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute);margin:14px 0 6px}h3 .mute{text-transform:none;letter-spacing:0}
.mute,.src{color:var(--mute);font-size:13px}table{width:100%;border-collapse:collapse;margin-top:8px;font-size:14px}td{padding:4px 6px 4px 0;border-top:1px solid var(--line);vertical-align:top}
td:nth-child(2){font-weight:700;white-space:nowrap}.up{color:var(--up)}.down{color:var(--down)}
.news,.defs{list-style:none;padding:0;margin:0}.news li{padding:8px 0;border-top:1px solid var(--line)}.news a{color:var(--text)}.why{font-size:14px;margin-top:4px}.why a{color:var(--mute)}
.lab{display:inline-block;font-size:11px;font-weight:700;padding:1px 6px;border:1px solid;border-radius:4px}
.note{font-size:13px;color:var(--mute);font-style:italic;margin-top:8px}.src{margin-top:10px}.src a{color:var(--mute)}.defs li{font-size:13px;padding:4px 0}
</style></head><body><div class="wrap">
<h1><b>Receipts</b> · ${esc(title)} · ${esc(when(b.generated_at))}</h1>
${draft && unchecked.length ? `<div class="draft">DRAFT: ${unchecked.length} news item(s) not fact-checked.</div>` : ""}
${body}
</div></body></html>
`;
const base = path.join(path.dirname(file), "briefing");
fs.writeFileSync(base + ".md", md);
fs.writeFileSync(base + ".html", html);
console.log("wrote", base + ".md", base + ".html");
