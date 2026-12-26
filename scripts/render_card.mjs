// Renders a claim card (card.json) as one self-contained 16:9 HTML page. No frameworks.
// Usage: node scripts/render_card.mjs docs/examples/cards/<id>     (re-renders card.html from card.json + raw/)
import fs from "node:fs";
import path from "node:path";

const VCOL = { "TRUE": "#3fb950", "MOSTLY TRUE": "#7ee787", "MISLEADING": "#e3b341", "MOSTLY FALSE": "#f0883e", "FALSE": "#f85149", "CAN'T TELL": "#9aa5b1" };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fdate = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`;
const money = (v, unit) => { const n = v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); return unit === "USD" || unit === "USD per barrel" ? "$" + n : n; };
const tickLabel = v => v >= 1000 ? "$" + (v / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "k" : "$" + v.toLocaleString("en-US", { maximumFractionDigits: 2 });

function niceStep(max, n = 4) { const raw = max / n, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; }

export function chartSvg(card, data) {
  const c = card.chart, s = data[c.series].filter(p => p.date >= c.from), unit = card.series[c.series].unit;
  const W = 1000, H = 560, L = 78, R = 24, T = 24, B = 44;
  const t0 = Date.parse(s[0].date), t1 = Date.parse(s[s.length - 1].date);
  const ymax = Math.max(...s.map(p => p.value)) * 1.12, step = niceStep(ymax);
  const x = d => L + (W - L - R) * (Date.parse(d) - t0) / (t1 - t0), y = v => T + (H - T - B) * (1 - v / ymax);
  let g = "";
  // highlight window (the claim's window)
  if (c.highlight) g += `<rect x="${x(c.highlight.from).toFixed(1)}" y="${T}" width="${(x(c.highlight.to) - x(c.highlight.from)).toFixed(1)}" height="${H - T - B}" fill="#f2b84b" opacity="0.09"/>`;
  // y grid
  for (let v = 0; v <= ymax; v += step) g += `<line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#2a313c"/><text x="${L - 10}" y="${(y(v) + 7).toFixed(1)}" class="ax" text-anchor="end">${tickLabel(v)}</text>`;
  // x: years
  const y0 = +s[0].date.slice(0, 4), y1 = +s[s.length - 1].date.slice(0, 4), every = Math.ceil((y1 - y0 + 1) / 7);
  for (let yr = y0 + (s[0].date.slice(5) === "01-01" ? 0 : 1); yr <= y1; yr++) if ((yr - y0) % every === 0) { const xx = x(`${yr}-01-01`); g += `<line x1="${xx.toFixed(1)}" x2="${xx.toFixed(1)}" y1="${H - B}" y2="${H - B + 6}" stroke="#4a5360"/><text x="${xx.toFixed(1)}" y="${H - 12}" class="ax" text-anchor="middle">${yr}</text>`; }
  // line
  g += `<path d="${s.map((p, i) => (i ? "L" : "M") + x(p.date).toFixed(1) + " " + y(p.value).toFixed(1)).join("")}" fill="none" stroke="#f2b84b" stroke-width="3" stroke-linejoin="round"/>`;
  // marks (events)
  const markX = [];
  for (const m of c.marks || []) {
    const xx = x(m.date), right = xx > W * 0.6;
    // marks close together: stack each next label higher so they don't overlap
    const lift = 62 * markX.filter(px => Math.abs(px - xx) < 260).length; markX.push(xx);
    g += `<line x1="${xx.toFixed(1)}" x2="${xx.toFixed(1)}" y1="${T}" y2="${H - B}" stroke="#f85149" stroke-width="2.5" stroke-dasharray="7 6"/>`;
    // event labels sit low in the chart, away from the price labels near the top
    g += `<text x="${(xx + (right ? -10 : 10)).toFixed(1)}" y="${H - B - 40 - lift}" class="mk" text-anchor="${right ? "end" : "start"}">${esc(m.label)}</text>`;
    g += `<text x="${(xx + (right ? -10 : 10)).toFixed(1)}" y="${H - B - 14 - lift}" class="mk sm" text-anchor="${right ? "end" : "start"}">${esc(fdate(m.date))}</text>`;
  }
  // fact points on this series
  const pts = [];
  for (const f of Object.values(card.facts)) if (f.series === c.series) for (const k of ["from", "to", "start", "mid", "end"]) if (f[k] && !pts.some(p => p.date === f[k].date)) pts.push(f[k]);
  const placed = [];
  for (const p of pts.sort((a, b) => a.date < b.date ? -1 : 1)) {
    const xx = x(p.date), yy = y(p.value), right = xx > W * 0.75;
    let ly = yy - 14;
    // if a label is already near this spot, put this one below its point
    if (placed.some(q => Math.abs(q.x - xx) < 170 && Math.abs(q.y - ly) < 34)) ly = yy + 38;
    placed.push({ x: xx, y: ly });
    g += `<circle cx="${xx.toFixed(1)}" cy="${yy.toFixed(1)}" r="7" fill="#0e1116" stroke="#e8edf3" stroke-width="3"/>`;
    g += `<text x="${(xx + (right ? -16 : 16)).toFixed(1)}" y="${ly.toFixed(1)}" class="pt" text-anchor="${right ? "end" : "start"}">${esc(money(p.value, unit))}</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(card.series[c.series].name)} since ${esc(fdate(s[0].date))}">${g}</svg>`;
}

