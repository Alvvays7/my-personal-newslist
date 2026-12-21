// "What happened last time": when an item has one of its biggest daily moves, what it did a month after
// every past day it moved that much the same way. HISTORY ONLY, never a forecast: every case is kept,
// higher and lower are both counted, and too few cases means no line at all.
//   big day   = a move at least as large as the item's own 98th percentile daily move (about 5-7 days a year)
//   cases     = past days in the same direction at least that large; one per month (a crash week counts once);
//               only days with a real price 30 days later (never estimated)
//   outcome   = first real price on or after 30 days later vs that day's close
// Pure functions: the inputs are the saved downloads, so the build recomputes the same answer.
export const BIG_SHARE = 0.98, HORIZON_DAYS = 30, MIN_CASES = 5;
const r = (x, n) => +x.toFixed(n);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// daily close-to-close moves in % from [{date, value}] (oldest first)
export function dailyMoves(series) {
  const out = [];
  for (let i = 1; i < series.length; i++) if (series[i - 1].value > 0) out.push({ date: series[i].date, pct: (series[i].value / series[i - 1].value - 1) * 100, i });
  return out;
}
// the size of move that counts as big for this item (its own history)
export function bigCut(moves, share = BIG_SHARE) {
  const a = moves.map(m => Math.abs(m.pct)).sort((x, y) => x - y);
  return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * share))] : null;
}

