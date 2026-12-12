// "A topic suddenly fills this item's headlines": works on Google News' daily sample (max 100 headlines),
// so it compares SHARES of headlines, not counts. Pure functions; the morning run and tests use them.
//   topicsOfDay(todayHeadlines, previousDays, query) -> flagged topics, strongest first
// A topic (a word or a two-word phrase) is flagged when, in today's sample:
//   in >= MIN_HEADLINES headlines, from >= MIN_OUTLETS different outlets, in >= MIN_SHARE of the headlines,
//   and its share is >= FACTOR x its share over the previous days (up to BASE_DAYS, at least MIN_BASE_DAYS).
export const TOPIC_RULE = { MIN_HEADLINES: 10, MIN_OUTLETS: 5, MIN_SHARE: 0.10, FACTOR: 3, BASE_DAYS: 28, MIN_BASE_DAYS: 7, TOP: 0.8, MIN_PAST: 7 };
// Unusual FOR THIS ITEM: a broad topic (Supreme Court, Premier League) has a big story most days, so a flag must also
// beat TOP (80%) of this item's own past days (each judged the same way). Tested on 4 real histories, 2026-12-12.

const STOP = new Set(`a an the and or but if then than so of to in on at by for from with without into onto over under about after before
amid as is are was were be been being has have had do does did not no yes this that these those it its it's he she they them his her their
we our you your i me my who whom whose what which when where why how all any each more most less least some such only own same too very can
could will would should may might must shall just also still even yet now new news today daily week weekly month year years day days time
says said say report reports reported reporting according per via vs up down out off back here there again much many one two three first last
next top best big biggest huge major key latest live update updates breaking watch why what's here's heres price prices market markets stock
stocks shares analyst analysts expert experts look looks see sees set sets get gets got make makes made take takes amid could high low
higher lower rise rises rising rose fall falls falling fell gain gains drop drops jump jumps slide slides surge surges plunge plunges
inc corp co ltd plc etf etfs usd us u.s it's don't can't won't year's week's today's per cent percent
below above since worst record rally rallies rebound rebounds recovery slump tumble tumbles soar soars climbs climb dips dip
average data trading traders investors holders level levels support resistance forecast prediction outlook analysis chart technical
january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec
monday tuesday wednesday thursday friday saturday sunday morning tonight weekend
whether against third title full among during within across ahead behind around near toward towards despite plus`.split(/\s+/));

// \p{M} keeps vowel signs and accents attached (Hindi, Arabic, Thai...), so words stay whole
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const words = s => s.normalize("NFC").toLowerCase().replace(/[’']/g, "").split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

// the terms of one headline (each counted once per headline)
export function headlineTerms(title, outlet, query) {
  const q = words(query); // the search words themselves, and their plural ("bitcoins")
  const skip = new Set([...q, ...q.map(x => x + "s"), ...words(outlet || "")]);
  const w = words(title).filter(x => (x.length >= 3 || CJK.test(x)) && !/^\d+$/.test(x) && !STOP.has(x) && !skip.has(x));
  const terms = new Set(w.filter(x => !CJK.test(x) || x.length <= 4));
  // Chinese / Japanese write without spaces: use 2-letter pieces ("量子", "空气") as the words
  for (const x of w) if (CJK.test(x) && x.length > 2) for (let i = 0; i + 1 < x.length; i++) { const g = x.slice(i, i + 2); if (CJK.test(g) && !skip.has(g) && ![...skip].some(k => k.includes(g))) terms.add(g); }
  for (let i = 0; i + 1 < w.length; i++) if (!CJK.test(w[i]) && !CJK.test(w[i + 1])) terms.add(w[i] + " " + w[i + 1]);
  return terms;
}

function tally(headlines, query) {
  const count = new Map(), outlets = new Map();
  for (const h of headlines) for (const t of headlineTerms(h.t, h.o, query)) {
    count.set(t, (count.get(t) || 0) + 1);
    if (!outlets.has(t)) outlets.set(t, new Set());
    outlets.get(t).add((h.o || "").toLowerCase());
  }
  return { count, outlets, n: headlines.length };
}

const strength = r => r.topics.length ? Math.max(...r.topics.map(t => t.share)) : 0;

export function topicsOfDay(today, previousDays, query, rule = TOPIC_RULE) {
  const r = rawTopics(today, previousDays, query, rule);
  if (r.status !== "OK" || !r.topics.length) return { ...r, bar: null };
  const base = previousDays.slice(-rule.BASE_DAYS);
  const past = [];
  for (let j = rule.MIN_BASE_DAYS; j < base.length; j++) past.push(strength(rawTopics(base[j], base.slice(0, j), query, rule)));
  if (past.length < rule.MIN_PAST) return { ...r, bar: null }; // too little history to know this item's normal: plain rule
  past.sort((a, b) => a - b);
  const bar = past[Math.floor(past.length * rule.TOP)];
  return { ...r, bar, topics: r.topics.filter(t => t.share > bar) };
}

function rawTopics(today, previousDays, query, rule) {
  const base = previousDays.slice(-rule.BASE_DAYS);
  if (base.length < rule.MIN_BASE_DAYS || !today.length) return { status: "LEARNING", topics: [] };
  const T = tally(today, query);
  const B = tally(base.flat(), query);
  const found = [];
  for (const [term, c] of T.count) {
    const share = c / T.n, outs = T.outlets.get(term).size;
    if (c < rule.MIN_HEADLINES || outs < rule.MIN_OUTLETS || share < rule.MIN_SHARE) continue;
    const baseShare = ((B.count.get(term) || 0) + 0.5) / Math.max(B.n, 1); // +0.5: a never-seen word isn't infinitely new
    const ratio = share / baseShare;
    if (ratio >= rule.FACTOR) found.push({ term, headlines: c, of: T.n, outlets: outs, share: +share.toFixed(3), base_share: +baseShare.toFixed(4), ratio: +ratio.toFixed(1) });
  }
  // keep a phrase instead of its words when the phrase carries most of them ("quantum computing" over "computing")
  const keep = found.filter(f => !f.term.includes(" ") ? !found.some(p => p.term.includes(" ") && p.term.split(" ").includes(f.term) && p.headlines >= 0.8 * f.headlines) : true);
  keep.sort((a, b) => b.headlines - a.headlines || b.ratio - a.ratio);
  return { status: "OK", base_days: base.length, topics: keep };
}
