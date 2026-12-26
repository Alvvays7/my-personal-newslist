// All tests. No dependencies. Usage: node tests/run.mjs   (exit code 1 if anything fails)
// Fixtures in tests/fixtures are REAL downloads (copied from data/), never made-up market data.
// The only made-up numbers are in the logic tests and the deliberate corruptions, and they say so.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { judge, detect, RULE } from "../scripts/spike.mjs";
import { coveredShare, status, articleKey, normalizeArticles } from "../scripts/live_count.mjs";
import { historyBlock, onOrBefore, onOrAfter } from "../scripts/history.mjs";
import { verifyRun, verifyCard, isSameOutlet } from "../scripts/verify.mjs";
import { parse } from "../scripts/sources.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FX = path.join(ROOT, "tests/fixtures");
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log("  ok   " + name); } catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m); };
const H = 36e5;

console.log("\n1. Spike rule (made-up counts, logic only)");
const base = { baseline: 20, days: 28, cappedShare: 0 };
t("3x and >= 10 is a spike", () => eq(judge(60, false, base).status, "SPIKE"));
t("just under 3x is normal", () => eq(judge(59, false, base).status, "normal"));
t("under 10 articles is never a spike", () => eq(judge(9, false, { baseline: 1, days: 28, cappedShare: 0 }).status, "normal"));
t("capped and not a spike is CAN'T TELL", () => eq(judge(50, true, base).status, "CANT_TELL"));
t("too many capped baseline days is CAN'T TELL", () => eq(judge(100, false, { ...base, cappedShare: 0.3 }).status, "CANT_TELL"));
t("no baseline is LEARNING", () => eq(judge(100, false, null).status, "LEARNING"));
t("rule numbers are the approved ones", () => eq([RULE.BASELINE_DAYS, RULE.MIN_BASELINE_DAYS, RULE.FACTOR, RULE.MIN_COUNT], [28, 7, 3, 10]));

console.log("\n2. Real history: 'bitcoin quantum' news, downloaded 2026-12-09");
const bq = JSON.parse(fs.readFileSync(path.join(FX, "counts-bitcoin-quantum-20261209.json"), "utf8"));
t("spike days are exactly Dec 3 and Dec 4 2026", () => eq(detect(bq).filter(r => r.status === "SPIKE").map(r => r.date), ["2026-12-03", "2026-12-04"]));

console.log("\n3. Live counting (made-up runs, logic only)");
const now = Date.parse("2026-12-20T12:00:00Z");
t("runs every 30 min cover 100%", () => eq(coveredShare(Array.from({ length: 49 }, (_, i) => ({ at: new Date(now - i * H / 2).toISOString() })), now - 24 * H, now), 1));
t("a 6-hour hole is reported, not filled", () => {
  const runs = Array.from({ length: 49 }, (_, i) => ({ at: new Date(now - i * H / 2).toISOString() })).filter(r => { const a = Date.parse(r.at); return !(a > now - 12 * H && a <= now - 6 * H); });
  ok(coveredShare(runs, now - 24 * H, now) < 0.9, "coverage should be under 90%");
  eq(status({ query: "x", articles: {}, runs }, null, now).status, "NO_DATA");
});
t("same article in 3 title formats is counted once", () => {
  const s = { articles: { "Oil Up - Crude Oil Prices Today | OilPrice.com|Crude Oil Prices Today | OilPrice.com": "2026-12-11T10:00:00Z",
    [articleKey("Oil Up", "Crude Oil Prices Today | OilPrice.com")]: "2026-12-11T10:00:00Z", "oil up|crude oil prices today | oilprice.com": "2026-12-11T10:00:00Z" } };
  eq(Object.keys(normalizeArticles(s).articles).length, 1);
});
t("normalizing twice changes nothing", () => {
  const s = { articles: { "A|B | C": "2026-12-01T00:00:00Z", "D - E|E": "2026-12-01T00:00:00Z" } };
  const once = JSON.stringify(normalizeArticles(s).articles); eq(JSON.stringify(normalizeArticles(s).articles), once);
});

console.log("\n4. Spike history (real news counts + real CoinGecko BTC prices)");
const btc = parse.coingeckoHistory(fs.readFileSync(path.join(FX, "run-good-20261209T2152Z/raw/coingecko_bitcoin_365d.json"), "utf8"));
t("Dec 3 spike: 1-day and 7-day changes recompute by hand, 30-day is n/a", () => {
  const h = historyBlock({ query: "bitcoin quantum", countsFile: bq, priceKey: "k", price: btc, today: "2026-12-20" });
  eq(h.cases.map(c => c.spike_date), ["2026-12-03"]);
  const s = onOrBefore(btc, "2026-12-03"), a1 = onOrAfter(btc, "2026-12-04");
  eq(h.cases[0].start.value, s.value, "start");
  eq(h.cases[0].after[1].change_pct, +((a1.value / s.value - 1) * 100).toFixed(2), "1d");
  eq(h.cases[0].after[30], null, "30d");
  ok(/too few/.test(h.note), "must say too few cases");
});
t("the current spike is not counted as history", () => eq(historyBlock({ query: "q", countsFile: bq, priceKey: "k", price: btc, today: "2026-12-09" }).cases.length, 0));

console.log("\n5. Self-citation");
t("StoneX article cited as its own source is caught", () => ok(isSameOutlet("www.stonex.com", { name: "FOREX.com / StoneX article (same piece)", url: "https://www.forex.com/x" }), "should match"));
t("Reuters is not The Block", () => ok(!isSameOutlet("The Block", { name: "Reuters", url: "https://www.reuters.com/x" }), "should not match"));
t("24/7 Wall St. matches its own site", () => ok(isSameOutlet("24/7 Wall St.", { name: "x", url: "https://247wallst.com/a" }), "should match"));

console.log("\n6. Real runs must PASS verification");
const { HOME } = await import("../scripts/watchlist.mjs");
const runs = fs.existsSync(path.join(HOME, "data/runs")) ? fs.readdirSync(path.join(HOME, "data/runs")).map(r => path.join(HOME, "data/runs", r)) : [];
for (const d of [path.join(FX, "run-good-20261209T2152Z"), ...runs])
  t(`${path.basename(d)} passes`, () => { const r = verifyRun(d); eq(r.problems, []); });
t("the real double-count run (2026-12-11 18:24) FAILS", () => {
  const r = verifyRun(path.join(FX, "run-doublecount-20261211T1824Z"));
  ok(r.problems.some(p => /"bitcoin": last24h is 106 but recomputes to 105/.test(p)), "must catch the bitcoin double count: " + r.problems.join("; "));
});

