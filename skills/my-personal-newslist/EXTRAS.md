# My Personal Newslist: extras (only when the user asks)
Not part of the morning news. Older, slower tools that still work. Rules for fact-check labels: docs/FACTCHECK.md.

## Full fact-checked briefing
Run from the project root.

### 1. Collect (code does all the numbers)
```
node "${CLAUDE_PLUGIN_ROOT}/scripts/collect.mjs"
```
Takes about 2 minutes (Google News needs a slow pace). It prints the run folder, e.g. `data/runs/20261210T0930Z`.
It writes `briefing.json` there with prices, moves, news levels, spike + history, and headlines marked `NOT CHECKED`.
If it reports errors, keep going; they will be shown in the briefing.

### 2. Fact-check every headline
Open `<run>/briefing.json`. For each item, each entry in `news[]` (index 0, 1, 2...):
1. Find the article. The `url` is a Google News redirect. If it won't open, search the exact headline + outlet.
   If you can't read it (paywall, blocked), say so: the label is then at best UNVERIFIED.
2. Split it into claims: number, event, cause, opinion (docs/FACTCHECK.md section 1).
3. Check:
   - **Numbers about a watched item:** use the run's own data, never memory:
     `node "${CLAUDE_PLUGIN_ROOT}/scripts/lookup.mjs" <run> list` then `node "${CLAUDE_PLUGIN_ROOT}/scripts/lookup.mjs" <run> <series-key> <date> [<date2>]`
     Tolerances are in docs/FACTCHECK.md section 3. Daily data can't check intraday claims: say so.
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
node "${CLAUDE_PLUGIN_ROOT}/scripts/apply_checks.mjs" <run>
```
If it says REFUSED, fix `checks.json` and run it again. Do not edit `briefing.json` by hand.

### 4. Render
```
node "${CLAUDE_PLUGIN_ROOT}/scripts/render.mjs" <run>
```
This writes `briefing.md` (the phone message) and `briefing.html`. It refuses if any headline is unchecked.

### Verification (automatic)
`render.mjs` and `push_text.mjs` run `scripts/verify.mjs` first and REFUSE if any number doesn't recompute from the
run's raw downloads, or if a phone text contains a number that isn't in the data. If that happens, do not push the
briefing: push one line "Newslist: verification failed, briefing not sent" and report the problems. Never edit the
numbers to make it pass. To check by hand: `node "${CLAUDE_PLUGIN_ROOT}/scripts/verify.mjs" <run>`. Full test suite: `node tests/run.mjs`.

### 5. Phone texts (code builds them)
```
node "${CLAUDE_PLUGIN_ROOT}/scripts/push_text.mjs" <run>
```
Writes `<run>/push.txt` (one line, max 200 characters) and `<run>/short.md` (about 2 minutes of reading).
In a scheduled run: send the exact text of `push.txt` with the PushNotification tool, then reply with `short.md` word for word.

## Scheduled runs for the fact-checked briefing (optional; the morning news has its own schedule in SKILL.md)
- **Every 30 minutes (spike check):** `node "${CLAUDE_PLUGIN_ROOT}/scripts/watch.mjs"`. If the last line is `NO_ALERT`, stop: reply "No spike." and
  send nothing. If it is `ALERT <ids>`: do steps 1-5 with `node "${CLAUDE_PLUGIN_ROOT}/scripts/collect.mjs" --items <ids>`, so only the spiking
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

## Narrow themes for the spike counter
`watchlist.json`: `news_queries` are broad searches (counted every hour, need 7 days before spikes can be judged);
`themes` are narrow searches that stay under 100 articles a day. A new theme needs history first:
`node "${CLAUDE_PLUGIN_ROOT}/scripts/news_counts.mjs" "<theme>" 60` (about 10 minutes). Suggest themes; the user approves them.

## News feed page
`data/feed.html` lists every saved story, newest first, with filters (item, fact-check label, text). It is rebuilt
automatically by `scripts/watch.mjs` and `scripts/apply_checks.mjs`; to rebuild by hand: `node "${CLAUDE_PLUGIN_ROOT}/scripts/feed.mjs"`.
