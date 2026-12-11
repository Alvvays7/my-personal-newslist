// Pure card logic, shared by make_card.mjs (build), verify.mjs (recompute) and render_card.mjs.
// Kept separate so the verifier never has to load the builder (that caused a circular-import hang).
import fs from "node:fs";
import path from "node:path";
import * as src from "./sources.mjs";
import { detect } from "./spike.mjs";
import { onOrBefore } from "./history.mjs";

export const VERDICTS = ["TRUE", "MOSTLY TRUE", "MISLEADING", "MOSTLY FALSE", "FALSE", "CAN'T TELL"];
const r4 = x => +x.toFixed(4); // stored precision; rounded ONCE for display

// ---------- pure parts (verify.mjs reuses these to recompute) ----------
export function resolvePoint(s, ref) {
  if (ref === "latest") return s[s.length - 1];
  const m = /^(peak|low):(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2}|latest)$/.exec(ref);
  if (m) {
    const to = m[3] === "latest" ? "9999" : m[3];
    const inR = s.filter(p => p.date >= m[2] && p.date <= to);
    if (!inR.length) throw new Error(`no data in ${ref}`);
    return inR.reduce((a, p) => (m[1] === "peak" ? p.value > a.value : p.value < a.value) ? p : a);
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(ref)) { const p = onOrBefore(s, ref); if (!p) throw new Error(`no data on or before ${ref}`); return p; }
  throw new Error(`bad point reference "${ref}"`);
}
export function computeFact(f, data, counts) {
  const pt = p => ({ date: p.date, value: p.value });
  if (f.kind === "change") {
    const a = resolvePoint(data[f.series], f.from), b = resolvePoint(data[f.series], f.to);
    return { from: pt(a), to: pt(b), change: r4((b.value / a.value - 1) * 100) };
  }
  if (f.kind === "share_of_move") {
    const a = resolvePoint(data[f.series], f.start), m = resolvePoint(data[f.series], f.mid), e = resolvePoint(data[f.series], f.end);
    return { start: pt(a), mid: pt(m), end: pt(e), value: r4((a.value - m.value) / (a.value - e.value) * 100) };
  }
  if (f.kind === "first_spike") {
    const s = detect(counts[f.counts]).find(r => r.status === "SPIKE" && r.date >= (f.from || "0000"));
    if (!s) throw new Error(`no spike in ${f.counts}`);
    return { date: s.date, ratio: s.ratio, count: s.count, baseline: s.baseline };
  }
  throw new Error(`unknown fact kind ${f.kind}`);
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const fmtDate = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`;
export const fmtMoney = (v, unit) => {
  const n = v >= 1000 ? v.toLocaleString("en-US", { maximumFractionDigits: 0 }) : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return unit === "USD" ? "$" + n : unit === "USD per barrel" ? `$${n}` : `${n} ${unit}`;
};
export const fmtPct = (p, signed = true) => (signed && p > 0 ? "+" : "") + p.toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
// fill {fact.field} placeholders
export function fill(text, facts, series) {
  return text.replace(/\{(\w+)\.(\w+)\}/g, (all, id, field) => {
    const f = facts[id]; if (!f) throw new Error(`unknown fact ${id} in "${text}"`);
    const unit = f.series ? series[f.series].unit : "";
    const v = {
      change: () => fmtPct(f.change), value: () => fmtPct(f.value, false), ratio: () => f.ratio + "x", count: () => String(f.count),
      from: () => fmtMoney(f.from.value, unit), to: () => fmtMoney(f.to.value, unit), from_date: () => fmtDate(f.from.date), to_date: () => fmtDate(f.to.date),
      start: () => fmtMoney(f.start.value, unit), mid: () => fmtMoney(f.mid.value, unit), end: () => fmtMoney(f.end.value, unit),
      start_date: () => fmtDate(f.start.date), mid_date: () => fmtDate(f.mid.date), end_date: () => fmtDate(f.end.date), date: () => fmtDate(f.date)
    }[field];
    if (!v) throw new Error(`unknown field ${field} in ${all}`);
    return v();
  });
}
export function loadSeries(dir, key, meta) {
  const text = fs.readFileSync(path.join(dir, "raw", meta.raw), "utf8");
  return key.startsWith("fred:") ? src.parse.fred(text) : key.startsWith("yahoo:") ? src.parse.yahoo(text) : src.parse.coingeckoHistory(text);
}