console.log("\n7. Corrupted copies must FAIL (each corruption is deliberate)");
const good = path.join(FX, "run-good-20261209T2152Z");
function corrupt(name, fn, expect) {
  t(name, () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-test-"));
    fs.cpSync(good, d, { recursive: true });
    const bf = path.join(d, "briefing.json"), b = JSON.parse(fs.readFileSync(bf, "utf8"));
    fn(b, d); fs.writeFileSync(bf, JSON.stringify(b));
    const r = verifyRun(d);
    fs.rmSync(d, { recursive: true });
    ok(r.problems.some(p => expect.test(p)), `expected a problem matching ${expect}, got: ${r.problems.join("; ") || "none"}`);
  });
}
corrupt("latest price +1", b => { b.items[2].latest.value += 1; }, /aapl: latest/);
corrupt("% change off by 0.01", b => { b.items[3].moves[1].change_pct += 0.01; }, /wti: move "1 year": change/);
corrupt("start value changed", b => { b.items[0].moves[1].from.value = 60000; }, /btc: move "7 days": from/);
corrupt("24h change changed", b => { b.items[1].moves[0].change_pct = 9.99; }, /eth: move "24 hours"/);
corrupt("raw download edited", (b, d) => { const f = path.join(d, "raw/fred_DCOILWTICO.csv"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("2026-12-08,84.21", "2026-12-08,90.00")); }, /wti: latest/);
corrupt("raw download missing", (b, d) => fs.rmSync(path.join(d, "raw/yahoo_AAPL.json")), /raw file missing/);
corrupt("number in phone text changed", (b, d) => { const f = path.join(d, "short.md"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("+5.29%", "+7.29%")); }, /short\.md: number "\+7\.29%"/);
corrupt("number in briefing.md changed", (b, d) => { const f = path.join(d, "briefing.md"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("84.21", "88.21")); }, /briefing\.md: number "88\.21"/);
corrupt("invented number in a check, no outside source", b => { b.items[3].news[0].check.why = "Oil hit $123.45 today."; }, /wti#0: number "\$123\.45"/);
corrupt("VERIFIED resting only on the article itself", b => { const n = b.items[0].news[2]; n.check = { label: "VERIFIED", why: "x", checked_against: [{ name: "CNBC article", url: "https://www.cnbc.com/a" }] }; }, /btc#2: VERIFIED but the only sources/);

console.log("\n8. Scripts refuse bad output end to end");
t("render refuses a corrupted run", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-test-"));
  fs.cpSync(good, d, { recursive: true });
  const bf = path.join(d, "briefing.json"), b = JSON.parse(fs.readFileSync(bf, "utf8"));
  b.items[0].latest.value = 1; fs.writeFileSync(bf, JSON.stringify(b));
  let refused = false; try { execFileSync("node", [path.join(ROOT, "scripts/render.mjs"), d], { stdio: "pipe" }); } catch { refused = true; }
  fs.rmSync(d, { recursive: true });
  ok(refused, "render.mjs should exit with an error");
});

console.log("\n9. Claim cards: real card passes, corrupted copies fail");
const ta = async (name, fn) => { try { await fn(); pass++; console.log("  ok   " + name); } catch (e) { fail++; console.log("  FAIL " + name + "\n       " + e.message); } };
const cardFx = path.join(FX, "card-btc-quantum");
const cardDirs = fs.existsSync(path.join(ROOT, "docs/examples/cards")) ? fs.readdirSync(path.join(ROOT, "docs/examples/cards")).map(c => path.join(ROOT, "docs/examples/cards", c)).filter(c => fs.existsSync(path.join(c, "card.json"))) : [];
for (const d of [cardFx, ...cardDirs]) await ta(`card ${path.basename(d)} passes`, async () => eq((await verifyCard(d)).problems, []));
async function corruptCard(name, fn, expect) {
  await ta(name, async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-card-"));
    fs.cpSync(cardFx, d, { recursive: true });
    const cf = path.join(d, "card.json"), c = JSON.parse(fs.readFileSync(cf, "utf8"));
    fn(c, d); fs.writeFileSync(cf, JSON.stringify(c, null, 2) + "\n");
    const r = await verifyCard(d);
    fs.rmSync(d, { recursive: true });
    ok(r.problems.some(p => expect.test(p)), `expected a problem matching ${expect}, got: ${r.problems.join("; ") || "none"}`);
  });
}
await corruptCard("fact value changed", c => { c.facts.share.value = 90; }, /fact share: stored/);
await corruptCard("peak price changed", c => { c.facts.before.from.value = 130000; }, /fact before: stored/);
await corruptCard("spike date changed", c => { c.facts.spike.date = "2026-11-20"; }, /fact spike: stored/);
await corruptCard("number typed into the sentence", c => { c.verdict.sentence = c.verdict.sentence.replace("84.6%", "94.6%"); }, /sentence on the card is/);
await corruptCard("digits typed into the spec sentence", c => { c.spec.verdict.sentence = "Bitcoin fell 60% before the spike."; }, /spec sentence has typed digits/);
await corruptCard("verdict not allowed", c => { c.verdict.label = "PANTS ON FIRE"; c.spec.verdict.label = "PANTS ON FIRE"; }, /not an allowed verdict/);
await corruptCard("verdict differs from spec", c => { c.verdict.label = "TRUE"; }, /differs from the spec/);
await corruptCard("chart highlight moved", c => { c.chart.highlight.from = "2026-01-01"; }, /chart highlight/);
await corruptCard("raw price edited", (c, d) => { const f = path.join(d, "raw/fred_CBBTCUSD.csv"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("2026-12-02,59279.06", "2026-12-02,69279.06")); }, /fact before: stored/);
await corruptCard("raw download missing", (c, d) => fs.rmSync(path.join(d, "raw/fred_CBBTCUSD.csv")), /raw file missing/);
await ta("card treasury-selling (no chart) passes", async () => eq((await verifyCard(path.join(FX, "card-treasury-selling"))).problems, []));
await ta("no-chart card with a verdict other than CAN'T TELL fails", async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-card-"));
  fs.cpSync(path.join(FX, "card-treasury-selling"), d, { recursive: true });
  const cf = path.join(d, "card.json"), c = JSON.parse(fs.readFileSync(cf, "utf8"));
  c.verdict.label = "FALSE"; c.spec.verdict.label = "FALSE"; fs.writeFileSync(cf, JSON.stringify(c, null, 2) + "\n");
  const r = await verifyCard(d); fs.rmSync(d, { recursive: true });
  ok(r.problems.some(p => /only a CAN'T TELL card/.test(p)), "got: " + r.problems.join("; "));
});
await corruptCard("card.html edited by hand", (c, d) => { const f = path.join(d, "card.html"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("$124,720", "$134,720")); }, /card\.html does not match/);

console.log("\n10. News feed page");
{
  const { collectStories, renderFeed } = await import("../scripts/feed.mjs");
  const { addToFeed } = await import("../scripts/live_count.mjs");
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "receipts-feed-")), "feed.json");
  const now = Date.parse("2026-12-12T00:00:00Z");
  const s1 = { title: "Bitcoin falls on quantum fears", outlet: "Reuters", url: "https://example.com/a", published: "2026-12-11T10:00:00.000Z" };
  const old = { title: "Old story", outlet: "AP", url: "https://example.com/old", published: "2026-12-01T10:00:00Z" };
  addToFeed([s1, old], { item: "btc", query: "bitcoin" }, "2026-12-11T11:00:00Z", tmp, now);
  addToFeed([{ ...s1, title: s1.title + " - Reuters" }], { item: "btc", query: "bitcoin quantum" }, "2026-12-11T12:00:00Z", tmp, now);
  const fj = JSON.parse(fs.readFileSync(tmp, "utf8"));
  t("feed keeps one copy of a story found by two searches", () => { eq(Object.keys(fj.stories).length, 1); eq(Object.values(fj.stories)[0].matches.length, 2); });
  t("feed drops stories older than 7 days", () => ok(!Object.values(fj.stories).some(s => s.title === "Old story")));
  const b1 = { run: "r1", generated_at: "2026-12-11T12:00:00Z", items: [{ id: "btc", news: [{ ...s1, query: "bitcoin", check: { label: "UNVERIFIED", why: "first" } }] }] };
  const b2 = { run: "r2", generated_at: "2026-12-11T13:00:00Z", items: [{ id: "btc", news: [{ ...s1, query: "bitcoin", check: { label: "VERIFIED", why: "second" } }, { title: "Only in briefing", outlet: "FT", url: "https://example.com/b", published: "2026-12-11T09:00:00Z", query: "bitcoin", check: { label: "NOT CHECKED", why: "" } }] }] };
  const st = collectStories(fj, [b1, b2]);
  t("feed shows the newest fact-check label", () => eq(st.find(s => s.title.startsWith("Bitcoin falls")).check.label, "VERIFIED"));
  t("feed adds briefing-only stories, NOT CHECKED stays unlabeled", () => { const o = st.find(s => s.title === "Only in briefing"); ok(o && o.check === null); });
  t("feed is newest first", () => eq(st.map(s => s.published), ["2026-12-11T10:00:00Z", "2026-12-11T09:00:00Z"]));
  t("feed page can't be broken by a headline with </script>", () => {
    const html = renderFeed({ stories: [{ title: "x</script><script>alert(1)</script>", outlet: "o", url: "u", published: "2026-12-11T10:00:00Z", matches: [{ item: "btc", query: "q" }], check: null }],
      watchlist: { items: [{ id: "btc", name: "Bitcoin" }] }, status: null, builtAt: "2026-12-12T00:00:00Z" });
    eq((html.match(/<\/script>/g) || []).length, 2);
  });
}

