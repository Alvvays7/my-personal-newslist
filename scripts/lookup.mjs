// Fact-check helper: get real numbers from a run's saved data, so Claude never types a number from memory.
// Usage:
//   node scripts/lookup.mjs <run-dir> list                       which series exist in this run
//   node scripts/lookup.mjs <run-dir> <series-key> <date>         value on that date (or the last real one before it)
//   node scripts/lookup.mjs <run-dir> <series-key> <from> <to>    change between two dates, plus min/max in between
// Example: node scripts/lookup.mjs data/runs/20261210T0930Z coingecko:bitcoin:365d 2026-12-03 2026-12-06
import fs from "node:fs";
import path from "node:path";
import { parse } from "./sources.mjs";
import { onOrBefore } from "./history.mjs";

const [dir, key, d1, d2] = process.argv.slice(2);
if (!dir || !key) { console.error("usage: node scripts/lookup.mjs <run-dir> list | <series-key> <date> [date2]"); process.exit(1); }
const b = JSON.parse(fs.readFileSync(path.join(dir, "briefing.json"), "utf8"));
if (key === "list") { for (const [k, s] of Object.entries(b.series)) console.log(`${k.padEnd(28)} ${s.name} (${s.source}, ${s.frequency})`); process.exit(0); }
const s = b.series[key];
if (!s) { console.error(`unknown series ${key}; run with "list"`); process.exit(1); }
const text = fs.readFileSync(path.join(dir, "raw", s.raw), "utf8");
if (s.frequency === "live") {
  const c = JSON.parse(text)[s.id];
  console.log(`${s.name}: ${c.usd} at ${new Date(c.last_updated_at * 1000).toISOString()} (24h change ${c.usd_24h_change.toFixed(2)}%, as reported by ${s.source})`);
  process.exit(0);
}
const data = key.startsWith("fred:") ? parse.fred(text) : key.startsWith("yahoo:") ? parse.yahoo(text) : parse.coingeckoHistory(text);
const at = d => { const p = onOrBefore(data, d); if (!p) { console.log(`no data on or before ${d} (series starts ${data[0].date})`); process.exit(1); } return p; };
const a = at(d1);
console.log(`${s.name} [${s.source}, retrieved ${s.retrieved}]`);
console.log(`${d1}: ${a.value}${a.date !== d1 ? ` (no value that day; last real value is from ${a.date})` : ""}`);
if (d2) {
  const z = at(d2), between = data.filter(p => p.date >= a.date && p.date <= z.date);
  const lo = between.reduce((m, p) => p.value < m.value ? p : m), hi = between.reduce((m, p) => p.value > m.value ? p : m);
  console.log(`${d2}: ${z.value}${z.date !== d2 ? ` (last real value is from ${z.date})` : ""}`);
  console.log(`change ${a.date} -> ${z.date}: ${((z.value / a.value - 1) * 100).toFixed(2)}%`);
  console.log(`lowest in between: ${lo.value} on ${lo.date}; highest: ${hi.value} on ${hi.date}`);
}
if (s.frequency === "daily") console.log("note: one value per day; intraday moves can't be checked with this series.");
