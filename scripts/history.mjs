// "What happened last time" for a news spike. HISTORY ONLY, never a forecast.
// Finds past spike episodes of the same search (from downloaded daily news counts) and measures
// what the item's price did 1, 7 and 30 days later. Shows every case, the range, and how many went each way.
import { detect } from "./spike.mjs";

export const HORIZONS = [1, 7, 30];
export const MIN_CASES = 3;
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const pct = (a, b) => +((b / a - 1) * 100).toFixed(2);

export const onOrBefore = (s, date) => { for (let i = s.length - 1; i >= 0; i--) if (s[i].date <= date) return s[i]; return null; };
export const onOrAfter = (s, date) => s.find(p => p.date >= date) || null;

// past spike episodes = first day of each run of consecutive SPIKE days, not inside the last `skipDays`
export function episodes(countsFile, today, skipDays = 7) {
  const res = detect(countsFile);
  const out = [];
  res.forEach((r, i) => { if (r.status === "SPIKE" && !(i > 0 && res[i - 1].status === "SPIKE")) out.push(r); });
  return out.filter(r => r.date < addDays(today, -skipDays));
}

export function historyBlock({ query, countsFile, priceKey, price, today }) {
  if (!countsFile) return { query, cases: [], note: "No downloaded news history for this search, so no past cases to compare." };
  const firstDay = countsFile.days[0].date, lastDay = countsFile.days[countsFile.days.length - 1].date;
  const eps = episodes(countsFile, today);
  const cases = eps.map(e => {
    const start = onOrBefore(price, e.date);
    const after = {};
    for (const h of HORIZONS) {
      const p = start && onOrAfter(price, addDays(e.date, h));
      after[h] = p ? { date: p.date, value: p.value, change_pct: pct(start.value, p.value) } : null; // null = not enough time has passed
    }
    return { spike_date: e.date, articles: e.count, ratio: e.ratio, start: start && { date: start.date, value: start.value }, after };
  });
  const summary = {};
  for (const h of HORIZONS) {
    const ch = cases.map(c => c.after[h]).filter(Boolean).map(a => a.change_pct);
    summary[h] = ch.length ? { n: ch.length, up: ch.filter(x => x > 0).length, down: ch.filter(x => x < 0).length,
      min: Math.min(...ch), max: Math.max(...ch) } : { n: 0 };
  }
  let note = `Searched ${firstDay} to ${lastDay} of downloaded news counts for "${query}". Found ${cases.length} earlier spike(s) (the current one excluded).`;
  if (cases.length < MIN_CASES) note += ` That is fewer than ${MIN_CASES}: too few to show any pattern. Download a longer news history for this search to get more cases.`;
  return { query, price_series: priceKey, news_from: firstDay, news_to: lastDay, cases, summary, note,
    disclaimer: "History only. Past cases do not predict what happens next." };
}