console.log("\n11. Plain-English briefing (digest): lines are checked against their headlines");
{
  const { prepStories, checkLines, numbers } = await import("../scripts/digest.mjs");
  const now = Date.parse("2026-12-12T00:00:00Z");
  const S = (title, published) => ({ title, outlet: "X", url: "https://example.com/" + title.length, published, matches: [{ item: "btc", query: "bitcoin" }] });
  const feed = { stories: {
    a: S("Bitcoin Slides Under $46K as Fed Rate Hikes Weigh", "2026-12-11T15:00:00Z"),
    b: S("Bitcoin briefly tops $50,000 amid AI encryption panic", "2026-12-11T19:00:00Z"),
    c: S("Bitcoin is close to a record 10th straight weekly loss", "2026-12-11T11:00:00Z"),
    old: S("Old Bitcoin story from last week", "2026-12-05T10:00:00Z") } };
  const wl = { items: [{ id: "btc", name: "Bitcoin" }, { id: "wti", name: "Oil" }] };
  const prep = prepStories(feed, wl, now);
  const L = items => checkLines(prep, { items });
  t("digest takes only the last 24 hours, newest first", () => eq(prep.items[0].stories.map(s => s.id + ":" + s.title.slice(0, 14)), ["btc-1:Bitcoin briefl", "btc-2:Bitcoin Slides", "btc-3:Bitcoin is clo"]));
  t("numbers: $50K = 50,000, ordinals, millions", () => eq(numbers("$50K, 10th, 1.3 million, 2.45%"), [50000, 10, 1300000, 2.45]));
  t("good lines pass ($50K stands for $50,000)", () => eq(L({ btc: [{ text: "Bitcoin fell under $46K after briefly topping $50K.", stories: ["btc-2", "btc-1"] }], wti: [] }), []));
  t("a made-up number is refused", () => ok(L({ btc: [{ text: "Bitcoin fell under $42K.", stories: ["btc-2"] }], wti: [] }).some(p => /42000 is not in its headlines/.test(p))));
  t("a made-up ordinal is refused", () => ok(L({ btc: [{ text: "Bitcoin nears a record 12th weekly loss.", stories: ["btc-3"] }], wti: [] }).some(p => /number 12 /.test(p))));
  t("a number from a different story is refused", () => ok(L({ btc: [{ text: "Bitcoin topped $50K.", stories: ["btc-2"] }], wti: [] }).some(p => /50000/.test(p))));
  t("a story id from another item is refused", () => ok(L({ btc: [], wti: [{ text: "Oil fell.", stories: ["btc-1"] }] }).some(p => /not one of wti's stories/.test(p))));
  t("more than 5 lines is refused", () => ok(L({ btc: Array(6).fill({ text: "Bitcoin fell.", stories: ["btc-2"] }), wti: [] }).some(p => /max 5/.test(p))));
  t("a long line is refused", () => ok(L({ btc: [{ text: "Bitcoin fell a lot today because of many different reasons that people are talking about online now.", stories: ["btc-2"] }], wti: [] }).some(p => /words, max/.test(p))));
  t("a date written as a date passes (Dec 11)", () => eq(L({ btc: [{ text: "Bitcoin slid on Dec 11.", stories: ["btc-2"] }], wti: [] }), []));
  t("a wrong date is refused (Dec 9)", () => ok(L({ btc: [{ text: "Bitcoin slid on Dec 9.", stories: ["btc-2"] }], wti: [] }).some(p => /date day 9/.test(p))));
  t("advice is refused", () => ok(L({ btc: [{ text: "Bitcoin fell; good time to buy.", stories: ["btc-2"] }], wti: [] }).some(p => /advice/.test(p))));
  t("every item must be answered (even with [])", () => ok(L({ btc: [] }).some(p => /item "wti" missing/.test(p))));
}

console.log("\n12. Morning notification");
{
  const { notifyText, checkDelivery } = await import("../scripts/notify.mjs");
  const md = "# Your news: Saturday, Dec 12\n_Last 24 hours._\n\n**Bitcoin**\n- Bitcoin slid under $46K. [read](https://x) (+2 more)\n- Second line. [read](https://y)\n\n**Apple**\n- Nothing new worth your time.\n\n**Oil**\n- Oil fell sharply. [read](https://z)\n";
  const n = notifyText(md);
  t("notification uses only each item's first checked line", () => { eq(n.title, "Newslist · Saturday, Dec 12"); eq(n.short, "Bitcoin slid under $46K. · Oil fell sharply."); });
  t("phone text lists items, skips 'nothing new'", () => eq(n.long, "Bitcoin: Bitcoin slid under $46K.\nOil: Oil fell sharply.\nOpen Claude Code for the rest."));
  t("delivery: the user's choice is required", () => ok(checkDelivery(undefined)[0].includes("ask the user")));
  t("delivery: bad time refused", () => ok(checkDelivery({ notify: "computer", time: "7am" }).length === 1));
  t("delivery: ntfy needs a long private channel name", () => ok(checkDelivery({ notify: "phone-ntfy", time: "07:00", ntfy_topic: "bitcoin" }).length === 1));
  t("delivery: valid choices pass", () => { eq(checkDelivery({ notify: "computer", time: "07:00" }), []); eq(checkDelivery({ notify: "none" }), []); });
}

console.log("\n13. First-time watchlist setup");
{
  const { checkPlan, buildWatchlist } = await import("../scripts/setup_watchlist.mjs");
  const good = [
    { name: "Bitcoin", kind: "crypto", price: { source: "coingecko", id: "bitcoin" }, news: "bitcoin" },
    { name: "Nvidia", kind: "stock", price: { source: "yahoo", id: "NVDA" }, news: "Nvidia" },
    { name: "AI chips", kind: "topic", news: "AI chips" }];
  t("a good plan passes", () => eq(checkPlan(good), []));
  t("a stock without a price source is refused", () => ok(checkPlan([{ name: "Nvidia", kind: "stock", news: "Nvidia" }]).some(p => /needs price/.test(p))));
  t("a topic with a price is refused", () => ok(checkPlan([{ name: "AI", kind: "topic", news: "AI", price: { source: "yahoo", id: "NVDA" } }]).some(p => /topic has no price/.test(p))));
  t("the same thing twice is refused", () => ok(checkPlan([good[0], { ...good[0] }]).some(p => /listed twice/.test(p))));
  t("more than 15 items is refused", () => ok(checkPlan(Array.from({ length: 16 }, (_, i) => ({ name: "T" + i, kind: "topic", news: "t" + i }))).some(p => /max 15/.test(p))));
  const wl = buildWatchlist(good);
  t("watchlist gets simple ids, news searches, and a coin's long history when setup found one", () => {
    eq(wl.items.map(i => i.id), ["bitcoin", "nvidia", "ai-chips"]); eq(wl.items[0].history, undefined);
    eq(buildWatchlist([{ ...good[0], history: { source: "yahoo", id: "BTC-USD" } }]).items[0].history, { source: "yahoo", id: "BTC-USD" });
    eq(wl.items[2].price, undefined); eq(wl.items[1].news_queries, ["Nvidia"]);
  });
}

console.log("\n14. Prices in the morning news (recomputed from saved downloads)");
{
  const { computePrice, priceLine } = await import("../scripts/prices.mjs");
  const { checkPrices } = await import("../scripts/digest.mjs");
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-prices-"));
  fs.writeFileSync(path.join(raw, "coingecko_price.json"), JSON.stringify({ bitcoin: { usd: 46497.12, usd_24h_change: -1.9349, last_updated_at: 1797037200 } }));
  fs.writeFileSync(path.join(raw, "fred_DCOILWTICO.csv"), "observation_date,DCOILWTICO\n2026-12-04,85.10\n2026-12-07,83.55\n2026-12-08,\n");
  const ts = [Date.parse("2026-12-10T14:30:00Z") / 1000, Date.parse("2026-12-11T14:30:00Z") / 1000];
  fs.writeFileSync(path.join(raw, "yahoo_NVDA.json"), JSON.stringify({ chart: { result: [{ meta: { currency: "USD" }, timestamp: ts, indicators: { quote: [{ close: [125.57, 127.695] }] } }] } }));
  const wl = { items: [{ id: "btc", price: { source: "coingecko", id: "bitcoin" } }, { id: "nvda", price: { source: "yahoo", id: "NVDA" } }, { id: "oil", price: { source: "fred", id: "DCOILWTICO" } }, { id: "ai", news_queries: ["AI"] }] };
  const P = Object.fromEntries(wl.items.map(i => [i.id, computePrice(i, raw)]));
  t("crypto: price and 24h change as CoinGecko reports them", () => { eq(P.btc.value, 46497.12); eq(P.btc.change_pct, -1.93); });
  t("stock: last close vs the one before", () => { eq(P.nvda.value, 127.695); eq(P.nvda.change_pct, 1.69); eq(P.nvda.as_of, "2026-12-11"); });
  t("FRED: a blank day is skipped, never filled", () => { eq(P.oil.as_of, "2026-12-07"); eq(P.oil.prev_date, "2026-12-04"); });
  t("topic: no price", () => eq(P.ai, null));
  t("price line is plain and dated", () => { const mon = Date.parse("2026-12-14T07:00:00Z"); eq(priceLine(P.nvda, mon), "$127.70 · up 1.7% since Dec 10 · Yahoo Finance, as of Dec 11"); eq(priceLine(P.oil, Date.parse("2026-12-08T07:00:00Z")), "$83.55 · down 1.8% since Dec 4 · FRED, as of Dec 7"); });
  t("a daily price over 3 days old says how old (a weekend doesn't)", () => { eq(priceLine(P.oil, Date.parse("2026-12-12T07:00:00Z")).endsWith("as of Dec 7 (5 days old)"), true); ok(!priceLine(P.nvda, Date.parse("2026-12-14T07:00:00Z")).includes("old")); });
  t("a missing source says so instead of guessing", () => ok(computePrice({ price: { source: "yahoo", id: "XYZ" } }, raw).error));
  const prep = { items: wl.items.map(i => ({ id: i.id, price: P[i.id] })) };
  t("matching prices pass the build check", () => eq(checkPrices(prep, wl, raw), []));
  t("an edited price fails the build check", () => { const bad = JSON.parse(JSON.stringify(prep)); bad.items[0].price.value = 56497.12; ok(checkPrices(bad, wl, raw).length === 1); });
}

console.log("\n15. Topic flag (a topic suddenly fills an item's headlines)");
{
  const { topicsOfDay, headlineTerms } = await import("../scripts/topics.mjs");
  const { computeTopics, markNew, topicLine, checkTopics } = await import("../scripts/digest.mjs");
  const { wantedDays } = await import("../scripts/headlines.mjs");
  const { notifyText } = await import("../scripts/notify.mjs");
  const outlets = ["Reuters", "CNBC", "CoinDesk", "Bloomberg", "Decrypt", "Forbes", "Yahoo"];
  const filler = ["ETF flows steady", "miners report output", "price holds level", "exchange volumes", "wallet activity", "options expiry", "custody update", "payments adoption", "mining difficulty", "treasury buys"];
  const day = (k, extra = []) => [...extra, ...Array.from({ length: 100 - extra.length }, (_, j) => ({ t: `Bitcoin ${filler[(j + k) % filler.length]} story ${j}`, o: outlets[j % outlets.length] }))];
  const quiet = Array.from({ length: 28 }, (_, k) => day(k));
  const loud = day(0, Array.from({ length: 24 }, (_, j) => ({ t: `Bitcoin quantum computing threat ${j}`, o: outlets[j % outlets.length] })));
  t("the search word, filler and outlet name are not topics", () => { const x = headlineTerms("Bitcoin falls below record - Reuters", "Reuters", "bitcoin"); ok(!x.has("bitcoin") && !x.has("below") && !x.has("reuters"), [...x].join(",")); });
  t("a quiet day flags nothing", () => eq(topicsOfDay(day(3), quiet, "bitcoin").topics, []));
  t("a topic in 24% of headlines (usually 0%) is flagged, phrase kept", () => { const r = topicsOfDay(loud, quiet, "bitcoin"); eq(r.topics[0].term, "quantum computing"); eq(r.topics[0].headlines, 24); });
  t("needs 5 different outlets", () => { const one = day(0, Array.from({ length: 24 }, (_, j) => ({ t: `Bitcoin quantum threat ${j}`, o: outlets[j % 4] }))); eq(topicsOfDay(one, quiet, "bitcoin").topics, []); });
  t("already common topics are not flagged", () => eq(topicsOfDay(loud, quiet.map((d, k) => k % 2 ? loud : d), "bitcoin").topics, []));
  // a broad item: every past day has its own big story (20% of headlines), each a different one
  const busy = Array.from({ length: 28 }, (_, k) => day(k, Array.from({ length: 20 }, (_, j) => ({ t: `Bitcoin story${k}topic headline ${j}`, o: outlets[j % outlets.length] }))));
  const story = (n, word) => day(0, Array.from({ length: n }, (_, j) => ({ t: `Bitcoin ${word} news ${j}`, o: outlets[j % outlets.length] })));
  t("broad item: a story the usual size is not flagged", () => eq(topicsOfDay(story(18, "lawsuit"), busy, "bitcoin").topics, []));
  t("broad item: a story bigger than its usual days is flagged", () => eq(topicsOfDay(story(40, "lawsuit"), busy, "bitcoin").topics[0].term, "lawsuit"));
  t("under 7 past days: LEARNING, no flag", () => eq(topicsOfDay(loud, quiet.slice(0, 6), "bitcoin").status, "LEARNING"));
  t("baseline days stop 2 days back (never overlap today)", () => { const w = wantedDays(Date.parse("2026-12-12T07:00:00Z")); eq(w.at(-1), "2026-12-10"); eq(w.length, 28); });
  const now = Date.parse("2026-12-12T07:00:00Z"), hist = { days: Object.fromEntries(wantedDays(now).map((d, k) => [d, quiet[k]])) };
  t("first day 'New today', next days 'Still big', new again after a quiet week", () => {
    const seen = {};
    eq(markNew(computeTopics(loud, hist, now, "bitcoin"), seen, "2026-12-12").topics[0].new, true);
    eq(markNew(computeTopics(loud, hist, now, "bitcoin"), seen, "2026-12-13").topics[0].new, false);
    eq(markNew(computeTopics(loud, hist, now, "bitcoin"), seen, "2026-12-25").topics[0].new, true);
  });
  t("flag line is plain", () => eq(topicLine({ term: "quantum", share: 0.24, base_share: 0.017, new: true }, "Bitcoin"), '⚡ New today: "quantum" is in 24% of Bitcoin headlines (usually 2%).'));
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-topics-"));
  fs.writeFileSync(path.join(raw, "today_bitcoin.json"), JSON.stringify({ query: "bitcoin", items: loud }));
  fs.writeFileSync(path.join(raw, "headlines_bitcoin.json"), JSON.stringify(hist));
  const prep = { generated_at: "2026-12-12T07:00:00Z", items: [{ id: "btc", topics: markNew(computeTopics(loud, hist, now, "bitcoin"), {}, "2026-12-12") }] };
  t("matching topics pass the build check", () => eq(checkTopics(prep, raw), []));
  t("an edited topic share fails the build check", () => { const bad = JSON.parse(JSON.stringify(prep)); bad.items[0].topics.topics[0].share = 0.5; eq(checkTopics(bad, raw).length, 1); });
  t("notification: plain story lines, flagged item first with ⚡, no percentages", () => {
    const n = notifyText('# Your news: Saturday, Dec 12\n\n**Gold**\n- Texas bought gold bars. [read](https://e.com/g)\n\n**Bitcoin**\n_$46,541 · down 1.5% in 24h_\n⚡ New today: "quantum" is in 24% of Bitcoin headlines (usually 2%).\n- Exchanges speed up quantum-safety plans. [read](https://e.com/a)\n- Second line. [read](https://e.com/b)\n');
    eq(n.short, "⚡ Exchanges speed up quantum-safety plans. · Texas bought gold bars.");
    eq(n.long, "⚡ Bitcoin: Exchanges speed up quantum-safety plans.\nGold: Texas bought gold bars.\nOpen Claude Code for the rest.");
  });
}

console.log("\n16. Personal files live outside the code folder");
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-home-"));
  const run = args => execFileSync("node", ["--input-type=module", "-e", args], { env: { ...process.env, NEWSLIST_HOME: home }, encoding: "utf8" }).trim();
  t("NEWSLIST_HOME decides where the watchlist is", () => eq(run('const m = await import("' + path.join(ROOT, "scripts/watchlist.mjs") + '"); console.log(m.WATCHLIST)'), path.join(home, "watchlist.json")));
  t("default home is ~/.my-personal-newslist", () => eq(execFileSync("node", ["--input-type=module", "-e", 'const m = await import("' + path.join(ROOT, "scripts/watchlist.mjs") + '"); console.log(m.HOME)'], { env: { ...process.env, NEWSLIST_HOME: "" }, encoding: "utf8" }).trim(), path.join(os.homedir(), ".my-personal-newslist")));
  t("first story save works on a brand-new computer (folders made)", () => {
    const f = path.join(home, "data/state/feed.json");
    run('const m = await import("' + path.join(ROOT, "scripts/live_count.mjs") + '"); m.addToFeed([{ title: "x", outlet: "y", url: "https://e.com/a", published: new Date().toISOString() }], { item: "i", query: "q" }, new Date().toISOString(), "' + f + '")');
    ok(fs.existsSync(f), "feed.json not written");
  });
  t("no script writes personal files into the code folder", () => {
    const bad = fs.readdirSync(path.join(ROOT, "scripts")).filter(f => f.endsWith(".mjs")).filter(f => /path\.join\(ROOT, "(data\/|watchlist\.json|delivery\.json)/.test(fs.readFileSync(path.join(ROOT, "scripts", f), "utf8")));
    eq(bad, []);
  });
}

console.log("\n17. Any market, any country");
{
  const { computePrice, priceLine } = await import("../scripts/prices.mjs");
  const { newsEdition } = await import("../scripts/watchlist.mjs");
  const { buildWatchlist } = await import("../scripts/setup_watchlist.mjs");
  const raw = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-any-"));
  const ts = [Date.parse("2026-12-10T10:00:00Z") / 1000, Date.parse("2026-12-11T10:00:00Z") / 1000];
  const y = (type, cur, a, b) => JSON.stringify({ chart: { result: [{ meta: { currency: cur, instrumentType: type }, timestamp: ts, indicators: { quote: [{ close: [a, b] }] } }] } });
  fs.writeFileSync(path.join(raw, "yahoo_^NSEI.json"), y("INDEX", "INR", 25717.5, 25921.8));
  fs.writeFileSync(path.join(raw, "yahoo_9988.HK.json"), y("EQUITY", "HKD", 85.35, 84.4));
  const mon = Date.parse("2026-12-12T07:00:00Z");
  t("an index is shown in points, not money", () => ok(priceLine(computePrice({ price: { source: "yahoo", id: "^NSEI" } }, raw), mon).startsWith("25,922 points · up 0.8%"), "index line"));
  t("a foreign stock keeps its own currency", () => ok(priceLine(computePrice({ price: { source: "yahoo", id: "9988.HK" } }, raw), mon).startsWith("84.40 HKD · down 1.1%"), "HKD line"));
  const wf = path.join(raw, "wl.json");
  t("news country defaults to US", () => eq(newsEdition(path.join(raw, "none.json")), "hl=en-US&gl=US&ceid=US:en"));
  t("news country from the watchlist (India)", () => { fs.writeFileSync(wf, JSON.stringify({ news_country: "IN" })); eq(newsEdition(wf), "hl=en-IN&gl=IN&ceid=IN:en"); });
  t("a bad country code falls back to US", () => { fs.writeFileSync(wf, JSON.stringify({ news_country: "india" })); eq(newsEdition(wf), "hl=en-US&gl=US&ceid=US:en"); });
  t("changing what you follow keeps your news country", () => eq(buildWatchlist([{ name: "X", kind: "topic", news: "x" }], { news_country: "GB" }).news_country, "GB"));
}

console.log("\n18. Any language, any name");
{
  const { slug } = await import("../scripts/news_counts.mjs");
  const { itemId } = await import("../scripts/setup_watchlist.mjs");
  const { headlineTerms } = await import("../scripts/topics.mjs");
  t("plain searches keep their old readable file names", () => { eq(slug("oil price"), "oil-price"); eq(slug("bitcoin"), "bitcoin"); });
  t("non-English searches get their own files (never empty, never shared)", () => {
    const names = ["北京 空气", "मुंबई बारिश", "Россия", "café culture", "C++", "C", "C#"].map(slug);
    ok(names.every(n => n.length > 0), names.join(",")); eq(new Set(names).size, names.length);
  });
  t("item ids keep any language's letters", () => { eq(itemId("Café culture", new Set()), "café-culture"); eq(itemId("मुंबई बारिश", new Set()), "मुंबई-बारिश"); });
  const { newsEdition } = await import("../scripts/watchlist.mjs");
  const { buildWatchlist } = await import("../scripts/setup_watchlist.mjs");
  const lf = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "receipts-lang-")), "wl.json");
  t("news language from the watchlist (Hindi, India)", () => { fs.writeFileSync(lf, JSON.stringify({ news_country: "IN", news_language: "hi" })); eq(newsEdition(lf), "hl=hi-IN&gl=IN&ceid=IN:hi"); });
  t("a bad language code falls back to English", () => { fs.writeFileSync(lf, JSON.stringify({ news_language: "Hindi" })); eq(newsEdition(lf), "hl=en-US&gl=US&ceid=US:en"); });
  t("changing what you follow keeps your news language", () => eq(buildWatchlist([{ name: "X", kind: "topic", news: "x" }], { news_language: "ja" }).news_language, "ja"));
  t("Chinese headlines give real words for the topic flag", () => { const x = headlineTerms("量子计算威胁比特币安全", "财新", "比特币"); ok(x.has("量子") && x.has("安全") && !x.has("比特"), [...x].join(",")); });
  t("Hindi words stay whole for the topic flag", () => ok(headlineTerms("मुंबई में भारी बारिश से जलभराव", "आज तक", "मुंबई").has("जलभराव"), "जलभराव missing"));
}

console.log("\n19. Names in a line must be in its headlines");
{
  const { checkLines } = await import("../scripts/digest.mjs");
  const st = (id, title) => ({ id, title, published: "2026-12-11T10:00:00Z" });
  const prep = { items: [{ id: "pl", name: "Premier League", stories: [
    st("pl-1", "Thibaut Courtois: If Those in Charge of Manchester City Have Cheated, It Has to Be Paid for"),
    st("pl-2", "Japan's Oshima Shipbuilding Completes Bulker"), st("pl-3", "2 Indian yards added To European list"),
    st("pl-4", "Nvidia CEO's hearings anger U.S. lawmakers"), st("pl-5", "दिल्ली में AQI 438 से गिरकर 214 पर आया") ] }] };
  const run = (text, stories) => checkLines(prep, { items: { pl: [{ text, stories }] } });
  t("a name not in the headline is refused (Real Madrid)", () => ok(run("Real Madrid's Courtois says Man City must pay if they cheated.", ["pl-1"]).some(p => p.includes('"Madrid"')), "Madrid not caught"));
  t("short forms and spelling changes pass (Man City, Japanese, Europe, US)", () => {
    eq(run("Courtois says Man City must pay if they cheated.", ["pl-1"]), []);
    eq(run("A Japanese shipyard finished a new bulker.", ["pl-2"]), []);
    eq(run("Europe added 2 Indian yards to its list.", ["pl-3"]), []);
    eq(run("US lawmakers are angry at the Nvidia CEO.", ["pl-4"]), []);
  });
  t("other scripts: acronyms are checked, the rest is not case-based", () => { eq(run("दिल्ली में AQI 438 से गिरकर 214 पर आया।", ["pl-5"]), []); ok(run("दिल्ली में PM2 AQI 438 से गिरकर 214 पर आया।", ["pl-5"]).length > 0, "PM2 not caught"); });
}

console.log("\n20. The topic flag catches up a few days each morning");
{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-catchup-"));
  // fake Google News: one headline per day; a "background download" writes an old day while the morning run works
  const script = `
    import fs from "node:fs";
    const H = await import(${JSON.stringify(path.join(ROOT, "scripts/headlines.mjs"))});
    let calls = 0;
    globalThis.fetch = async url => { calls++;
      if (calls === 2) { const f = H.historyFile("x"); const d = JSON.parse(fs.readFileSync(f, "utf8")); d.days["2026-11-20"] = [{ t: "bg", o: "o" }]; fs.writeFileSync(f, JSON.stringify(d)); }
      return { ok: true, status: 200, text: async () => "<rss><channel><item><title>x news - Outlet</title><source>Outlet</source><pubDate>Thu, 10 Dec 2026 10:00:00 GMT</pubDate><link>https://e.x/1</link></item></channel></rss>" }; };
    const now = Date.parse("2026-12-12T07:00:00Z"), log = () => {};
    // 4 old days already saved (4 + 3 new = 7, enough for the flag, so the morning run fetches 3)
    fs.mkdirSync(${JSON.stringify(path.join(home, "data/state"))}, { recursive: true });
    fs.writeFileSync(H.historyFile("x"), JSON.stringify({ query: "x", days: Object.fromEntries(["2026-11-14", "2026-11-15", "2026-11-16", "2026-11-17"].map(d => [d, [{ t: "old", o: "o" }]])) }));
    const a = await H.fillHistory("x", { nowMs: now, quick: true, pause: 0, log });
    const b = await H.fillHistory("x", { nowMs: now, quick: true, pause: 0, log });
    const disk = JSON.parse(fs.readFileSync(H.historyFile("x"), "utf8"));
    console.log(JSON.stringify({ calls, first: Object.keys(a.days).sort(), disk: Object.keys(disk.days).sort() }));`;
  const out = JSON.parse(execFileSync("node", ["--input-type=module", "-e", script], { env: { ...process.env, NEWSLIST_HOME: home }, encoding: "utf8" }).trim());
  t("a morning downloads only the 3 newest missing days", () => eq(out.first.filter(d => d > "2026-12-01"), ["2026-12-08", "2026-12-09", "2026-12-10"]));
  t("the next morning continues further back", () => ok(out.disk.includes("2026-12-05") && out.calls === 6, JSON.stringify(out)));
  t("days written by another download meanwhile are kept", () => ok(out.disk.includes("2026-11-20"), out.disk.join(",")));
}

console.log("\n21. The setup search check shows headlines from the whole list");
{
  const { spread } = await import("../scripts/setup_watchlist.mjs");
  const a = Array.from({ length: 100 }, (_, i) => i);
  t("20 of 100: first and last included, evenly spread", () => { const x = spread(a, 20); eq(x.length, 20); eq(x[0], 0); eq(x[19], 99); ok(new Set(x).size === 20, "repeats"); });
  t("fewer than 20: all of them", () => eq(spread([1, 2, 3], 20), [1, 2, 3]));
}

console.log("\n22. Computer pop-up on Mac, Linux and Windows");
{
  const { computerCommand, WINDOWS_TOAST } = await import("../scripts/notify.mjs");
  const evil = `Ships "sink" $(rm -rf ~); <b>&amp;</b> ' \` 量子`;
  t("Mac and Linux commands", () => { eq(computerCommand("darwin", "T", "x").cmd, "osascript"); eq(computerCommand("linux", "T", "x").args, ["T", "x"]); });
  t("Windows: built-in PowerShell, script decodes exactly", () => { const c = computerCommand("win32", "T", "x"); eq(c.cmd, "powershell.exe"); eq(Buffer.from(c.args.at(-1), "base64").toString("utf16le"), WINDOWS_TOAST); });
  t("Windows: the headline goes only in the environment, never in the script", () => { const c = computerCommand("win32", "Receipts", evil); eq(c.env.RECEIPTS_TEXT, evil); ok(!c.args.join(" ").includes("rm -rf") && !WINDOWS_TOAST.includes("rm -rf"), "text leaked into the command"); ok(WINDOWS_TOAST.includes("CreateTextNode($env:RECEIPTS_TEXT)"), "not a text node"); });
  t("other systems: no pop-up", () => eq(computerCommand("freebsd", "T", "x"), null));
}

{
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "receipts-busy-"));
  const script = `const H = await import(${JSON.stringify(path.join(ROOT, "scripts/headlines.mjs"))}); const fs = await import("node:fs");
    fs.mkdirSync(${JSON.stringify(path.join(home, "data/state"))}, { recursive: true }); fs.writeFileSync(H.historyFile("x"), JSON.stringify({ query: "x", days: Object.fromEntries(H.wantedDays(Date.now()).slice(0, 4).map(d => [d, [{ t: "old", o: "o" }]])) }));
    if (process.env.MARK === "live") fs.writeFileSync(H.markerFile(H.historyFile("x")), JSON.stringify({ pid: process.pid, at: Date.now() }));
    if (process.env.MARK === "dead") fs.writeFileSync(H.markerFile(H.historyFile("x")), JSON.stringify({ pid: 999999, at: Date.now() }));
    let calls = 0; globalThis.fetch = async () => { calls++; throw new Error("no"); };
    await H.fillHistory("x", { quick: true, pause: 0, log: () => {} }); console.log(calls);`;
  const run = mark => execFileSync("node", ["--input-type=module", "-e", script], { env: { ...process.env, NEWSLIST_HOME: home, MARK: mark }, encoding: "utf8" }).trim();
  t("20. while the setup download is still running, the morning run leaves that search alone", () => eq(run("live"), "0"));
  t("20. a file just written by an earlier morning run is not a download: the morning run catches up (bug found 2026-12-21)", () => eq(run("none"), "3"));
  t("20. a marker left by a download that died does not block", () => eq(run("dead"), "3"));
}

