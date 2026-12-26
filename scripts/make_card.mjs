// Builds a Receipts claim card from a spec. Claude writes the spec; CODE computes every number.
// Usage: node scripts/make_card.mjs docs/examples/cards/specs/<id>.json
// Writes docs/examples/cards/<id>/ (card.json, raw/ with every download, card.html).
//
// Spec rules (enforced):
//  - verdict.label is one of the six verdicts (docs/RECEIPTS_RULES.md)
//  - verdict.sentence, notes, fact labels and mark labels contain NO digits: numbers only enter through
//    placeholders like {peak_to_spike.change}, filled by code from real data
//  - every series has a "measures" and "does_not_measure" (or is in sources.KNOWN)
//
// Point references (in facts and chart): "latest", "YYYY-MM-DD" (last real value on or before),
//   "peak:<from>..<to>" / "low:<from>..<to>" (highest / lowest real value in that range; <to> may be "latest").
// Fact kinds:
//   {id, kind:"change", label, series, from, to}               -> from, to, change (%)
//   {id, kind:"share_of_move", label, series, start, mid, end} -> value (% of the start->end move done by mid)
//   {id, kind:"first_spike", label, counts, from}              -> date, ratio, count, baseline (news spike detector)
import fs from "node:fs";
import path from "node:path";
import * as src from "./sources.mjs";
import { renderCard } from "./render_card.mjs";
import { VERDICTS, resolvePoint, computeFact, fill } from "./card_core.mjs";
import { verifyCard } from "./verify.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// ---------- build ----------
if (process.argv[1] && process.argv[1].endsWith("make_card.mjs")) {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const dir = path.join(ROOT, "docs/examples/cards", spec.id), rawDir = path.join(dir, "raw");
  fs.mkdirSync(rawDir, { recursive: true });
  const problems = [];
  if (!VERDICTS.includes(spec.verdict.label)) problems.push(`verdict "${spec.verdict.label}" is not one of ${VERDICTS.join(", ")}`);
  const noDigits = (what, s) => { if (/\d/.test(s.replace(/\{\w+\.\w+\}/g, ""))) problems.push(`${what} has digits: numbers must come from {fact.field} placeholders`); };
  noDigits("verdict.sentence", spec.verdict.sentence);
  (spec.notes || []).forEach((n, i) => noDigits(`notes[${i}]`, n));
  (spec.facts || []).forEach(f => noDigits(`fact ${f.id} label`, f.label));
  ((spec.chart || {}).marks || []).forEach(m => noDigits(`mark label`, m.label));
  if (!spec.chart && spec.verdict.label !== "CAN'T TELL") problems.push(`only a CAN'T TELL card may have no chart`);
  if (!spec.chart && !spec.claim.looked_for) problems.push(`a card with no chart must say what data was looked for (claim.looked_for)`);
  if (problems.length) { console.error("REFUSED:\n- " + problems.join("\n- ")); process.exit(1); }

  const series = {}, data = {};
  for (const s of spec.series || []) {
    const key = `${s.source}:${s.id}`, k = src.KNOWN[key] || {};
    let got;
    if (s.source === "fred") got = await src.fred(s.id, rawDir);
    else if (s.source === "yahoo") got = await src.yahoo(s.id, rawDir);
    else throw new Error(`source ${s.source} not supported for cards yet`);
    const measures = s.measures || k.measures, does_not = s.does_not_measure || k.does_not_measure;
    if (!measures || !does_not) { console.error(`REFUSED: series ${key} needs "measures" and "does_not_measure"`); process.exit(1); }
    series[key] = { name: s.name || k.name || s.id, source: s.source === "fred" ? "FRED" : "Yahoo Finance (unofficial endpoint)", id: s.id,
      url: s.source === "fred" ? `https://fred.stlouisfed.org/series/${s.id}` : `https://finance.yahoo.com/quote/${s.id}/history`,
      retrieved: got.retrieved, raw: got.raw, unit: s.unit || k.unit || "see source", measures, does_not_measure: does_not };
    data[key] = got.series;
  }
  const counts = {};
  for (const c of spec.news_counts || []) {
    const from = path.join(ROOT, c.file), name = `counts_${path.basename(c.file)}`;
    fs.copyFileSync(from, path.join(rawDir, name));
    const j = JSON.parse(fs.readFileSync(from, "utf8"));
    counts[c.id] = j;
    series[`news:${c.id}`] = { name: `Google News articles per day for "${j.query}"`, source: j.source, id: j.query, url: "https://news.google.com/",
      retrieved: j.retrieved, raw: name, unit: "articles per day", measures: j.measures, does_not_measure: j.does_not_measure };
  }
  const facts = {};
  for (const f of spec.facts || []) facts[f.id] = { ...f, ...computeFact(f, data, counts) };
  const chart = spec.chart ? { ...spec.chart, from: spec.chart.from || data[spec.chart.series][0].date,
    highlight: spec.chart.highlight && { from: resolvePoint(data[spec.chart.series], spec.chart.highlight.from).date, to: resolvePoint(data[spec.chart.series], spec.chart.highlight.to).date },
    marks: (spec.chart.marks || []).map(m => ({ ...m, date: m.fact ? facts[m.fact].date : m.date })) } : null;
  const card = { mode: "receipts", version: 1, id: spec.id, created_at: src.iso(Date.now()), claim: spec.claim,
    verdict: { label: spec.verdict.label, sentence: fill(spec.verdict.sentence, facts, series) },
    notes: (spec.notes || []).map(n => fill(n, facts, series)), facts, chart, series, spec };
  fs.writeFileSync(path.join(dir, "card.json"), JSON.stringify(card, null, 2) + "\n");
  fs.writeFileSync(path.join(dir, "card.html"), renderCard(card, data));
  // the build fails if the card doesn't recompute from its own raw data
  const v = await verifyCard(dir);
  if (v.problems.length) { fs.rmSync(path.join(dir, "card.html")); console.error("REFUSED: card failed verification (card.html removed):\n- " + v.problems.join("\n- ")); process.exit(1); }
  console.log(`wrote docs/examples/cards/${spec.id}/card.json and card.html (verified)`);
  console.log(`verdict: ${card.verdict.label}: ${card.verdict.sentence}`);
  for (const [id, f] of Object.entries(facts)) console.log(`  ${id}: ${JSON.stringify(Object.fromEntries(Object.entries(f).filter(([k]) => !["kind", "label", "series", "id", "counts"].includes(k))))}`);
}
