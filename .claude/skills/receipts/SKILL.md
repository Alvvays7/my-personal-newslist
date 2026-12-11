---
name: receipts
description: Plain-English morning news for the user's watchlist ("what's my news?", "morning briefing", "what happened with my stuff"), plus fact-checked briefings and news-spike alerts for the user's watchlist (stocks, crypto, oil, topics). Use when the user asks for their briefing, asks "what's happening with my watchlist", or when a scheduled run starts. Collects real prices and news with scripts, fact-checks every headline, flags news spikes with what happened after earlier spikes (history only), and renders a short briefing.
---

# Receipts: news briefing

Rules: read CLAUDE.md and FACTCHECK.md in the project root. The short version:
- **Every number comes from a script or a primary source.** Never type a number from memory.
- **Every headline gets a fact-check label before anything goes out.**
- **No advice.** Never say buy, sell, or what the user "should" do. Facts and history only.
- If something failed or can't be checked, say so. Never fill a gap.

## First-time setup (no watchlist.json yet, or the user wants to change what they follow)
1. Ask in plain words: "What do you want to follow? Coins, stocks, oil or gold, or topics like 'AI chips'." Up to 15 things.
2. For each thing with a price: `node scripts/setup_watchlist.mjs find "<name>"`. Pick what the user means (a company's
   main stock, e.g. NVDA, not futures or tokens; for oil the FRED series). If two different things fit, ask them.
   Topics ("AI chips", "interest rates") have no price: kind "topic".
3. Pick a news search per item (usually just the name). Check it: `node scripts/setup_watchlist.mjs news "<search>"`.
   If the examples are mostly off-topic, make it more specific and check again.
4. Write the plan to `data/setup_plan.json` (format at the top of scripts/setup_watchlist.mjs), then
   `node scripts/setup_watchlist.mjs save data/setup_plan.json`. It tests every price source live and refuses if any fails.
5. Run `node scripts/headlines.mjs` (in the background if you can): it downloads 28 days of past headlines per item
   for the "new topic" flag, about 4 minutes per item, first time only. Say so; the morning news works meanwhile.
6. Show the user the saved list in one short line per item. Then run "Morning news" once so they see it working,
   and offer "Every morning, automatically".

## Morning news (the default: use this when the user asks for their news / briefing)
Short, plain-English lines about what the user follows. Code gathers stories and checks your lines; you only write the lines.
1. `node scripts/digest.mjs prep --fetch` (downloads the last 24 hours of news, about 10 seconds per search).
   If it says there is no watchlist yet, do "First-time setup" below first.
   It prints a folder like `data/digest/2026-12-12`, plus each item's price line (fetched and saved by code; never write
   prices yourself, the page shows them), and any topic flag ("⚡ New today: "quantum" is in 24% of Bitcoin headlines",
   counted by code, also shown by the page; use it to pick which story leads). Read `stories.txt` there: every story of
   the last 24 hours, per item, with ids.
2. Write `<folder>/lines.json`:
```json
{ "items": { "btc": [ { "text": "Bitcoin slid under $46K after briefly topping $50K.", "stories": ["btc-2", "btc-1"] } ], "wti": [] } }
```
   Writing rules:
   - At most 5 lines per item, the most important first. About 12 words, never more than 16. Simple words a 12-year-old gets.
   - One line per event: list every story id that reports it (repeats from many sites = one line).
   - Skip stories that are not really about the item (the search is loose), price predictions, and "should you buy" pieces.
   - Only numbers that are in that line's headlines (rounding like $50,000 -> $50K is fine). Dates as "Dec 11".
   - Don't state a cause as fact: "amid quantum fears", not "because of quantum".
   - No advice. Every item in stories.txt must appear (use `[]` if nothing is worth a line).
3. `node scripts/digest.mjs build <folder>`. If it says REFUSED, fix the lines it names (never change a story) and build again.
4. Reply with `<folder>/digest.md` exactly as written. Mention the page `<folder>/digest.html` for the sources.

## Every morning, automatically (setup, once per person)
Use when the user asks to get their news every morning / at a time / on their phone, or after their first "what's my news?"
offer it once. The person decides everything; never pick for them.
1. Ask two questions (AskUserQuestion if available):
   - **Where:** `computer` (pop-up on this computer, nothing leaves it), `phone-ntfy` (free "ntfy" phone app, no account;
     the short text passes through ntfy's public server), `phone-claude` (Claude phone app; needs Remote Control on in the
     Claude desktop app), or `none` (just have it ready in Claude Code).
   - **When:** a time like 07:00, in their local time.
2. `node scripts/setup_delivery.mjs <where> <HH:MM>`. It saves `delivery.json` (private, not in git) and, for ntfy,
   prints the channel name to subscribe to in the phone app. Pass those steps on word for word.
3. Test it now on today's digest folder (if there is none, run "Morning news" first): `node scripts/notify.mjs <folder>`.
   Ask the user if it arrived. If not, help fix it before scheduling (macOS may need notifications allowed for "Script Editor").
4. Schedule it. In the Claude desktop app, create a scheduled task (tool `create_scheduled_task`) named `receipts-morning`,
   cron `<MM> <HH> * * *` from their time, in this project folder, with this prompt:
