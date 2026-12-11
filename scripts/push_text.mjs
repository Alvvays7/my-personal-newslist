// Short texts for the phone, built by CODE from a checked briefing (so no number is retyped).
// Usage: node scripts/push_text.mjs <run-dir>
// Writes <run>/push.txt (one line, max 200 chars: the notification) and <run>/short.md (the ~2-minute read).
// Refuses if any headline is unchecked.
import fs from "node:fs";
import path from "node:path";
import { verifyRun } from "./verify.mjs";

const dir = process.argv[2];
if (!dir) { console.error("usage: node scripts/push_text.mjs <run-dir>"); process.exit(1); }
const b = JSON.parse(fs.readFileSync(path.join(dir, "briefing.json"), "utf8"));
if (b.items.some(i => i.news.some(n => n.check.label === "NOT CHECKED"))) { console.error("REFUSED: unchecked headlines; run apply_checks first"); process.exit(1); }

// the build fails if any number in the data doesn't match the raw downloads
const pre = verifyRun(dir, { texts: false });
if (pre.problems.length) { console.error("REFUSED: verification failed:\n- " + pre.problems.join("\n- ")); process.exit(1); }

const num = v => v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sign = p => (p > 0 ? "+" : "") + p.toFixed(2) + "%";
const short = p => (p > 0 ? "+" : "") + p.toFixed(1) + "%";
const cur = i => { const u = b.series[i.latest.series].unit, v = num(i.latest.value);
  const p = u === "USD" ? "$" + v : u === "USD per barrel" ? `$${v}/barrel` : `${v} ${u}`;
  // a price from before yesterday must say its date, or a stale number looks like today's (e.g. FRED oil lags days)
  const d = i.latest.date.slice(0, 10), age = (Date.parse(b.generated_at) - Date.parse(d + "T00:00:00Z")) / 864e5;
  return age > 2 ? `${p} (as of ${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)})` : p; };
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const RANK = { "VERIFIED": 0, "DISPUTED": 1, "PARTLY VERIFIED": 2, "UNVERIFIED": 3, "OPINION": 4 };
const when = b.generated_at.slice(0, 16).replace("T", " ") + " UTC";
const spikes = b.items.filter(i => i.spike);

// ---- one-line notification ----
let line;
if (spikes.length) {
  const i = spikes[0];
  line = `SPIKE ${i.name}: "${i.spike.query}" news ${i.spike.ratio}x normal (${i.spike.last24h} in 24h).` +
    (i.latest ? ` ${cur(i)}, 24h/1d ${short(i.moves[0].change_pct)}.` : "") + " Tap for fact-checks.";
} else {
  const counts = {}; for (const i of b.items) for (const n of i.news) counts[n.check.label] = (counts[n.check.label] || 0) + 1;
  line = "Briefing: " + b.items.filter(i => i.latest).map(i => `${i.name} ${cur(i)} ${short(i.moves[0].change_pct)}`).join(" · ") +
    ` · ${Object.values(counts).reduce((a, c) => a + c, 0)} headlines checked`;
}
if (line.length > 200) line = line.slice(0, 197) + "...";

// ---- ~2-minute read ----
let md = `**Receipts · ${spikes.length ? "SPIKE ALERT" : "Briefing"} · ${when}**\n\n`;
for (const i of spikes) {
  const h = i.spike.history;
  md += `**SPIKE: ${i.name}.** ${i.spike.last24h} articles on "${i.spike.query}" in 24h, ${i.spike.ratio}x the normal ${i.spike.baseline}/day.\n`;
  md += `After earlier spikes (history only, not a forecast): ${h.cases.length ? h.cases.map(c => `${c.spike_date}: 7d ${c.after[7] ? sign(c.after[7].change_pct) : "n/a"}`).join("; ") + ". " : ""}${h.note}\n\n`;
}
for (const i of b.items) {
  md += `**${i.name}** ${i.latest ? cur(i) : "no price"}`;
  if (i.moves.length) md += ` (${i.moves.slice(0, 3).map(m => `${m.label} ${sign(m.change_pct)}`).join(", ")})`;
  md += "\n";
  const top = [...i.news].sort((x, y) => RANK[x.check.label] - RANK[y.check.label]).slice(0, i.spike ? 3 : 1);
  for (const n of top) md += `- ${n.check.label}: "${n.title}" (${n.outlet}). ${n.check.why}\n`;
  md += "\n";
}
const counts = {}; for (const i of b.items) for (const n of i.news) counts[n.check.label] = (counts[n.check.label] || 0) + 1;
md += `Checked ${Object.values(counts).reduce((a, c) => a + c, 0)} headlines: ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ")}.`;
md += b.errors.length ? ` Problems this run: ${b.errors.join("; ")}.` : " No data problems.";
md += `\nNo advice: facts and history only. Full page: ${path.join(dir, "briefing.html")}\n`;

fs.writeFileSync(path.join(dir, "push.txt"), line + "\n");
fs.writeFileSync(path.join(dir, "short.md"), md);
// ...and the texts themselves must only contain numbers from the data
const post = verifyRun(dir);
if (post.problems.length) {
  fs.rmSync(path.join(dir, "push.txt")); fs.rmSync(path.join(dir, "short.md"));
  console.error("REFUSED: texts failed verification (removed):\n- " + post.problems.join("\n- ")); process.exit(1);
}
console.log(`push.txt (${line.length} chars): ${line}\nshort.md: ${md.split(/\s+/).length} words`);