console.log("\n35. Faster first run: no waiting for past headlines that cannot make a flag yet");
{
  const H = await import("../scripts/headlines.mjs");
  const now = Date.parse("2026-12-26T09:00:00Z"), days = H.wantedDays(now), with_ = n => ({ days: Object.fromEntries(days.slice(0, n).map(d => [d, []])) });
  t("a new user (no past days): fetch none now, the background download does them", () => eq(H.quickDays(with_(0), now), 0));
  t("3 days saved: 3 more still is not 7, fetch none", () => eq(H.quickDays(with_(3), now), 0));
  t("4 days saved: 3 more makes 7, the flag works today, fetch 3", () => eq(H.quickDays(with_(4), now), 3));
  t("27 of 28 days saved: fetch the 1 missing", () => eq(H.quickDays(with_(27), now), 1));
  t("all 28 saved: nothing to fetch", () => eq(H.quickDays(with_(28), now), 0));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "newslist-bg-"));
  const script = `const H = await import(${JSON.stringify(path.join(ROOT, "scripts/headlines.mjs"))}); const fs = await import("node:fs");
    fs.mkdirSync(${JSON.stringify(path.join(home, "data/state"))}, { recursive: true });
    let calls = 0; globalThis.fetch = async () => { calls++; throw new Error("no"); };
    await H.fillHistory("x", { quick: true, pause: 0, log: () => {} });
    if (process.env.MARK === "live") fs.writeFileSync(H.markerFile(H.historyFile("x")), JSON.stringify({ pid: process.pid, at: Date.now() }));
    console.log(calls + " " + H.startBackground(["x"]));`;
  const run = (env) => execFileSync("node", ["--input-type=module", "-e", script], { env: { ...process.env, NEWSLIST_HOME: home, ...env }, encoding: "utf8" }).trim();
  t("a new user's first news makes no past-day searches", () => eq(run({ NEWSLIST_NO_BACKGROUND: "1" }).split(" ")[0], "0"));
  t("the background download is not started twice", () => eq(run({ MARK: "live" }), "0 false"));
  t("NEWSLIST_NO_BACKGROUND=1 turns it off", () => eq(run({ NEWSLIST_NO_BACKGROUND: "1" }), "0 false"));
}