```
Use the receipts skill. Run its "Morning news" steps 1-3 (fetch, prep, write lines.json, build).
Then run: node scripts/notify.mjs <folder>
If it prints "USE_PUSH_TOOL <file>", send that file's text with the PushNotification tool.
Finish by replying with <folder>/digest.md word for word.
If any step fails, say plainly what failed; never invent lines.
```
   Tell the user: it runs only while the Claude desktop app is open and the computer is awake; a missed time is skipped.
   Without the desktop app (Claude Code in a terminal, Codex): no scheduler is set up yet; they can ask for their news by hand.
5. To change it later: rerun step 2 (and update the task's time). To stop: delete the `receipts-morning` task.

## Full fact-checked briefing (only when asked)
## Steps (run from the project root)

### 1. Collect (code does all the numbers)
```
node scripts/collect.mjs
```
Takes about 2 minutes (Google News needs a slow pace). It prints the run folder, e.g. `data/runs/20261210T0930Z`.
It writes `briefing.json` there with prices, moves, news levels, spike + history, and headlines marked `NOT CHECKED`.
If it reports errors, keep going; they will be shown in the briefing.

### 2. Fact-check every headline
Open `<run>/briefing.json`. For each item, each entry in `news[]` (index 0, 1, 2...):
1. Find the article. The `url` is a Google News redirect. If it won't open, search the exact headline + outlet.
   If you can't read it (paywall, blocked), say so: the label is then at best UNVERIFIED.
2. Split it into claims: number, event, cause, opinion (FACTCHECK.md section 1).
3. Check:
   - **Numbers about a watched item:** use the run's own data, never memory:
     `node scripts/lookup.mjs <run> list` then `node scripts/lookup.mjs <run> <series-key> <date> [<date2>]`
     Tolerances are in FACTCHECK.md section 3. Daily data can't check intraday claims: say so.
   - **Events:** find the primary source (company, regulator, central bank, paper, official statement),
     or 2+ outlets that did their own reporting. Copies of one wire story count as ONE source.
   - **Cause claims** ("X fell because of Y"): at best PARTLY VERIFIED: "timing matches, cause not proven".
   - **Predictions, price targets, "could", "might":** OPINION.
4. Write the result to `<run>/checks.json`:
```json
{
  "btc#0": {
    "label": "PARTLY VERIFIED",
    "why": "One plain sentence: what checks out and what doesn't.",
    "checked_against": [{ "name": "CoinGecko BTC daily (this run)", "url": "https://www.coingecko.com/en/coins/bitcoin" }]
  }
}
```
Labels: VERIFIED, PARTLY VERIFIED, UNVERIFIED, DISPUTED, OPINION. VERIFIED, PARTLY VERIFIED and DISPUTED need at least one `checked_against` link.
Only put a number in `why` if it came from `lookup.mjs` or the primary source you link.

### 3. Apply the checks (code validates them)
```
node scripts/apply_checks.mjs <run>
```
If it says REFUSED, fix `checks.json` and run it again. Do not edit `briefing.json` by hand.

### 4. Render
```
node scripts/render.mjs <run>
```
This writes `briefing.md` (the phone message) and `briefing.html`. It refuses if any headline is unchecked.

### Verification (automatic)
`render.mjs` and `push_text.mjs` run `scripts/verify.mjs` first and REFUSE if any number doesn't recompute from the
run's raw downloads, or if a phone text contains a number that isn't in the data. If that happens, do not push the
briefing: push one line "Receipts: verification failed, briefing not sent" and report the problems. Never edit the
numbers to make it pass. To check by hand: `node scripts/verify.mjs <run>`. Full test suite: `node tests/run.mjs`.

### 5. Phone texts (code builds them)
```
node scripts/push_text.mjs <run>
```
Writes `<run>/push.txt` (one line, max 200 characters) and `<run>/short.md` (about 2 minutes of reading).
In a scheduled run: send the exact text of `push.txt` with the PushNotification tool, then reply with `short.md` word for word.

## Scheduled runs
- **Every 30 minutes (spike check):** `node scripts/watch.mjs`. If the last line is `NO_ALERT`, stop: reply "No spike." and
  send nothing. If it is `ALERT <ids>`: do steps 1-5 with `node scripts/collect.mjs --items <ids>`, so only the spiking
  item(s) are fact-checked.
- **Twice a day (briefing):** do steps 1-5 for the whole watchlist.
- If a step fails (network, rate limit), still push a short line saying what failed. Never push numbers that didn't come
  from the scripts.

### 6. Reply to the user (manual runs)
Keep it to about 2 minutes of reading:
- If `mode` is `alert`: start with the spike (what, how far above normal, what is verified), then the
  "after earlier spikes" history exactly as in `briefing.md`, including its note when there are too few cases.
- Then one line per item: price, the main move, the most important checked headline with its label.
- End with any problems from the run and a link to `briefing.html`.
Do not add numbers that are not in `briefing.md`.

## Changing the watchlist
`watchlist.json`: `news_queries` are broad searches (counted every hour, need 7 days before spikes can be judged);
`themes` are narrow searches that stay under 100 articles a day. A new theme needs history first:
`node scripts/news_counts.mjs "<theme>" 60` (about 10 minutes). Suggest themes; the user approves them.

## News feed page
`data/feed.html` lists every saved story, newest first, with filters (item, fact-check label, text). It is rebuilt
automatically by `scripts/watch.mjs` and `scripts/apply_checks.mjs`; to rebuild by hand: `node scripts/feed.mjs`.
