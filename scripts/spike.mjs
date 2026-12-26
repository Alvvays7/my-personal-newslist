// News spike detector. Reads a daily counts file and flags spike days.
// Usage: node scripts/spike.mjs docs/examples/news_counts/bitcoin-quantum.json
//
// Rule (approved by owner, 2026-12-10; no WATCH level for now):
//   baseline = MEDIAN of up to the previous BASELINE_DAYS full days (median ignores one-off busy days)
//   needs at least MIN_BASELINE_DAYS full days, otherwise LEARNING
//   SPIKE if  count >= MIN_COUNT  AND  count >= FACTOR x max(baseline, 1)
//   CAN'T TELL if too many baseline days hit the 100-article cap, or if today's count is capped and not a spike
//   NO DATA for gap days (no runs covered that day; never filled in)
import fs from "node:fs";

export const RULE = { BASELINE_DAYS: 28, MIN_BASELINE_DAYS: 7, FACTOR: 3, MIN_COUNT: 10, MAX_CAPPED_SHARE: 0.2 };

export const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// baseline from the full (non-gap) days before index i
export function baselineAt(days, i, rule = RULE) {
  const base = days.slice(Math.max(0, i - rule.BASELINE_DAYS), i).filter(d => !d.gap);
  if (base.length < rule.MIN_BASELINE_DAYS) return null;
  return { baseline: median(base.map(d => d.count)), days: base.length,
    cappedShare: base.filter(d => d.capped).length / base.length };
}

// judge one count against a baseline
export function judge(count, capped, b, rule = RULE) {
  if (!b) return { status: "LEARNING", ratio: null };
  const ratio = +(count / Math.max(b.baseline, 1)).toFixed(2);
  if (b.cappedShare > rule.MAX_CAPPED_SHARE) return { status: "CANT_TELL", ratio };
  if (count >= rule.MIN_COUNT && count >= rule.FACTOR * Math.max(b.baseline, 1)) return { status: "SPIKE", ratio };
  if (capped) return { status: "CANT_TELL", ratio }; // capped count is only a lower bound: can't rule a spike out
  return { status: "normal", ratio };
}

export function detect(file, rule = RULE) {
  const days = file.days.filter(d => d.date !== file.partial_day); // the current day is incomplete: don't judge it
  return days.map((d, i) => {
    if (d.gap) return { date: d.date, count: null, capped: false, baseline: null, ratio: null, status: "NO_DATA" };
    const b = baselineAt(days, i, rule);
    return { date: d.date, count: d.count, capped: d.capped, baseline: b && b.baseline, ...judge(d.count, d.capped, b, rule) };
  });
}

if (process.argv[1] && process.argv[1].endsWith("spike.mjs")) {
  const f = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const res = detect(f);
  console.log(`Query: "${f.query}"  (${f.source}, retrieved ${f.retrieved})`);
  console.log(`Rule: spike if count >= ${RULE.MIN_COUNT} and >= ${RULE.FACTOR}x the median of up to ${RULE.BASELINE_DAYS} previous days (min ${RULE.MIN_BASELINE_DAYS})\n`);
  console.log("date        count  baseline  ratio  status");
  for (const r of res) {
    if (r.status === "LEARNING") continue;
    const c = r.count === null ? "-" : r.count + (r.capped ? "+" : "");
    console.log(`${r.date}  ${c.padStart(5)}  ${String(r.baseline ?? "-").padStart(8)}  ${String(r.ratio ?? "-").padStart(5)}  ${r.status === "normal" ? "" : r.status}`);
  }
  const n = s => res.filter(r => r.status === s);
  console.log(`\nSpike days: ${n("SPIKE").map(r => r.date).join(", ") || "none"}   CAN'T TELL: ${n("CANT_TELL").length}   NO DATA: ${n("NO_DATA").length}   LEARNING (not shown): ${n("LEARNING").length}`);
  console.log("(+ = hit the 100-article cap, true count is at least this)");
}