console.log("\n23. Likes and dislikes");
{
  const { addNote, likesText } = await import("../scripts/likes.mjs");
  const ids = ["tesla", "k-pop"], items = [{ id: "tesla", name: "Tesla" }, { id: "k-pop", name: "K-pop" }];
  let l = { notes: [] };
  t("a like and a dislike are saved", () => { l = addNote(l, ids, "tesla", "like", "Cybercab  news", "2026-12-12").likes; l = addNote(l, ids, "all", "dislike", "price predictions", "2026-12-12").likes; eq(l.notes.length, 2); eq(l.notes[0].text, "Cybercab news"); });
  t("unknown item, wrong kind, empty or too long: refused", () => { ok(addNote(l, ids, "teslaa", "like", "x").error); ok(addNote(l, ids, "all", "love", "x").error); ok(addNote(l, ids, "all", "like", "  ").error); ok(addNote(l, ids, "all", "like", "x".repeat(201)).error); });
  t("the same note twice is kept once", () => eq(addNote(l, ids, "tesla", "like", "cybercab news").likes.notes.length, 2));
  t("printed at the top of the stories, in plain words", () => { const x = likesText(l, items); ok(x.startsWith("WHAT THE USER LIKES") && x.includes("- Tesla: likes Cybercab news") && x.includes("- Everything: doesn't want price predictions"), x); });
  t("notes for an item no longer followed are left out; none at all prints nothing", () => { eq(likesText(l, [{ id: "k-pop", name: "K-pop" }]).includes("Tesla"), false); ok(likesText({ notes: [] }, items).includes("Level: 2 NORMAL")); });
}

console.log("\n24. Pages that are never news");
{
  const { searchQuery, isNotNews, parseItems } = await import("../scripts/news_counts.mjs");
  t("price widgets, converters and betting pages are dropped", () => ["1 FROG to ETH - FROGCOIN to Ethereum Live Exchange Rate", "ETH price range on Dec 12, 2026 at 7am EST Prediction Market",
    "Ethereum price Today at 7:00 am ET Prediction & Odds - Ethereum", "Equinor ASA (EQNR.OL) stock price, news, quote and history", "HKD At Par Price, HKDAP Price, Live Charts, and Marketcap - Coinbase"].forEach(x => ok(isNotNews(x), x)));
  t("real news about prices, rates and prediction markets is kept", () => ["Crude Oil Price Today: Brent Falls to $89", "Polymarket prediction market draws record bets", "Rupee exchange rate hits record low",
    "Kids lost $17M while institutions made $200M: inside NYC's case against prediction markets"].forEach(x => ok(!isNotNews(x), x)));
  t("the search excludes them, except words the user searches for", () => { ok(searchQuery("Ethereum").includes('-"prediction market"')); ok(!searchQuery("prediction markets").includes('-"prediction market"')); ok(!searchQuery("rupee exchange rate").includes("exchange rate\" ")); });
  t("titles with line breaks become one line", () => eq(parseItems("<rss><item><title>BTS photos\n\nCourtesy: x - Facebook</title><source>Facebook</source><link>u</link><pubDate>Thu, 10 Dec 2026 10:00:00 GMT</pubDate></item></rss>")[0].title, "BTS photos Courtesy: x"));
}

console.log("\n25. Names: the outlet counts as a source");
{
  const { checkLines } = await import("../scripts/digest.mjs");
  const prep = { items: [{ id: "t", name: "Tesla", stories: [{ id: "t-1", title: "After SpaceX-Tesla Merger Talks Fail, Musk Fans Feel Betrayed", outlet: "WSJ", published: "2026-12-12T10:00:00Z" }] }] };
  t("\"the WSJ reports\" passes, another paper does not", () => { eq(checkLines(prep, { items: { t: [{ text: "SpaceX-Tesla merger talks ended, the WSJ reports.", stories: ["t-1"] }] } }), []); ok(checkLines(prep, { items: { t: [{ text: "SpaceX-Tesla merger talks ended, Reuters reports.", stories: ["t-1"] }] } }).length); });
}

console.log("\n26. Only what's new since you last asked");
{
  const { seenBefore, addShown, prepStories, storiesText, windowText } = await import("../scripts/digest.mjs");
  const now = Date.parse("2026-12-12T18:00:00Z");
  const st = (u, h) => ({ title: "T " + u, outlet: "O", url: u, published: new Date(now - h * 3600e3).toISOString(), matches: [{ item: "t" }] });
  const feed = { stories: { a: st("a", 9), b: st("b", 8), c: st("c", 2) } }, wl = { items: [{ id: "t", name: "Tesla" }] };
  const morning = prepStories(feed, wl, now - 6 * 3600e3);
  const shown = addShown({ builds: [] }, morning, { items: { t: [{ text: "Cybercab rides began.", stories: ["t-1"] }] } }, now - 6 * 3600e3);
  t("every story shown is remembered, not only those with a line", () => eq(shown.builds[0].urls.sort(), ["a", "b"]));
  t("the next ask has only stories that came out since", () => eq(prepStories(feed, wl, now, 24, seenBefore(shown)).items[0].stories.map(s => s.url), ["c"]));
  t("last time's lines go to Claude, with when", () => { const p = prepStories(feed, wl, now, 24, seenBefore(shown)); ok(storiesText(p).startsWith("ALREADY TOLD THE USER") && storiesText(p).includes("- Tesla: Cybercab rides began.")); ok(windowText(p).startsWith("New since you last asked")); });
  t("--again redoes the latest news: nothing left out, nothing 'already told'", () => { const p = prepStories(feed, wl, now, 24, seenBefore(shown, true)); eq(p.items[0].stories.length, 3); eq(storiesText(p).includes("ALREADY TOLD"), false); eq(windowText(p), "Last 24 hours"); });
  t("rebuilding the same news replaces it; older than 7 days is dropped", () => { eq(addShown(shown, morning, { items: {} }, now).builds.length, 1); eq(addShown(shown, { ...morning, generated_at: "2026-12-12T17:00:00Z" }, { items: {} }, now + 8 * 864e5).builds.length, 1); });
  t("the first ask ever is unchanged (last 24 hours)", () => eq(windowText(prepStories(feed, wl, now)), "Last 24 hours"));
}

