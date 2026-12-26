# PLAN (approved)

See CLAUDE.md for rules. Status: [ ] todo, [x] done.

- [x] 0. Project files. Done when: CLAUDE.md and PLAN.md exist and owner has read them.
- [x] 1. Test data sources (results below, retrieved 2026-12-09 UTC, raw files in data/raw/): prices (FRED for oil/macro, CoinGecko for crypto, Stooq or similar for stocks) and GDELT for news article counts. Keep only what works with no key.
  Done when: real price for 1 stock, 1 crypto, oil, plus a GDELT news-count series, each with source and retrieval date.
  Also: re-download FRED CUUR0000SEHA and check the old demo's +28.2% (Sep 2021 -> Sep 2026).
- [x] 2. (done: watchlist.json, FORMAT.md, scripts/build_example.mjs, scripts/render.mjs, examples/briefing-example.*) Watchlist (`watchlist.json`) and briefing/alert (`briefing.json`) formats, with a `mode` field. Done when: a hand-made briefing renders as markdown and simple HTML.
- [x] 3. (FACTCHECK.md, approved) Fact-check label rules written as a table. Done when: owner approves it.
- [x] 4. (built: scripts/news_counts.mjs + scripts/spike.mjs; tested on "bitcoin quantum", 60 days: flags Dec 3-4 2026. Rule APPROVED: 28-day median, 3x, min 10, no WATCH level. Oil test: "oil price" hits the 100 cap every day -> all CAN'T TELL; history can't be measured for broad searches. Live "when:1h" search for oil returned 18 items (under cap), so live hourly counts work. Owner chose BOTH fixes (done): (1) `themes[]` in watchlist, narrow searches under the cap per day, history downloaded, live run asks "last 24h" so they work from the first run; tested "OPEC": 53 measurable days, no spike (max 2.95x on Nov 30). (2) scripts/live_count.mjs: broad searches ask "last 1h" each run, articles saved in data/state/, baseline from own full days (90%+ covered), LEARNING until 7 days, NO_DATA if runs missed >10% of last 24h. First real runs 2026-12-09: no 1-hour search hit the cap (max 60, "bitcoin"); OPEC normal (48 vs 20.5); bitcoin quantum CAN'T TELL (spike days in its own baseline hit the cap). Unknown: whether live counts and downloaded-history counts are on the same scale; check after a week of runs. Google News returns 429 after ~9 fast requests: backfill must go slow, ~8s per request.) Spike detector: count articles, build baseline, flag spikes. Threshold proposed by Claude, approved by owner. Done when: tested on real history.
- [x] 5. (done 2026-12-09: .claude/skills/receipts/SKILL.md + scripts collect, lookup, apply_checks, render, history, sources. First full run data/runs/20261209T2152Z: 12 headlines checked: 3 PARTLY VERIFIED, 6 UNVERIFIED, 3 OPINION. Render refuses unchecked news; apply_checks refuses bad labels/advice/missing sources. Known: briefing.md is ~1,100 words, too long for a phone push; needs a short version in step 6. Many checks end UNVERIFIED because paywalls/403s block reading.) SKILL.md: watchlist -> data + news -> fact-check -> spikes -> history block -> briefing/alert. Done when: one manual run gives a full briefing.
- [ ] 6. (mostly built 2026-12-11: owner chose Claude app push + 30-min check + 2 briefings/day. Scheduled tasks "receipts-spike-check" (7,37 * * * *) and "receipts-briefing" (3 8,18 * * *, local time), Auto mode. scripts/watch.mjs (code-only check, alerts a search at most once per 24h), scripts/push_text.mjs (push.txt max 200 chars + short.md ~270 words), collect --items. NOT DONE: phone push needs Remote Control; owner's "Connect new sessions to Remote Control" is off and owner will decide later. Until then pushes only show on the computer. Test run 2026-12-11 18:13 UTC (run 20261211T1813Z) succeeded in ~3.5 min: 12 headlines (1 VERIFIED, 4 PARTLY, 5 UNVERIFIED, 2 OPINION); quoted numbers match saved data; real source links incl. SEC Form 4. Found + fixed: stale FRED oil price (Dec 8) looked like today's while news said oil fell Dec 11 -> phone texts now show "(as of <date>)". For step 7: a check can cite the article itself as its source; consider refusing that. Scheduled runs only run while the app is open and the computer awake.) Schedule and phone push. Done when: a scheduled run reaches the phone.
- [x] 7. (done 2026-12-11: scripts/verify.mjs recomputes prices, moves, 24h change, news levels and spike history from each run's raw downloads + news snapshot; checks numbers in fact-check "why" and in briefing.md/short.md/push.txt; blocks checks that cite only the article's own outlet. render/push_text refuse on failure. tests/run.mjs: 32 tests, ALL PASSED, incl. 10 deliberate corruptions that must fail and a REAL bad run (double-counted articles from outlet names with "|", found by verify and fixed). Known limit: a number in "why" is accepted if it equals any of the last ~400 values of a run series, or if the check cites an outside source; numbers from outside sources are not re-checked.) Tests that recompute every number and fail on mismatch. Done when: pass on good, fail on corrupted.

## Step 1 results: data sources (tested 2026-12-09 UTC)
| Need | Source | Works? | Notes |
|---|---|---|---|
| Oil | FRED DCOILWTICO, DCOILBRENTEU | Yes, no key | Daily, since 1986/1987. ~1 day lag. |
| Macro (rent etc.) | FRED CSV `fredgraph.csv?id=...` | Yes, no key | |
| Crypto now | CoinGecko `simple/price` | Yes, no key | Live price + 24h change. |
| Crypto history | CoinGecko `market_chart` | Only 365 days | Longer history needs a paid plan. |
| Crypto long history | FRED CBBTCUSD (Coinbase BTC) | Yes, no key | Daily since Dec 2014. Use for "what happened last time". |
| Stocks | Stooq | NO | Behind a browser bot-check. Not usable (we don't bypass bot checks). |
| Stocks | Yahoo Finance chart endpoint | Yes, no key | Unofficial and undocumented: could break or be blocked any time. Latest point is live price while market is open, not a close. |
| News counts | GDELT DOC API | NO (from here) | HTTP 429 on every try, even 20s apart. Unknown if it's our IP or a wider block. |
| News headlines | Google News RSS search | Yes, no key | Max 100 items per query, so it is a sample, not a true volume count. Has dates + outlet names. |

Rent check: fresh FRED data matches all 93 months in the old demo exactly. Sep 2021 -> Sep 2026 = +28.23% (demo said +28.2%: correct). Oct 2025 is still blank in FRED. FRED now has Oct 2026 (451.486); latest 5-year change Oct 2021 -> Oct 2026 = +27.94%.

## Step 8 (proposed 2026-12-11): three real Receipts claim cards
- [x] 8a. Owner approved RECEIPTS_RULES.md and the 3 claims (2026-12-12): BTC quantum crash, Iran war doubled oil (swap if no real source found), treasury companies dumping BTC (CAN'T TELL).
- [x] 8b. (done 2026-12-12: scripts/make_card.mjs (spec -> card.json, numbers only via {fact.field} placeholders, digits in sentences refused), scripts/render_card.mjs (16:9, cqw-scaled), cards/specs/btc-quantum.json -> cards/btc-quantum/. Chart starts 2023 (owner to confirm vs full 2014 history). Footer text too small to read in-feed at phone width; readable when tapped.) Card format (mode "receipts" JSON) + single-file 16:9 HTML card, data-driven. Done when: one JSON renders one card.
- [x] 8c. (done 2026-12-12: verifyCard recomputes every fact from raw, re-fills sentence/notes from the spec, checks chart highlight/marks, and requires card.html to equal a fresh render. make_card refuses to output a card that fails. tests: 45 ALL PASSED incl. 9 card corruptions.) verify.mjs + tests cover cards. Done when: corrupted card fails.
- [x] 8d. (done 2026-12-12: cards/btc-quantum (MISLEADING), cards/oil-doubled (MOSTLY FALSE; source found: Discovery Alert, May 4 2026, "approximately doubled"; Brent spot +65.8% by then, peak +93.8% on Apr 7), cards/treasury-selling (CAN'T TELL; claim changed to the Bloomberg News headline "Crypto-hoarding firms pose fresh threat to market after rout", because no source found saying selling CAUSED the crash; owner to confirm). No-chart cards allowed only for CAN'T TELL and must say what data was looked for.) 8d. Three cards. Done when: three cards, all verified, owner reviewed.

## Open questions
- Check interval: owner said "30 minutes" (unconfirmed whether this means polling every 30 min). Scheduled runs likely need the computer on. Test in step 6.
- Owner's example "Bitcoin around 30" (likely $30,000?) not confirmed. Could be a real test case in step 4; verify against data, not memory.
- Stocks/crypto: daily close assumed unless owner wants intraday.
- Phone channel: Claude mobile app assumed.
- Owner's own watchlist: not given yet.

## Known weaknesses of the old demo (index.html, from Downloads)
Hard-coded data and date, interpolated Oct 2025 gap, simple two-number verdict rule, no MISLEADING/CAN'T TELL, not 16:9.

## Priority change (owner, 2026-12-12)
News tracker first. Fact-checking stays as it is (it still runs) but no improvements until later. Step 8 (claim cards) is done and parked.
Proposed next (waiting for owner's pick): 9 phone alerts that actually arrive, 10 auto-discover new themes inside broad news, 11 real watchlist, 12 one-page dashboard.

## Step 10: auto-discover new topics (PARKED 2026-12-12 by owner: not now)
Context: Receipts is open source. Anyone installs it from GitHub (or as a skill/plugin) and runs it on their own Claude
with their own watchlist. So discovery must work for ANY search, not just bitcoin, and needs no server.
Today: a topic is watched only if the user typed it in by hand ("bitcoin quantum"). Goal: find it without being told.
- 10a. PROOF FIRST, build nothing yet. Download real past headlines (up to 100 a day) for "bitcoin" and "oil price",
  Nov 1 - Dec 11. Count which words suddenly appear far more than usual, day by day. Pass = "quantum" stands out
  for bitcoin around Dec 3. Show the owner every word it would have flagged, true and false. If it fails, say so and stop.
- 10b. Only if 10a passes: build it in (save headlines in each check, the rule as code, tests, verify).
- 10c. Alerts: "New topic in bitcoin news: quantum", with example headlines and links. Auto-watch it after.

## Step 11: consequences of the news on watchlist items (PROPOSED 2026-12-12, waiting for approval)
Owner: the product is "news tracker + consequence of that news on things I follow". Consequence = what happened to each
watchlist item after similar news in the past. History only, never a forecast; always the range and the exceptions.
Checked 2026-12-12: Google News date search works back to at least 2010 (real dated articles). Big event days hit the
100-item cap (Iran: Jul 14 2015, Jan 3 2020, Apr 13 2024) vs 25-50 on quiet days. Scanning every day of 10 years is too slow
(about 50 min per year per topic at a safe pace), so past events are suggested, then confirmed:
- 11a. For a big story, Claude suggests past similar events with dates. Code confirms each one in Google News for that day
  (must find headlines on that topic; one headline + link shown as proof). Unconfirmed dates are dropped, never shown.
- 11b. Code computes each watchlist item's move 1 day, 1 week, 1 month after each confirmed event (FRED / Yahoo).
  Shows every case, the range, the middle value, and how many went the other way. Too few cases -> says so.
- 11c. Put it in the briefing and phone text; verify.mjs recomputes every number; tests.

## Scope now (owner, 2026-12-12): news tracker only. Consequences (step 11) later. Tweets needed, free.
Tweets, tested 2026-12-12:
- WORKS, free, official: tweets embedded in news articles (cointelegraph, decrypt, theblock: 12 of 24 recent articles had
  embedded tweets, 28 tweets; oilprice: 0 of 8). Read each via X's official embed service publish.x.com/oembed (no key):
  author, date, exact text, link. Limit: only tweets the news picked up, a few hours late; weak for non-crypto items.
- BLOCKED / not free: X API (paid per read), X timelines (syndication 429, fxtwitter feed 500), Bluesky search (403),
  Reddit RSS (429/404). Nitter clones: legal takedowns + against X rules, not used. Logged-in X scraping: ban risk, not used.
- Free but not X: Bluesky profile RSS and Mastodon hashtag RSS work.
Proposed step 12 (waiting for approval): "Posts on X in the news" section per item, from embedded tweets + official embed.

## Owner, 2026-12-12: slow. Tracker first, one thing at a time. Tweets (step 12) and everything else wait.
Looked at Uxento Vision (crypto/memecoin "alpha hub"): mainly a feed of 1000+ X accounts incl. a "News" category of
"certified news outlets", with include/exclude source filters, keyword + $TICKER alerts with sounds, pinning, translation.
Needs an account; runs on their servers; no fact-checking described. Ideas we can copy within our rules (free, no server):
a live feed page, keyword alerts, source include/exclude. Not copyable: real-time X scraping, sounds, their speed.
- [x] T1 news feed page (done 2026-12-12): scripts/feed.mjs -> data/feed.html. Each 30-min check now saves readable stories
  (data/state/feed.json, 7 days); feed rebuilt by watch.mjs and apply_checks.mjs. Filters: item, label, text search.
  First build: 248 stories. Tests 55 ALL PASSED. Known problem: loose Google search puts unrelated stories under items
  (e.g. ESPN/Goldman under "Apple stock"). Candidate next step T2: relevance filter.

## 2026-12-12: both scheduled tasks DELETED by owner (receipts-spike-check, receipts-briefing).
Nothing runs automatically now. Their prompts are still in ~/.claude/scheduled-tasks/<id>/SKILL.md if needed again.

## Audience + priority (owner, 2026-12-12)
Not for traders. For people who wake up and, instead of many news apps, open Claude Code / Codex and see only what they follow.
Most important now: news that is dead easy to understand. Later, slowly: consequences, sentiment. Fact-checking not a priority.
- [x] S1 plain-English morning briefing (done 2026-12-12): scripts/digest.mjs prep -> Claude writes lines.json -> build
  (checks: real story ids of the same item, <=5 lines, <=16 words, every number in its headlines within 2%, dates only as dates,
  no advice) -> digest.md (chat) + digest.html (page, sources behind "N sources"). Skill: "Morning news" is now the default.
  First real one: data/digest/2026-12-12 (17 lines from 267 stories). Tests 68 ALL PASSED.
- Per item: at most 5 one-line stories in simple English (about 12 words), written by the user's own Claude.
- Same story from many sites = one line. Stories not about the item are dropped.
- Source and original headline only behind a link. Guard in code: no number that isn't in the original headlines.
- [x] S2 wake-up delivery (built 2026-12-12): each person chooses where (computer / phone-ntfy / phone-claude / none) and when.
  scripts/setup_delivery.mjs saves delivery.json (gitignored; holds private ntfy channel). scripts/notify.mjs sends only lines
  the digest already checked. Skill "Every morning" section: ask, save, test, create scheduled task receipts-morning.
  Tested: Mac pop-up command ran OK (owner to confirm it showed). ntfy not sent live yet. Owner's own schedule not created yet.

## 2026-12-12: GitHub repo created (PRIVATE): https://github.com/Alvvays7/receipts, MIT license, branch main.
Not in the repo (.gitignore): data/raw, data/runs, data/state, data/digest, data/feed.html (each user's own run data).

## v1 "the whole tracker" (proposed 2026-12-12, waiting for approval). Build all, then try it end to end.
- [x] V1 easy setup (done 2026-12-12): scripts/setup_watchlist.mjs find / news / save (tests every price source live,
  refuses bad plans). watchlist.json is now personal (gitignored); watchlist.example.json is in git; scripts load it via
  scripts/watchlist.mjs. Found + fixed: morning run only had 1 hour of news; "digest.mjs prep --fetch" now gets 24h.
  Tried as a new user (Bitcoin, Nvidia, oil, AI chips): 110-145 stories per item.
- [x] V2 prices (done 2026-12-12): scripts/prices.mjs. One dated line per item under its name ("$46,497 · down 1.9% in 24h ·
  CoinGecko, as of Dec 12"). Downloads saved in <digest>/raw; build recomputes and refuses on mismatch (tested by tampering).
  Known: FRED oil lags days (showed Dec 8 on Dec 12); the date makes that visible. Option later: Yahoo futures for fresher oil.
- V3. News spike flag (BLOCKED on a data problem, 2026-12-12, waiting for owner's pick). Tested:
  GDELT daily counts: HTTP 429 every time (even 60s apart), not usable from here. Google News gives max 100 stories per
  search per day, and they are a SAMPLE across the day (Dec 3 and Nov 20: 100 stories spread over 24h), not the newest,
  so busy searches (bitcoin, Nvidia, oil price, AI chips: all at 100/day) can't show "more news than normal" from a
  once-a-day run. Narrow topics (under 100/day, e.g. "bitcoin quantum") work: real Dec 3-4 spike caught.
  Options: (a) flag narrow topics only; (b) flag "a word suddenly fills this item's headlines" (share of the day's
  sample, = parked step 10, works for busy items); (c) hourly checks all day (needs computer awake 24/7).
  Owner picked (b). Proof test 2026-12-12 (real Google News daily samples, Oct 15-Dec 11, replayed Nov 12-Dec 11, scripts/topics.mjs):
  PASS: "quantum" flagged for bitcoin from Dec 2 (17% of headlines vs 1.1% normal), a day before the count method.
  After ignoring filler words + needing 5 outlets: bitcoin flags = nvidia (Nov 22-23), trump, quantum, fed;
  oil price = surplus, supply, hormuz, gasoline, opec, eia, wti. Caveat: filler list tuned on this same data;
  check on other items (stocks, topics) once live.
  BUILT 2026-12-12: scripts/headlines.mjs (28 days of daily samples per item's main search, data/state, filled once
  ~4 min/item then 1 day per morning; baseline stops 2 days back), topics in digest prep (max 2 per item),
  "⚡ New today" first time, "Still big" while it stays (new again after 7 quiet days), shown in chat, page and
  notification; build recomputes from saved downloads and refuses on mismatch. 12 tests.
- [x] V4 simpler skill (done 2026-12-12): SKILL.md 160 -> 75 lines, 3 parts only: 1 Setup, 2 Morning news, 3 Every
  morning. Fact-checked briefing, 30-min spike watch, feed page, themes moved to EXTRAS.md (read only when asked).
  Every command in it run once. Gold has no FRED series: setup now uses Yahoo futures (GC=F) and says so.
- [x] V5 one-step install (built 2026-12-12, NOT pushed yet): Claude Code plugin (.claude-plugin/plugin.json +
  marketplace.json, skill moved to skills/receipts/, symlink kept at .claude/skills/receipts for this folder) and
  AGENTS.md for Codex. Personal files moved to ~/.receipts ($RECEIPTS_HOME): plugin updates install to a new folder,
  so data next to the code would be lost. Tested in a separate Claude config: install, 2 updates (data kept), setup,
  prices, morning news, build check, delivery dry-run, all from the installed copy. Found + fixed: first run on a new
  computer failed (state folder missing); morning run waited ~4 min/item for past headlines (now "learning" instead).
  NOT tested: install from GitHub (needs push; private repo needs the user's git login), and a real Claude session
  reading the plugin skill (shell `claude` is not signed in). Note: an unrelated public plugin is also named "receipts".
Then: one full real test (scheduled run -> notification). Later: consequences, sentiment, tweets.

## Walkthrough + 2 fixes (2026-12-12)
- data/preview/new-user.html (not in git): the 5 screens a new user sees, built from real test-run output.
- Fixed: oil now uses same-day Yahoo futures (CL=F: $77.20, -5.8% on Dec 11, matches news) instead of FRED (Dec 8,
  +0.8%). Setup offers futures first for oil/gold/silver/gas/copper; FRED only on request. Any daily price over 3 days
  old says "(N days old)".
- Fixed: notification is plain story lines; flagged items first, marked ⚡ (no percentages).
- Any market (2026-12-12): tested real Reliance (RELIANCE.NS, INR), Nifty 50 (^NSEI), Alibaba HK (9988.HK, HKD),
  Shanghai Composite (000001.SS, CNY), topics "Ukraine war", "Iran war". Fixed: indexes show "points", not money.
  Added news country (watchlist news_country, setup --country IN; default US); India edition shows more Indian outlets.

## User run-through, non-finance topics (2026-12-12)
Tested as a new user: Supreme Court, EU AI Act, Premier League, bird flu, James Webb telescope, Taylor Swift,
shipping industry, café culture. Morning run for 8 topics: 65 s. Lines passed the checker (dates, 3,000, 10-20%).
Fixed now: non-English names had empty file names (all shared one history file); ids dropped accents/other scripts;
Hindi words broken in the topic flag; Windows offered computer pop-ups that can't work. 4 new tests (113).
Open (waiting for owner): news language choice (Hindi 1 story, Chinese 0; Chinese edition code unverified);
topic flag noisy on broad topics (Supreme Court 17/21 days, filler words like "against", "whether");
checker only checks numbers (a name not in the headline slipped in); loose searches pull off-topic stories;
flags never appear if the first headline download never runs (no slow catch-up); first download ~4 min/item
(15 items ~1 hour); Windows has no computer pop-up.
- Quieter flag (2026-12-12): a flag must also beat 80% of the item's own past days (each judged the same way), plus
  more filler words ignored. Replay on real history: Supreme Court 13 -> 5 of 14 days, Premier League 8 -> 2,
  oil 14 -> 8 of 44, bitcoin 16 -> 12 (quantum still flagged Dec 2). Under 7 judged past days: plain rule.
- News language (2026-12-12): setup --language (en default; kept on change). Tested live: hi, zh (CN, TW), ja, ar, es,
  fr, de, pt all return local news with our format. Full Hindi run: setup, prep, Hindi lines, a wrong number refused.
  Topic flag: Chinese/Japanese split into 2-letter words. Still English: page labels ("Your news", "read", ...),
  the advice check, and word counting for languages without spaces.
- Name check (2026-12-12): names in a line (capitalized words, acronyms; not the first word, months, CEO) must be in
  its headlines, allowing Japan/Japanese, Europe/European, Man/Manchester. Measured on all ~25 real lines written
  today (4 users, English + Hindi): only the real slip ("Real Madrid") is refused.
- Flag catch-up (2026-12-12): the morning run downloads the 3 newest missing past days per item (~18 s per item),
  saving without losing days a background download wrote. Real run, fresh home, "bitcoin": 3, 6, 9 days after 3
  mornings; flag on (OK) after morning 3. Until 14 days it uses the plain rule (no per-item bar), so a bit louder.
- Loose searches (2026-12-12): a code word filter would cut good stories (Premier League: 37% of on-topic headlines
  lack the words) and quotes cut volume, not noise ("EU AI Act" 55 -> 6, still off-topic). Google ranks best first,
  the off-topic part is the tail. Fix: the setup check shows 20 headlines spread over the whole list; Claude scores
  them and, under 15/20, tries specific words joined with OR and keeps the better one. Real: café culture 6/20 ->
  20/20 ("coffee shop OR specialty coffee OR cafe opening", 50 stories); shipping industry 18/20 kept as is.
  Not fixed: Hindi OR searches got worse in one test; searches already saved are not rechecked.
- Windows (2026-12-12): (1) every script found its folder with URL.pathname, which breaks on Windows ("/C:/...")
  and on any folder with a space ("My%20Folder", proven); now fileURLToPath, all tests pass from "My Folder".
  (2) computer pop-up on Windows: a toast via built-in Windows PowerShell 5.1, text passed by environment variables
  as XML text nodes (a headline can't run as code). NOT TESTED ON WINDOWS (no Windows machine here): needs one real
  run before calling it done. Mac pop-up re-checked through the new code.
- Notifications PARKED (2026-12-12, owner): first demo = ask in chat. Skill part moved to skills/receipts/LATER.md;
  notify/delivery code and tests kept.
- User run-through 3 (2026-12-12, fresh clone from GitHub; F1, Tesla, Ethereum, climate lawsuits, K-pop). Found
  and fixed: (1) small topics never reach 15/20 -> max 3 tries, tell the user; (2) first asks take ~2.5 min while
  the flag catches up, skill said 10 s -> honest timing, and the morning run skips a search the setup download is
  still writing; (3) 48/100 Ethereum stories were price widgets/converters/betting pages -> excluded in the search
  (99/100 real after) and filtered in code; (4) a title with line breaks broke stories.txt -> one line;
  (5) "the WSJ reports" refused -> outlet names allowed; (6) changing the list now starts from the saved one.
- Likes and dislikes (2026-12-12): scripts/likes.mjs saves the user's notes (item or all, like/dislike, their
  words) in ~/.receipts/likes.json; printed at the top of stories.txt. Setup accepts "what I'm into" and suggests
  items. Notes steer choice and order only; checks unchanged. Not yet measured: how well Claude follows them.
- Likes test (2026-12-12): same day's stories, 3 fresh Claude agents, only the notes differ. No notes (A): F1 led
  with the Norris penalty ruling, Tesla had the crash lawsuit, Cybercab was Tesla line 2. Like "robotaxi and Cybercab"
  (B): Cybercab moved to line 1, a 2nd robotaxi line added. Dislike "stewards, penalties and appeals" + "lawsuits and
  crash news" (C): 0 such lines (A had 2); like "chart and sales records": K-pop lines 1-4 all records. Dislikes of
  things the skill already skips (price predictions, airport photos) changed nothing (already gone). The name check
  caught "Kuala Lumpur" (headlines say KL / Malaysia) in 2 of 3 runs. 1 run per version: run-to-run variation not measured.
- New since last ask (2026-12-12, missing #1): each build remembers every story it showed (data/state/shown.json,
  7 days); the next prep leaves them out and gives Claude last time's lines. Real run: second ask had F1 110 -> 30,
  K-pop 104 -> 2 stories; "Musk calls merger rumors fake news" came through as a follow-up to "talks called off".
  prep --again redoes the latest news (after a like). A second ask the same day gets its own folder (<date>_HHMM).
- What did I miss (2026-12-12, missing #2): away over a day, prep catches up since the last ask (max 7 days), or the
  user asks for hours (prep 72). A week-long Google search is lopsided (Tesla when:7d: 43 stories Dec 7, 2 Dec 12),
  so it searches one day at a time. Real 3-day run: 150 stories per item spread over 4 days (Tesla 23/43/51/33),
  3 min for 5 items (flag catch-up skipped on long runs). Still: the price line shows only the last day's move.
- Shorter news (2026-12-12, missing #3): "Top today" = up to 3 pointers to checked lines, shown first (no new text);
  "keep it short" -> likes.mjs length 1-5, enforced by the build; items with nothing new folded into one line.
  Real day (5 items): 23 story lines / 37 on screen -> length 2: 11 lines incl. top 3 / 27 on screen.
- Tell me more (2026-12-12, missing #4): scripts/more.mjs show/check. Stories = the line's own + related ones that
  day + a fresh 3-day search; the answer is checked with the line rules. Real (Cybercab Miami): 46 stories; a made-up
  500 (headline: 300) and "Waymo" were refused. Not checkable by code: causes written only in words (skill rule).  Name check now also checks a first word that starts a two-word name ("Real Madrid", "Max Verstappen"): on ~100 real
  lines, 2 real slips caught, 0 false refusals. A one-word name as the very first word is still not checked.
- Price context (2026-12-12, missing #5): price line adds 1 week / 1 month / 1 year change, from the same saved
  download (Yahoo 10y, FRED full, CoinGecko 365-day history: 1 extra request per coin), recomputed at build. Last
  real price on or before each date; none within 7 days = "no data". CoinGecko's free history starts a day short of
  a year: shown as "since Dec 13, 2025". Real: Tesla down 15.0% 1 week / 21.9% 1 year; Shiba Inu tiny prices OK.
- Renamed (2026-12-12, owner's pick): the news tracker is now "my-personal-newslist" (repo, plugin, marketplace,
  skill, README, page titles). Personal folder ~/.my-personal-newslist, env NEWSLIST_HOME / NEWSLIST_NEWS_COUNTRY /
  NEWSLIST_NEWS_LANGUAGE. "Receipts" stays the name of the claim-check mode (cards, RECEIPTS_RULES.md).
- Simple news by default (2026-12-13, owner's notes on the real Dec 13 run): at most 3 plain lines per item, no figures
  except the price, no restated events/background/ceremony, no market plumbing, no "X says" for a company's own product,
  price alone beside the name (sources and dates once at the end), nothing technical after the news. Detailed mode
  (likes.mjs detail detailed): up to 5 lines, figures, full price line; asked at setup. City price pages filtered
  (61/98 silver stories). Fresh-agent rerun of Dec 13 passed the build first time with 11 lines.
- Even plainer (2026-12-13, owner's notes on the 01:19 run): the chat has no sources, dates, times or links (page and
  "send me the links" via digest.mjs links); topic flag is one plain line, no percentages, only with lines; quiet
  items folded with their price; "casual reader tomorrow" test drops side moves (fund dropped, coins moved). Claude
  must paste digest.md as written. CLAUDE.md source rule notes the page/on-request exception.
- Start fresh (2026-12-13): `prep --fetch --fresh` ignores what was shown (full last 24 hours, a first-day view).
  Bank/analyst forecasts and price targets named as price predictions to skip.
- 4 news levels (2026-12-13, owner chose Normal as default): 1 Quick (1 line), 2 Normal (2), 3 Newspaper (3), 4 Deep (8,
  figures, links, full price line). likes.mjs level <1-4>; asked at setup. Priced items (levels 1-3): only news that moves
  or could move the price (no famous-person views, little-known firms, coin moves, fund filings, forecasts). Fresh runs at
  level 2 and 4 passed the build first time.
- Last time, step 1 (2026-12-21): on an item's own big days (98th percentile daily move, ~5-7 a year) a History line:
  what it did 30 days after every past move like it (one per month, real prices only, under 5 cases = no line).
  Counts only at levels 1-3; range and middle at level 4; every case on the page. Recomputed at build (in the price).
  Coins: long Yahoo SYM-USD history (FRED CBBTCUSD now blocked), used only within 10% of CoinGecko. Next: step 2
  (rate decisions), step 3 (other events, confirmed in Google News).
- Last time, step 2 (2026-12-21): for 3 days after the US Fed changes its rate (New York Fed data service, official,
  no key; FRED was blocking), each priced item gets a History line: what it did 30 days after every earlier change the
  same way. Real replay of the Dec 10 hike: Silver 8 up / 9 down / 2 flat, Bitcoin 4/15, Oil 15/4. ECB not reachable
  from here (data-api.ecb.europa.eu timed out): later.
- Last time, step 3 (2026-12-21): on a big event (war, hack, ban, collapse...) Claude adds "history" to lines.json with
  EVERY similar past event it knows (10 years, max 15); `digest.mjs history` checks each date in Google News (a day
  either side; a headline must name it and say what happened); unconfirmed dates are dropped; build recomputes from the
  saved searches and refuses if dates changed. Real run: 6 hacks confirmed, Upbit 2019 + 2 planted wrong dates dropped;
  Bitcoin a month later higher 2, lower 4. Not yet seen: a fresh Claude choosing a big event on its own.
- Full product check (2026-12-21): fresh GitHub install + fresh-agent new user through every feature. Fixed: false
  "downloading" message (now a live marker from the real download, not file age), old re-dated articles (skill rule),
  links with no lines, likes list shows level and names, README/plugin description, rounding, UTC label, page quiet
  list. Open: "F1" short name refused, slow first run, long level-4 links in chat.
- GitHub cleanup (2026-12-26): README opens with a real news run and a quick start; notes and the old claim-card
  demos moved into docs/ (cards still tested there); example watchlist uses Yahoo for Bitcoin history.
- Tests on GitHub (2026-12-26): runs on every push, Node 20/22/24, no internet; README badge. One test fixed that
  failed in American time zones (the test time, not the product).
- Faster first run (2026-12-26): 2 s between searches instead of 8 (proved: 41 real searches, none refused); the
  morning run fetches past days only when that makes the topic flag work today, else the news starts the full
  download in the background. Real first run, 4 items: 1:53 -> 15 s.