// series: long daily history; move: today's move in %; asOf: today's date (excluded from the cases)
export function lastTime(series, move, asOf) {
  if (!series || series.length < 400 || typeof move !== "number") return null; // under ~1.5 years: no line
  const past = series.filter(p => p.date < asOf);
  const moves = dailyMoves(past), cut = bigCut(moves);
  if (cut == null || Math.abs(move) < cut || move === 0) return null;
  const down = move < 0, cases = [];
  let lastCase = null;
  for (const m of moves) {
    if ((m.pct < 0) !== down || Math.abs(m.pct) < cut) continue;
    if (lastCase && Date.parse(m.date) - Date.parse(lastCase) <= HORIZON_DAYS * 864e5) continue;
    const target = addDays(m.date, HORIZON_DAYS), later = past.slice(m.i).find(p => p.date >= target);
    if (!later || Date.parse(later.date) - Date.parse(target) > 7 * 864e5) continue; // no real price a month later
    const after = (later.value / past[m.i].value - 1) * 100;
    cases.push({ date: m.date, move: r(m.pct, 1), after: r(after, 1) });
    lastCase = m.date;
  }
  const higher = cases.filter(c => c.after > 0).length, lower = cases.filter(c => c.after < 0).length;
  return { direction: down ? "down" : "up", move: r(move, 1), cut: r(cut, 1), horizon_days: HORIZON_DAYS, since: past[0].date,
    cases, higher, lower, same: cases.length - higher - lower, enough: cases.length >= MIN_CASES };
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const year = d => d.slice(0, 4);
const fd = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`;
// plain line (levels 1-3): counts only, no percentages
export function lastTimeLine(lt, name) {
  if (!lt || !lt.enough) return null;
  const word = lt.direction === "down" ? "fell" : "rose", same = lt.same ? `, unchanged ${lt.same}` : "";
  return `History: the last ${lt.cases.length} times ${name} ${word} this sharply in a day (since ${year(lt.since)}), a month later it was higher ${lt.higher} times and lower ${lt.lower}${same}.`;
}
// deep line (level 4): adds the range and the middle case
export function lastTimeDeep(lt, name) {
  const base = lastTimeLine(lt, name);
  if (!base) return null;
  const a = lt.cases.map(c => c.after).sort((x, y) => x - y), mid = a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  const s = v => `${v > 0 ? "+" : ""}${r(v, 1)}%`;
  return `${base} "This sharply" = ${lt.cut}% or more. A month later it ranged from ${s(a[0])} to ${s(a.at(-1))}; the middle case was ${s(mid)}.`;
}
// every case, for the page
export const lastTimeCases = lt => lt.cases.map(c => `${fd(c.date)}: ${c.move > 0 ? "+" : ""}${c.move}% that day, ${c.after > 0 ? "+" : ""}${c.after}% a month later`);

// ---------- step 2: after a central bank changes its rate ----------
// rate days -> the days the target changed: [{date, from, to, dir: "up" | "down"}]
export function rateChanges(rates) {
  const out = [];
  for (let i = 1; i < rates.length; i++) if (rates[i].value !== rates[i - 1].value)
    out.push({ date: rates[i].date, from: rates[i - 1].value, to: rates[i].value, dir: rates[i].value > rates[i - 1].value ? "up" : "down" });
  return out;
}
export const RECENT_DAYS = 3;
// if the bank changed its rate in the 3 days up to asOf: what the item did a month after every earlier change the
// same way (one per month), from the last real price before each change to the first real price 30+ days later
export function afterRateChange(series, rates, asOf, bank = "the US Fed") {
  if (!series || series.length < 400 || !rates || !rates.length) return null;
  const ch = rateChanges(rates), now = ch.filter(c => c.date <= asOf && Date.parse(asOf) - Date.parse(c.date) <= RECENT_DAYS * 864e5).at(-1);
  if (!now) return null;
  const cases = []; let lastCase = null;
  for (const c of ch) {
    if (c.dir !== now.dir || c.date >= now.date) continue;
    if (lastCase && Date.parse(c.date) - Date.parse(lastCase) <= HORIZON_DAYS * 864e5) continue;
    const bi = series.findLastIndex(p => p.date < c.date);
    if (bi < 0 || Date.parse(c.date) - Date.parse(series[bi].date) > 7 * 864e5) continue; // no price just before
    const target = addDays(c.date, HORIZON_DAYS), later = series.find(p => p.date >= target);
    if (!later || later.date > asOf || Date.parse(later.date) - Date.parse(target) > 7 * 864e5) continue;
    cases.push({ date: c.date, from: c.from, to: c.to, after: r((later.value / series[bi].value - 1) * 100, 1) });
    lastCase = c.date;
  }
  const higher = cases.filter(c => c.after > 0).length, lower = cases.filter(c => c.after < 0).length;
  return { bank, direction: now.dir, date: now.date, from: now.from, to: now.to, horizon_days: HORIZON_DAYS,
    since: cases.length ? cases[0].date : series[0].date, cases, higher, lower, same: cases.length - higher - lower, enough: cases.length >= MIN_CASES };
}
export function rateLine(rh, name) {
  if (!rh || !rh.enough) return null;
  const word = rh.direction === "up" ? "raised" : "cut", same = rh.same ? `, unchanged ${rh.same}` : "";
  return `History: the last ${rh.cases.length} times ${rh.bank} ${word} rates (since ${year(rh.since)}), a month later ${name} was higher ${rh.higher} times and lower ${rh.lower}${same}.`;
}
export function rateDeep(rh, name) {
  const base = rateLine(rh, name);
  if (!base) return null;
  const a = rh.cases.map(c => c.after).sort((x, y) => x - y), mid = a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  const s = v => `${v > 0 ? "+" : ""}${r(v, 1)}%`;
  return `${base} A month later it ranged from ${s(a[0])} to ${s(a.at(-1))}; the middle case was ${s(mid)}.`;
}
export const rateCases = rh => rh.cases.map(c => `${fd(c.date)}: ${c.from}% to ${c.to}%, ${c.after > 0 ? "+" : ""}${c.after}% a month later`);

// ---------- step 3: after other big events (wars, hacks, laws...), dates suggested by Claude, proven by headlines ----------
// A past date counts only if Google News has a headline from that day (one day either side, for time zones) whose
// title names the event (its name) and says what happened (one of the event words). The headline is kept as proof.
export const MAX_PAST = 15;
const lc = x => String(x).toLowerCase();
export function confirmHit(items, name, words) {
  const key = lc(name).split(/\s+/)[0];
  return items.find(i => lc(i.title).includes(key) && words.some(w => lc(i.title).includes(lc(w)))) || null;
}
// series: the item's long daily history; past: [{date, proof}] confirmed dates; outcome from the last price before
// each date to the first price 30+ days later (one per month; only with real prices on both ends, before asOf)
export function eventOutcomes(series, past, asOf) {
  if (!series || series.length < 400) return null;
  const cases = []; let lastCase = null;
  for (const e of [...past].sort((a, b) => a.date < b.date ? -1 : 1)) {
    if (lastCase && Date.parse(e.date) - Date.parse(lastCase) <= HORIZON_DAYS * 864e5) continue;
    const bi = series.findLastIndex(p => p.date < e.date);
    if (bi < 0 || Date.parse(e.date) - Date.parse(series[bi].date) > 7 * 864e5) continue;
    const target = addDays(e.date, HORIZON_DAYS), later = series.find(p => p.date >= target);
    if (!later || later.date > asOf || Date.parse(later.date) - Date.parse(target) > 7 * 864e5) continue;
    cases.push({ date: e.date, name: e.name, proof: e.proof, after: r((later.value / series[bi].value - 1) * 100, 1) });
    lastCase = e.date;
  }
  const higher = cases.filter(c => c.after > 0).length, lower = cases.filter(c => c.after < 0).length;
  return { cases, higher, lower, same: cases.length - higher - lower, enough: cases.length >= MIN_CASES };
}
export function eventLine(ev, event, name) {
  if (!ev || !ev.enough) return null;
  const same = ev.same ? `, unchanged ${ev.same}` : "";
  return `History: after the last ${ev.cases.length} ${event} we could confirm, a month later ${name} was higher ${ev.higher} times and lower ${ev.lower}${same}.`;
}
export function eventDeep(ev, event, name) {
  const base = eventLine(ev, event, name);
  if (!base) return null;
  const a = ev.cases.map(c => c.after).sort((x, y) => x - y), mid = a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
  const s = v => `${v > 0 ? "+" : ""}${r(v, 1)}%`;
  return `${base} A month later it ranged from ${s(a[0])} to ${s(a.at(-1))}; the middle case was ${s(mid)}.`;
}
export const eventCases = ev => ev.cases.map(c => ({ text: `${fd(c.date)}, ${c.name}: ${c.after > 0 ? "+" : ""}${c.after}% a month later`, proof: c.proof }));