console.log("\n27. What did I miss: catching up after days away");
{
  const { catchUpHours, missedDays, prepStories, windowText } = await import("../scripts/digest.mjs");
  const H = 3600e3, now = Date.parse("2026-12-12T18:00:00Z");
  t("asked again within a day: last 24 hours", () => { eq(catchUpHours(null, 5 * H), 24); eq(catchUpHours(null, null), 24); });
  t("away 3 days: since then; away 10 days: 7 days at most", () => { eq(catchUpHours(null, 72 * H), 72); eq(catchUpHours(null, 240 * H), 168); });
  t("asked for a number of hours: that, up to 7 days", () => { eq(catchUpHours(72, 2 * H), 72); eq(catchUpHours(1000, null), 168); });
  t("one search per missed day, beyond the normal last 24 hours", () => { eq(missedDays(now, 24), []); eq(missedDays(now, 72), ["2026-12-09", "2026-12-10", "2026-12-11"]); });
  t("long windows: at most 150 stories per item, spread over the days", () => {
    const stories = {}; for (let k = 0; k < 400; k++) stories["s" + k] = { title: "T" + k, outlet: "O", url: "u" + k, published: new Date(now - k * 0.15 * H).toISOString(), matches: [{ item: "t" }] };
    const p = prepStories({ stories }, { items: [{ id: "t", name: "T" }] }, now, 72);
    eq(p.items[0].stories.length, 150); ok(Date.parse(p.items[0].stories.at(-1).published) < now - 50 * H, "oldest day missing");
  });
  t("the header says days", () => eq(windowText({ hours: 72, since: null, generated_at: "2026-12-12T18:00:00Z" }), "Last 3 days"));
}

console.log("\n28. Shorter news: top today, length setting, quiet items folded");
{
  const { checkTop, checkLines, renderMd } = await import("../scripts/digest.mjs");
  const { notifyText } = await import("../scripts/notify.mjs");
  const { likesText } = await import("../scripts/likes.mjs");
  const st = (id, title) => ({ id, title, outlet: "O", url: "https://x/" + id, published: "2026-12-12T10:00:00Z" });
  const prep = { generated_at: "2026-12-12T12:00:00Z", hours: 24, items: [
    { id: "t", name: "Tesla", stories: [st("t-1", "Cybercab starts rides in Miami"), st("t-2", "Tesla sales rise in Europe")], price: null },
    { id: "k", name: "K-pop", stories: [st("k-1", "BTS tops tour chart")], price: null },
    { id: "c", name: "Climate lawsuits", stories: [], price: null } ] };
  const lines = { top: [{ item: "k", line: 1 }], items: { t: [{ text: "Cybercab started rides in Miami.", stories: ["t-1"] }, { text: "Tesla sales rose in Europe.", stories: ["t-2"] }], k: [{ text: "BTS topped the tour chart.", stories: ["k-1"] }], c: [] } };
  t("top today points at real lines; a wrong pointer, a repeat or more than 3 is refused", () => {
    eq(checkTop(prep, lines), []);
    ok(checkTop(prep, { ...lines, top: [{ item: "t", line: 3 }] }).length); ok(checkTop(prep, { ...lines, top: [{ item: "k", line: 1 }, { item: "k", line: 1 }] }).length);
    ok(checkTop(prep, { ...lines, top: [1, 2, 3, 4].map(() => ({ item: "t", line: 1 })) }).some(p => p.includes("max 3")));
  });
  t("the length setting is enforced by the build", () => { eq(checkLines(prep, lines, 2), []); ok(checkLines(prep, lines, 1).some(p => p.includes("length setting"))); });
  const md = renderMd(prep, lines);
  t("top today comes first; quiet items are one line at the end", () => { ok(md.indexOf("## Top today") < md.indexOf("**Tesla**") && md.includes("1. K-pop: BTS topped the tour chart.")); ok(md.includes("_Nothing new worth your time: Climate lawsuits._") && !md.includes("**Climate lawsuits**")); });
  t("the notification (parked) still reads items, not the top list", () => eq(notifyText(md).long.split("\n")[0], "Tesla: Cybercab started rides in Miami."));
  t("the length shows at the top of the stories", () => ok(likesText({ notes: [], max_lines: 2 }, []).includes("At most 2 lines per item")));
}

console.log("\n29. Tell me more: answers only from headlines, checked like the lines");
{
  globalThis.__ln = await import("../scripts/digest.mjs");
  const { relatedStories, numberStories, checkMore } = await import("../scripts/more.mjs");
  const st = (id, title) => ({ id, title, outlet: "O", url: "https://x/" + id, published: "2026-12-11T10:00:00Z" });
  const item = { id: "t", name: "Tesla", stories: [st("t-1", "Tesla launches Cybercab rides in Miami"), st("t-2", "Miami Cybercab fleet set to reach 300"), st("t-3", "Tesla sales rise in Europe")] };
  const rel = relatedStories(item, { text: "Cybercab rides began in Miami.", stories: ["t-1"] });
  t("the line's own stories first, then related ones from the same day (not unrelated ones)", () => eq(rel.map(s => s.id), ["t-1", "t-2"]));
  const more = { item_name: "Tesla", stories: numberStories(rel) };
  t("stories are numbered m-1, m-2... and repeats kept once", () => { eq(more.stories.map(s => s.id), ["m-1", "m-2"]); eq(numberStories([...rel, rel[0]]).length, 2); });
  t("a right answer passes", () => eq(checkMore(more, { lines: [{ text: "The Miami fleet is set to reach 300.", stories: ["m-2"] }] }), []));
  t("a made-up number or name is refused", () => { ok(checkMore(more, { lines: [{ text: "The Miami fleet is set to reach 500.", stories: ["m-2"] }] }).length); ok(checkMore(more, { lines: [{ text: "The Miami fleet now faces Waymo.", stories: ["m-2"] }] }).length); });
  t("a two-word name at the start is checked too (Real Madrid); \"The FTC\" and \"Scientists say\" are fine", () => {
    const { lineNames } = globalThis.__ln;
    eq(lineNames("Real Madrid's Courtois says City must pay."), ["Real", "Madrid", "Courtois", "City"]);
    eq(lineNames("The FTC pushed back on DC's lawsuit."), ["FTC", "DC"]); eq(lineNames("Scientists may explain the red dots."), []);
  });
  t("no lines or more than 6 is refused", () => { ok(checkMore(more, { lines: [] }).length); ok(checkMore(more, { lines: Array(7).fill({ text: "Cybercab rides began.", stories: ["m-1"] }) }).length); });
}

console.log("\n30. Price context: 1 week, 1 month, 1 year");
{
  const { periodChanges, priceLine } = await import("../scripts/prices.mjs");
  const days = []; for (let k = 400; k >= 0; k--) days.push({ date: new Date(Date.parse("2026-12-11") - k * 864e5).toISOString().slice(0, 10), value: 100 + (400 - k) * 0.1 });
  const p = periodChanges(days, "2026-12-11", 140);
  t("each change uses the real price on that date", () => { eq(p.map(x => x.label), ["1 week", "1 month", "1 year"]); eq(p[0].from, "2026-12-04"); eq(p[2].from, "2025-12-11"); eq(p[0].pct, +((140 / days.find(d => d.date === "2026-12-04").value - 1) * 100).toFixed(2)); });
  t("a weekend or holiday uses the last price before it (never invented)", () => eq(periodChanges(days.filter(d => d.date !== "2026-12-04"), "2026-12-11", 140)[0].from, "2026-12-03"));
  t("no price within 7 days of the date: shown as no data", () => { const gap = days.filter(d => d.date < "2026-11-01" || d.date > "2026-11-20"); eq(periodChanges(gap, "2026-12-11", 140)[1].pct, null); });
  t("a free history starting a day late says its real start date, not \"1 year\"", () => eq(periodChanges(days.filter(d => d.date >= "2025-12-13"), "2026-12-11", 140)[2].label, "since Dec 13, 2025"));
  t("the line reads plainly; a gap says so; all gaps are left out", () => {
    const base = { source: "Yahoo Finance", value: 140, change_pct: 1, basis: "day", prev_date: "2026-12-10", as_of: "2026-12-11", currency: "USD" };
    ok(priceLine({ ...base, periods: [{ label: "1 week", pct: 3.04 }, { label: "1 month", pct: null }, { label: "1 year", pct: -40 }] }, Date.parse("2026-12-12")).includes("1 week up 3.0%, 1 month no data, 1 year down 40.0%"));
    eq(priceLine({ ...base, periods: [{ label: "1 week", pct: null }] }, Date.parse("2026-12-12")).includes("no data"), false);
  });
}

