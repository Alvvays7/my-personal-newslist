// Merges Claude's fact-checks into a briefing and REFUSES bad ones (rules from docs/FACTCHECK.md).
// Usage: node scripts/apply_checks.mjs <run-dir>
// Reads <run-dir>/checks.json:
//   { "<item id>#<news index>": { "label": "...", "why": "one plain sentence",
//       "checked_against": [{ "name": "...", "url": "https://..." }] } }
// Every shown news item must have a check. Exit code 1 (and nothing written) on any problem.
import fs from "node:fs";
import path from "node:path";
import { isSameOutlet } from "./verify.mjs";

const LABELS = ["VERIFIED", "PARTLY VERIFIED", "UNVERIFIED", "DISPUTED", "OPINION"];
const NEEDS_SOURCE = ["VERIFIED", "PARTLY VERIFIED", "DISPUTED"];
const ADVICE = /\b(you should|we recommend|buy now|sell now|time to (buy|sell)|good time to|consider (buying|selling))\b/i;

const dir = process.argv[2];
if (!dir) { console.error("usage: node scripts/apply_checks.mjs <run-dir>"); process.exit(1); }
const bf = path.join(dir, "briefing.json");
const b = JSON.parse(fs.readFileSync(bf, "utf8"));
const checks = JSON.parse(fs.readFileSync(path.join(dir, "checks.json"), "utf8"));
const problems = [];
const used = new Set();

for (const it of b.items) it.news.forEach((n, i) => {
  const id = `${it.id}#${i}`, c = checks[id];
  used.add(id);
  if (!c) return problems.push(`${id} "${n.title}": no check`);
  if (!LABELS.includes(c.label)) problems.push(`${id}: label "${c.label}" is not one of ${LABELS.join(", ")}`);
  if (!c.why || !c.why.trim()) problems.push(`${id}: "why" is empty`);
  if (c.why && c.why.length > 300) problems.push(`${id}: "why" is too long (max 300 characters, one plain sentence)`);
  if (ADVICE.test(c.why || "")) problems.push(`${id}: "why" reads like advice; give facts only`);
  const ca = c.checked_against || [];
  if (NEEDS_SOURCE.includes(c.label) && !ca.length) problems.push(`${id}: ${c.label} needs at least one "checked_against" source`);
  for (const s of ca) if (!s.name || !/^https?:\/\//.test(s.url || "")) problems.push(`${id}: every checked_against needs a name and an http(s) url`);
  if (NEEDS_SOURCE.includes(c.label) && ca.length && ca.every(s => isSameOutlet(n.outlet, s)))
    problems.push(`${id}: ${c.label} can't rest only on the article's own outlet (${n.outlet}); cite data or another source`);
  n.check = { label: c.label, why: c.why, checked_against: ca };
});
for (const id of Object.keys(checks)) if (!used.has(id)) problems.push(`${id}: check for a news item that doesn't exist`);

if (problems.length) { console.error("REFUSED, nothing written:\n- " + problems.join("\n- ")); process.exit(1); }
b.checked_at = new Date().toISOString().replace(/\.\d+Z$/, "Z");
fs.writeFileSync(bf, JSON.stringify(b, null, 2) + "\n");
const count = {}; for (const it of b.items) for (const n of it.news) count[n.check.label] = (count[n.check.label] || 0) + 1;
console.log("checks applied:", JSON.stringify(count));
const { buildFeed } = await import("./feed.mjs");
buildFeed(); // fact-check labels now show on the feed page