export function renderCard(card, data) {
  const v = card.verdict, col = VCOL[v.label], seen = card.claim.as_seen || [];
  const used = Object.entries(card.series);
  const right = card.chart ? chartSvg(card, data)
    : `<div class="nochart"><div class="big">No free data answers this.</div>${card.notes.map(n => `<p>${esc(n)}</p>`).join("")}</div>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Receipts: ${esc(card.claim.text)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#06080b;display:flex;justify-content:center;padding:12px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.card{width:min(100%,1600px);aspect-ratio:16/9;container-type:inline-size;background:#0e1116;color:#e8edf3;border-radius:1.2cqw;padding:2.4cqw 2.8cqw 1.8cqw;display:grid;grid-template-columns:38% 1fr;grid-template-rows:auto 1fr auto;gap:1.2cqw 2.6cqw;overflow:hidden}
.top{grid-column:1/3;display:flex;justify-content:space-between;align-items:baseline;font-size:1.35cqw;letter-spacing:.12em;text-transform:uppercase;color:#9aa5b1}.top b{color:#f2b84b;font-size:1.7cqw}
.left{display:flex;flex-direction:column;min-height:0}
.lab{font-size:1.15cqw;letter-spacing:.12em;text-transform:uppercase;color:#9aa5b1}
.claim{font-size:2.55cqw;line-height:1.22;font-weight:650;margin:.5cqw 0 .5cqw}
.seen{font-size:1.15cqw;color:#9aa5b1}.seen a{color:#9aa5b1}
.verdict{align-self:flex-start;margin:1.6cqw 0 1.1cqw;font-size:3.4cqw;font-weight:850;letter-spacing:.03em;padding:.35cqw 1.2cqw;border:.32cqw solid ${col};color:${col};border-radius:.8cqw}
.why{font-size:1.75cqw;line-height:1.38}
.chart{min-height:0;display:flex;align-items:center}.chart svg{width:100%;height:auto;max-height:100%}
.ax{fill:#9aa5b1;font-size:22px}.mk{fill:#f85149;font-size:24px;font-weight:700}.mk.sm{font-weight:400;font-size:21px}.pt{fill:#e8edf3;font-size:26px;font-weight:700;paint-order:stroke;stroke:#0e1116;stroke-width:6px}
.nochart{border:.2cqw dashed #4a5360;border-radius:1cqw;padding:2cqw;font-size:1.6cqw;color:#c9d1d9;align-self:center}.nochart .big{font-size:2.4cqw;font-weight:750;color:#e8edf3;margin-bottom:1cqw}
.foot{grid-column:1/3;font-size:1.08cqw;line-height:1.45;color:#9aa5b1;border-top:.1cqw solid #2a313c;padding-top:.9cqw}.foot b{color:#c9d1d9}.foot a{color:#9aa5b1}
</style></head><body>
<div class="card">
  <div class="top"><span><b>Receipts</b> &nbsp;· claim check</span><span>${esc(fdate(card.created_at.slice(0, 10)))}</span></div>
  <div class="left">
    <div class="lab">The claim</div>
    <div class="claim">“${esc(card.claim.text)}”</div>
    ${seen.length ? `<div class="seen">Seen in: ${seen.map(s => `<a href="${esc(s.url)}">${esc(s.name)}</a>${s.date ? `, ${esc(fdate(s.date))}` : ""}`).join("; ")}</div>` : ""}
    <div class="verdict">${esc(v.label)}</div>
    <div class="why">${esc(v.sentence)}</div>
  </div>
  <div class="chart">${right}</div>
  <div class="foot">${used.length ? "" : `<b>No data series used.</b> Checked ${esc(fdate(card.created_at.slice(0, 10)))}: ${esc(card.claim.looked_for || "no free named source measures this claim.")}`}${used.map(([, s]) => `<b>${esc(s.name)}</b> · <a href="${esc(s.url)}">${esc(s.source)}</a> · retrieved ${esc(fdate(s.retrieved.slice(0, 10)))}. Measures: ${esc(s.measures)} Not: ${esc(s.does_not_measure)}`).join("<br>")}${card.chart && card.notes.length ? "<br>" + card.notes.map(esc).join(" ") : ""}</div>
</div>
</body></html>
`;
}

if (process.argv[1] && process.argv[1].endsWith("render_card.mjs")) {
  const dir = process.argv[2];
  const { loadSeries } = await import("./card_core.mjs");
  const card = JSON.parse(fs.readFileSync(path.join(dir, "card.json"), "utf8"));
  const data = {}; for (const [k, s] of Object.entries(card.series)) if (!k.startsWith("news:")) data[k] = loadSeries(dir, k, s);
  fs.writeFileSync(path.join(dir, "card.html"), renderCard(card, data));
  console.log("wrote", path.join(dir, "card.html"));
}