console.log("\n31. News levels: quick, normal (default), newspaper, deep");
{
  const { maxLinesFor, likesText, levelOf, parseLevel } = await import("../scripts/likes.mjs");
  const { shortPrice, priceSources } = await import("../scripts/prices.mjs");
  const { renderMd, renderHtml, checkLines } = await import("../scripts/digest.mjs");
  const { isNotNews } = await import("../scripts/news_counts.mjs");
  const { notifyText } = await import("../scripts/notify.mjs");
  t("4 levels: quick 1 line, normal 2 (default), newspaper 3, deep 8; a length setting can only lower it", () => {
    eq([1, 2, 3, 4].map(level => maxLinesFor({ notes: [], level })), [1, 2, 3, 8]); eq(maxLinesFor({ notes: [] }), 2);
    eq(maxLinesFor({ notes: [], level: 4, max_lines: 3 }), 3); eq(maxLinesFor({ notes: [], level: 1, max_lines: 4 }), 1);
  });
  t("an older \"detailed\" setting counts as deep; level words and numbers are read; nonsense is not", () => {
    eq(levelOf({ notes: [], detail: "detailed" }), 4); eq(levelOf({ notes: [], level: 9 }), 2);
    eq(["quick", "Normal", "newspaper", "deep", "3"].map(parseLevel), [1, 2, 3, 4, 3]); eq(parseLevel("5"), null); eq(parseLevel("max"), null);
  });
  t("the stories tell Claude the level", () => { ok(likesText({ notes: [] }, []).includes("Level: 2 NORMAL. At most 2 lines")); ok(likesText({ notes: [], level: 4 }, []).includes("Level: 4 DEEP. At most 8 lines")); });
  const silver = { source: "Yahoo Finance", value: 43.29, change_pct: -1.4, basis: "day", prev_date: "2026-12-10", as_of: "2026-12-11", currency: "USD", periods: [{ label: "1 week", pct: -5.2 }] };
  const btc = { source: "CoinGecko", value: 47683, change_pct: 1.9, basis: "24h", as_of: "2026-12-13T10:00:00Z", currency: "USD" };
  const now = Date.parse("2026-12-13T08:00:00Z");
  t("simple price is the price alone; old prices still say how old; a failure says so", () => {
    eq(shortPrice(silver, now), "$43.29"); eq(shortPrice(silver, Date.parse("2026-12-17T08:00:00Z")), "$43.29 (6 days old)"); eq(shortPrice({ error: "HTTP 500" }, now), "price unavailable today");
  });
  t("sources and dates are named once, at the end", () => eq(priceSources([silver, btc, null, { error: "x" }]), "Yahoo Finance, Dec 11 · CoinGecko, Dec 13"));
  const st = (id, title) => ({ id, title, source: "Reuters", url: "https://example.com/" + id, published: "2026-12-13T05:00:00Z" });
  const prep = { generated_at: "2026-12-13T08:00:00Z", hours: 24, items: [
    { id: "silver", name: "Silver", stories: [st("silver-1", "Gold and silver prices tumble as crude oil falls 7%")], price: silver },
    { id: "btc", name: "Bitcoin", stories: [st("btc-1", "Bitcoin rebounds toward $48K")], price: btc } ] };
  const lines = { items: { silver: [{ text: "Gold and silver prices tumbled as crude oil fell 7%.", stories: ["silver-1"] }], btc: [{ text: "Bitcoin rebounded toward $48K.", stories: ["btc-1"] }] } };
  const simple = renderMd(prep, lines), detailed = renderMd(prep, lines, { detailed: true });
  t("simple: name and price only; no moves, sources, dates, times or links in the chat", () => {
    ok(simple.includes("**Silver** · $43.29\n")); ok(!simple.includes("down 1.4%")); ok(!simple.includes("1 week"));
    ok(!simple.includes("Yahoo")); ok(!simple.includes("CoinGecko")); ok(!simple.includes("http")); ok(!simple.includes("[read]")); ok(!simple.includes("Last 24 hours"));
  });
  t("detailed: the full price line and links as before", () => { ok(detailed.includes("down 1.4% since Dec 10")); ok(detailed.includes("[read](https://example.com/btc-1)")); });
  t("simple: a quiet item with a price is named once, in the Nothing new line, with its price", () => {
    const m = renderMd(prep, { items: { silver: [], btc: lines.items.btc } }); ok(!m.includes("**Silver**")); ok(m.includes("_Nothing new worth your time: Silver $43.29._"));
  });
  t("a catch-up still says how many days it covers", () => ok(renderMd({ ...prep, hours: 72 }, lines).includes("_Catching up on the last 3 days._")));
  t("simple topic flag: one plain line without percentages, the longer phrase kept, only when the item has lines", () => {
    const fl = [{ term: "astra", new: true, share: 0.81, base_share: 0.1 }, { term: "launches astra", new: true, share: 0.49, base_share: 0.02 }];
    const p2 = { ...prep, items: [{ ...prep.items[1], topics: { topics: fl } }, { id: "ai", name: "New AI models", stories: [], price: null, topics: { topics: fl } }] };
    const m = renderMd(p2, { items: { btc: lines.items.btc, ai: [] } });
    ok(m.includes('⚡ Lots of news today about "launches astra".')); ok(!m.includes("%")); eq(m.split("⚡").length - 1, 1);
    ok(renderMd(p2, { items: { btc: lines.items.btc, ai: [] } }, { detailed: true }).includes("81%"));
  });
  t("the page: short price in the heading, source and date under the item", () => { const h = renderHtml(prep, lines); ok(h.includes('Silver <span class="sp">$43.29</span>')); ok(h.includes("price: Yahoo Finance, Dec 11")); ok(renderHtml(prep, lines, { detailed: true }).includes("down 1.4%")); });
  t("the (parked) notification still reads items when a price sits beside the name", () => eq(notifyText(simple).long.split("\n")[0], "Silver: Gold and silver prices tumbled as crude oil fell 7%."));
  t("a 3rd line is refused at the normal level; deep allows 8", () => { ok(checkLines(prep, { items: { ...lines.items, btc: Array(3).fill(lines.items.btc[0]) } }, 2).some(p => p.includes("max 2"))); eq(checkLines(prep, { items: { ...lines.items, btc: Array(8).fill(lines.items.btc[0]) } }, 8), []); });
  t("city price pages are not news (real titles from the 2026-12-13 run); real stories are kept", () => {
    for (const x of ["Silver Rate Today in Delhi (12 Dec 2026)", "Silver Rate Today in Patiala, 12 Dec 2026 - Live Silver Prices Per 10gm & kg", "Gold rate today in Hyderabad, December 12: Check latest 22K, 24K gold and silver prices", "Bengaluru Bullion Rates Dec 12: Gold & Silver Prices", "symbol__ Stock Quote Price and Forecast"]) ok(isNotNews(x), x);
    for (const x of ["Inflation rate today in the US hits a record", "Crude Oil Price Today: Brent Falls to $89", "Gold and silver prices in India, 12 December: Domestic rates fall amid selling pressure", "Crude oil tanks 7% over the week; gold, silver prices tumble; key factors to know"]) ok(!isNotNews(x), x);
  });
}

console.log("\n32. What happened last time: the item's own big days (history only)");
{
  const { dailyMoves, bigCut, lastTime, lastTimeLine, lastTimeDeep, MIN_CASES } = await import("../scripts/last_time.mjs");
  const { computePrice, coinHistoryTicker } = await import("../scripts/prices.mjs");
  const { renderMd } = await import("../scripts/digest.mjs");
  // made-up series: flat 100 with small wiggles; every 60 days a -10% day, then +5% or -5% over the next month
  const s = []; let v = 100;
  for (let k = 0; k < 900; k++) {
    const date = new Date(Date.parse("2023-01-01") + k * 864e5).toISOString().slice(0, 10);
    if (k % 60 === 30) v *= 0.9; else if (k % 60 > 30 && k % 60 <= 45) v *= (Math.floor(k / 60) % 3 === 0 ? 0.99659 : 1.00326); else v *= (k % 2 ? 1.002 : 0.998);
    s.push({ date, value: +v.toFixed(4) });
  }
  const asOf = s.at(-1).date;
  const lt = lastTime(s, -11, asOf);
  t("a big fall finds every past big fall, one per month, each with a real price a month later", () => {
    ok(lt && lt.enough); eq(lt.direction, "down"); eq(lt.cases.length, 14); ok(lt.cases.every(c => c.move <= -9.9));
    eq(lt.higher + lt.lower + lt.same, lt.cases.length);
  });
  t("higher and lower are counted from the real price 30 days later", () => {
    const c = lt.cases[0], i = s.findIndex(p => p.date === c.date), later = s.find(p => p.date >= new Date(Date.parse(c.date) + 30 * 864e5).toISOString().slice(0, 10));
    eq(c.after, +((later.value / s[i].value - 1) * 100).toFixed(1));
  });
  t("a normal day gets nothing; a big rise looks only at big rises", () => { eq(lastTime(s, -0.3, asOf), null); const up = lastTime(s, 12, asOf); eq(up.cases.length, 0); eq(up.enough, false); });
  t("too little history (under ~1.5 years) gets nothing", () => eq(lastTime(s.slice(0, 300), -11, s[299].date), null));
  t("cases inside the last month are left out (no price a month later yet)", () => ok(lt.cases.every(c => Date.parse(c.date) <= Date.parse(asOf) - 30 * 864e5)));
  t("the plain line has counts and no percentages; the deep line adds the range", () => {
    const l = lastTimeLine(lt, "Silver");
    ok(l.startsWith("History: the last 14 times Silver fell this sharply in a day (since 2023), a month later it was higher")); ok(!l.includes("%"));
    ok(lastTimeDeep(lt, "Silver").includes("ranged from"));
  });
  t("under 5 cases: no line at all", () => eq(lastTimeLine({ ...lt, cases: lt.cases.slice(0, MIN_CASES - 1), enough: false }, "Silver"), null));
  t("the 98th percentile cut is the item's own", () => { const m = dailyMoves(s); ok(bigCut(m) > 0.19 && bigCut(m) <= 10.01); });
  t("a coin uses its long Yahoo history (set at setup, or known for the 2 biggest)", () => {
    eq(coinHistoryTicker({ price: { source: "coingecko", id: "bitcoin" } }), "BTC-USD");
    eq(coinHistoryTicker({ price: { source: "coingecko", id: "solana" }, history: { source: "yahoo", id: "SOL-USD" } }), "SOL-USD");
    eq(coinHistoryTicker({ price: { source: "coingecko", id: "tinycoin" } }), null);
  });
  // end to end on a saved Yahoo-shaped download: computePrice adds last_time, and the build check compares it
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lt-"));
  const ts = s.map(p => Date.parse(p.date + "T00:00:00Z") / 1000), closes = s.map(p => p.value);
  closes[closes.length - 1] = +(closes.at(-2) * 0.89).toFixed(4);
  fs.writeFileSync(path.join(dir, "yahoo_XAG.json"), JSON.stringify({ chart: { result: [{ meta: { currency: "USD" }, timestamp: ts, indicators: { quote: [{ close: closes }] } }] } }));
  const p = computePrice({ id: "silver", name: "Silver", price: { source: "yahoo", id: "XAG" } }, dir);
  t("the saved download gives the same answer every time (the build recomputes it)", () => { ok(p.last_time && p.last_time.enough); eq(p.last_time.source, "Yahoo Finance XAG"); eq(JSON.stringify(computePrice({ id: "silver", name: "Silver", price: { source: "yahoo", id: "XAG" } }, dir)), JSON.stringify(p)); });
  const prep = { generated_at: asOf + "T08:00:00Z", hours: 24, items: [{ id: "silver", name: "Silver", stories: [], price: p }] };
  t("a big day is shown even with no news lines, and never folded into Nothing new", () => {
    const m = renderMd(prep, { items: { silver: [] } }); ok(m.includes("**Silver**")); ok(m.includes("_History: the last")); ok(!m.includes("Nothing new"));
  });
  t("a normal day keeps the item folded as before", () => { const q = { ...prep, items: [{ ...prep.items[0], price: { ...p, last_time: null } }] }; ok(renderMd(q, { items: { silver: [] } }).includes("Nothing new worth your time: Silver")); });
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log("\n33. What happened last time: after the US Fed changes rates (history only)");
{
  const { rateChanges, afterRateChange, rateLine, rateDeep } = await import("../scripts/last_time.mjs");
  const { parse } = await import("../scripts/sources.mjs");
  const { renderMd } = await import("../scripts/digest.mjs");
  const dd = k => new Date(Date.parse("2020-01-01") + k * 864e5).toISOString().slice(0, 10);
  // made-up item: 1000 days, slowly rising; made-up rate: up every 90 days, one cut, one quick second hike
  const s = Array.from({ length: 1000 }, (_, k) => ({ date: dd(k), value: +(100 + k * 0.05 + (k % 90 < 30 && k > 100 ? -3 : 0)).toFixed(4) }));
  const rates = []; let rate = 1;
  for (let k = 0; k < 1000; k++) { if (k % 90 === 50) rate += 0.25; if (k === 400) rate -= 0.5; if (k === 595) rate += 0.25; rates.push({ date: dd(k), value: rate }); }
  t("rate changes are found with their direction", () => { const c = rateChanges(rates); eq(c[0], { date: dd(50), from: 1, to: 1.25, dir: "up" }); ok(c.some(x => x.dir === "down")); });
  const asOf = dd(951), rh = afterRateChange(s, rates, asOf);
  t("in the 3 days after a hike: every earlier hike, one per month, from the price just before", () => {
    ok(rh && rh.enough); eq(rh.direction, "up"); eq(rh.date, dd(950)); ok(rh.cases.every(c => c.to > c.from));
    ok(rateChanges(rates).some(c => c.date === dd(595))); ok(!rh.cases.some(c => c.date === dd(595))); // 5 days after the hike on day 590: one per month
    const c = rh.cases[0], bi = s.findLastIndex(p => p.date < c.date), later = s.find(p => p.date >= new Date(Date.parse(c.date) + 30 * 864e5).toISOString().slice(0, 10));
    eq(c.after, +((later.value / s[bi].value - 1) * 100).toFixed(1));
  });
  t("no change in the last 3 days: nothing", () => { eq(afterRateChange(s, rates, dd(955)), null); eq(afterRateChange(s, rates, dd(930)), null); });
  t("a cut looks only at cuts (one here: too few, no line)", () => {
    const r2 = [...rates.slice(0, 990), ...rates.slice(990).map(x => ({ ...x, value: x.value - 0.25 }))], c = afterRateChange(s, r2, dd(991));
    eq(c.direction, "down"); eq(c.cases.length, 1); eq(c.enough, false); eq(rateLine(c, "Gold"), null);
  });
  t("the plain line has counts only; the deep line adds the range", () => {
    ok(rateLine(rh, "Silver").startsWith(`History: the last ${rh.cases.length} times the US Fed raised rates (since 2020), a month later Silver was higher`)); ok(!rateLine(rh, "Silver").includes("%"));
    ok(rateDeep(rh, "Silver").includes("ranged from"));
  });
  t("the New York Fed download is read as the target rate per day, oldest first", () => {
    const j = JSON.stringify({ refRates: [{ effectiveDate: "2026-12-10", targetRateTo: 4.25 }, { effectiveDate: "2026-12-09", targetRateTo: 4 }, { effectiveDate: "2026-12-08" }] });
    eq(parse.nyfed(j), [{ date: "2026-12-09", value: 4 }, { date: "2026-12-10", value: 4.25 }]);
  });
  t("the item is shown with its History line even with no news, and both history lines can appear", () => {
    const price = { source: "Yahoo Finance", value: 50, change_pct: 0.1, basis: "day", as_of: asOf, prev_date: dd(950), currency: "USD", rate_history: rh, last_time: null };
    const m = renderMd({ generated_at: asOf + "T08:00:00Z", hours: 24, items: [{ id: "s", name: "Silver", stories: [], price }] }, { items: { s: [] } });
    ok(m.includes("**Silver**")); ok(m.includes("_History: the last")); ok(!m.includes("Nothing new"));
  });
}

console.log("\n34. What happened last time: other big events, dates proven by headlines");
{
  const { confirmHit, eventOutcomes, eventLine, eventDeep } = await import("../scripts/last_time.mjs");
  const { checkHistoryRequest, confirmedPast, eventHistory, renderMd, renderHtml } = await import("../scripts/digest.mjs");
  const hits = [{ title: "Bybit Hack Drains $1.5 Billion From Cryptocurrency Exchange", outlet: "SecurityWeek", url: "https://x/1" }, { title: "Bybit launches new card", outlet: "Y", url: "https://x/2" }];
  t("a date is confirmed only by a headline naming the event and saying what happened", () => {
    eq(confirmHit(hits, "Bybit", ["hack", "stolen"]).outlet, "SecurityWeek"); eq(confirmHit(hits, "Binance", ["hack"]), null); eq(confirmHit([hits[1]], "Bybit", ["hack"]), null);
    eq(confirmHit([{ title: "DMM Bitcoin: hackers steal $305M", outlet: "T", url: "u" }], "DMM Bitcoin", ["steal"]).outlet, "T");
  });
  const dd = k => new Date(Date.parse("2018-01-01") + k * 864e5).toISOString().slice(0, 10);
  const series = Array.from({ length: 2000 }, (_, k) => ({ date: dd(k), value: 100 + (k % 200 < 100 ? k % 200 : 200 - k % 200) }));
  const past = [100, 300, 500, 700, 900, 1100, 1110].map((k, n) => ({ date: dd(k), name: "Ex" + n, proof: { title: "t", outlet: "o", url: "u" + n } }));
  const ev = eventOutcomes(series, past, dd(1999));
  t("outcomes run from the last price before each event to a month later; two events within a month count once", () => {
    eq(ev.cases.length, 6); ok(!ev.cases.some(c => c.name === "Ex6"));
    const c = ev.cases[0], bi = series.findLastIndex(p => p.date < c.date), later = series.find(p => p.date >= dd(130));
    eq(c.after, +((later.value / series[bi].value - 1) * 100).toFixed(1)); eq(ev.higher + ev.lower + ev.same, 6);
  });
  t("an event too recent for a month-later price is left out", () => eq(eventOutcomes(series, [{ date: dd(1990), name: "Late" }], dd(1999)).cases.length, 0));
  t("the line says \"we could confirm\" and has no percentages; under 5 cases no line", () => {
    const l = eventLine(ev, "big crypto exchange hacks", "Bitcoin"); ok(l.startsWith("History: after the last 6 big crypto exchange hacks we could confirm, a month later Bitcoin was higher")); ok(!l.includes("%"));
    ok(eventDeep(ev, "big crypto exchange hacks", "Bitcoin").includes("ranged from")); eq(eventLine({ ...ev, enough: false }, "x", "Bitcoin"), null);
  });
  const wl = { items: [{ id: "btc", name: "Bitcoin", price: { source: "yahoo", id: "BTCX" } }, { id: "ai", name: "AI" }] };
  const prep = { generated_at: dd(1999) + "T08:00:00Z", hours: 24, items: [{ id: "btc", name: "Bitcoin", stories: [{ id: "btc-1", title: "Big exchange hacked", outlet: "R", url: "https://r/1" }], price: null }, { id: "ai", name: "AI", stories: [], price: null }] };
  const lines = { items: { btc: [{ text: "A big exchange was hacked.", stories: ["btc-1"] }], ai: [] },
    history: { line: { item: "btc", line: 1 }, event: "big crypto exchange hacks", items: ["btc"], words: ["hack", "stolen"], past: past.map(({ date, name }) => ({ date, name })) } };
  t("the request is checked: real line, priced items only, real dates over a month ago, at most 15", () => {
    eq(checkHistoryRequest(prep, lines, wl), []);
    ok(checkHistoryRequest(prep, { ...lines, history: { ...lines.history, items: ["ai"] } }, wl).length);
    ok(checkHistoryRequest(prep, { ...lines, history: { ...lines.history, past: [{ date: dd(1990), name: "Late" }] } }, wl).length);
    ok(checkHistoryRequest(prep, { ...lines, history: { ...lines.history, past: Array(16).fill(lines.history.past[0]) } }, wl).length);
    ok(checkHistoryRequest(prep, { ...lines, history: { ...lines.history, line: { item: "btc", line: 2 } } }, wl).length);
  });
  // saved searches: 6 confirm, one (Ex3) has no matching headline
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ev-")), raw = path.join(dir, "raw"); fs.mkdirSync(raw);
  const rss = items => `<rss><channel>${items.map(t => `<item><title>${t} - Outlet</title><link>https://n/${encodeURIComponent(t)}</link><pubDate>Mon, 01 Jan 2018 00:00:00 GMT</pubDate><source url="https://o">Outlet</source></item>`).join("")}</channel></rss>`;
  t("the build refuses until the dates were checked", () => ok(confirmedPast(lines, raw).problems[0].includes("history <folder>")));
  past.forEach((e, k) => fs.writeFileSync(path.join(raw, `event_${k}.xml`), rss(k === 3 ? ["Ex3 posts results"] : [`Hackers hit ${e.name}: funds stolen`])));
  fs.writeFileSync(path.join(raw, "events.json"), JSON.stringify({ past: lines.history.past, words: lines.history.words }));
  fs.writeFileSync(path.join(raw, "yahoo_BTCX.json"), JSON.stringify({ chart: { result: [{ meta: { currency: "USD" }, timestamp: series.map(p => Date.parse(p.date) / 1000), indicators: { quote: [{ close: series.map(p => p.value) }] } }] } }));
  t("a date no headline confirms is left out; the proof headline is kept", () => { const c = confirmedPast(lines, raw); eq(c.past.length, 6); ok(!c.past.some(e => e.name === "Ex3")); ok(c.past[0].proof.title.includes("Ex0")); });
  t("changing the dates after the check is refused", () => ok(confirmedPast({ ...lines, history: { ...lines.history, past: [{ date: dd(50), name: "New" }, ...lines.history.past] } }, raw).problems[0].includes("again")));
  const evh = eventHistory(prep, lines, wl, raw);
  t("each item's line is recomputed from the saved files", () => { eq(evh.problems, []); eq(evh.events.btc.cases.length, 5); ok(evh.events.btc.enough); });
  t("the news shows the History line under the item; the page shows each case with its proof headline", () => {
    ok(renderMd(prep, lines, { ev: evh }).includes("_History: after the last 5 big crypto exchange hacks we could confirm"));
    const h = renderHtml(prep, lines, { ev: evh }); ok(h.includes("the headline that proves the date")); ok(h.includes("Some real ones may be missing"));
    const p2 = { ...prep, items: prep.items }, l2 = { ...lines, items: { btc: [], ai: [] }, history: { ...lines.history } };
    const h2 = renderHtml(p2, l2, { ev: evh }); ok(h2.includes("Nothing new worth your time: AI.<")); ok(!h2.includes("Nothing new worth your time: Bitcoin"));
  });
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${fail ? "FAILED" : "ALL PASSED"}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
