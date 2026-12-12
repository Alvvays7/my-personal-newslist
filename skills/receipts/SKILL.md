---
name: receipts
description: Plain-English morning news about the things the user follows (coins, stocks, oil, topics). Use when the user asks "what's my news?", for their morning briefing, "what happened with my stuff", wants to set up or change what they follow, wants their news every morning on their computer or phone, or when a scheduled receipts run starts. Real prices from named free sources, a flag when a topic suddenly fills the news, short lines checked by code. Never gives advice.
---

# Receipts: your morning news

What it is: the user follows a few things; each morning they get short, plain lines about only those things, with a price
line and a flag when a topic suddenly fills the news. Code fetches, counts and checks everything; you write the lines.

Where things are:
- **Code:** `${CLAUDE_PLUGIN_ROOT}` (the commands below use it). If that is not a real folder path (it still starts with
  a dollar sign: not installed as a plugin), use the receipts folder, the one holding `scripts/`, in its place.
- **The user's own files:** `~/.receipts` (watchlist, delivery choice, past headlines, each day's news). Never in git;
  plugin updates don't touch it. Set `RECEIPTS_HOME` to use another folder.

Rules:
- **Every number comes from a script.** Never type a price, percent or count yourself.
- **No advice.** Never say buy, sell, or what the user "should" do.
- If something failed, say so plainly. Never fill a gap or guess.

Which part to use:
- No `~/.receipts/watchlist.json` yet, or "change what I follow" → **1. Setup**
- "What's my news?" / a scheduled run → **2. Morning news**
- "Send it every morning" / "on my phone" → **3. Every morning**
- A fact-checked briefing, spike watch every 30 minutes, or the news feed page → read `EXTRAS.md` next to this file.

## 1. Setup (once; again to change what they follow)
1. Ask in plain words: "What do you want to follow? Coins, stocks from any market, indexes, oil or gold, or any topic
   ('AI chips', 'Ukraine war')." Up to 15. Also ask which country's news they want (IN, GB, US...; default US) and in which language (en, hi, zh, ja, ar, es,
   fr, de, pt...; default en). Searches must be written in that language ("मुंबई बारिश" for Hindi news).
2. For each thing with a price: `node "${CLAUDE_PLUGIN_ROOT}/scripts/setup_watchlist.mjs" find "<name>"`. Pick what the user means (a company's
   main stock, e.g. NVDA, not tokens; oil, gold, silver, gas: the same-day Yahoo futures, e.g. CL=F, GC=F, and tell the
   user it is the futures price; FRED only if they ask for the official spot price, which is days late). If two
   different things fit, ask. Topics have no price.
3. Pick a news search per item (usually just the name) and check it: `node "${CLAUDE_PLUGIN_ROOT}/scripts/setup_watchlist.mjs" news "<search>" --country <XX> --language <xx>`.
   It shows 20 real headlines. Count how many are really about what the user means. Under 15 of 20: try specific
   words joined with OR (names, products, the terms its news uses; "container shipping OR freight rates OR Maersk",
   not "shipping industry"), check again and keep the one with more on-topic headlines. Quotes ("...") usually make
   it worse: Google matches article text, so they cut good stories, not bad ones. Tell the user the score.
4. Write the plan to `~/.receipts/setup_plan.json` (format at the top of `${CLAUDE_PLUGIN_ROOT}/scripts/setup_watchlist.mjs`), then
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/setup_watchlist.mjs" save ~/.receipts/setup_plan.json --country <XX> --language <xx>`. It tests every price source live and refuses if one fails.
5. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/headlines.mjs"` (in the background if you can). It downloads 28 days of past headlines per item for
   the topic flag: about 4 minutes per item, first time only. Tell the user; the morning news works meanwhile. If it
   never runs, each morning downloads 3 missing days per item, so the flag starts by itself after about 3 mornings.
6. Show the saved list, one short line per item. Run **2. Morning news** once so they see it, then offer **3. Every morning**.

## 2. Morning news
1. `node "${CLAUDE_PLUGIN_ROOT}/scripts/digest.mjs" prep --fetch` (about 10 seconds per search). It prints a folder like `~/.receipts/data/digest/2026-12-12`,
   each item's price line and any topic flag (both made by code and shown on the page; don't rewrite them).
   Read `<folder>/stories.txt`: every story of the last 24 hours, per item, with ids.
2. Write `<folder>/lines.json`:
```json
{ "items": { "btc": [ { "text": "Bitcoin slid under $46K after briefly topping $50K.", "stories": ["btc-2", "btc-1"] } ], "wti": [] } }
```
   - Write in the user's news language (`news_language` in ~/.receipts/watchlist.json; en if missing).
   - At most 5 lines per item, most important first. About 12 words, never more than 16. Words a 12-year-old gets.
   - One line per event, listing every story id that reports it (the same news from many sites = one line).
   - If an item has a topic flag, lead with the story behind it.
   - Skip stories not really about the item (searches are loose), price predictions, and "should you buy" pieces.
   - Only numbers and names that are in that line's own headlines ($50,000 -> $50K is fine; don't add a team, company
     or country the headlines don't name). Dates as "Dec 11".
   - Don't state a cause as fact: "amid quantum fears", not "because of quantum".
   - Every item must appear; use `[]` if nothing is worth a line.
3. `node "${CLAUDE_PLUGIN_ROOT}/scripts/digest.mjs" build <folder>`. If it says REFUSED, fix only the lines it names and build again.
4. Reply with `<folder>/digest.md` exactly as written, and mention `<folder>/digest.html` (the page with sources).

## 3. Every morning
The person decides everything; never pick for them.
1. Ask (AskUserQuestion if available):
   - **Where:** `computer` (pop-up on this computer, nothing leaves it; Mac, Windows, Linux; on Windows it shows as
     "Windows PowerShell"), `phone-ntfy` (free "ntfy" phone app, no account;
     the short text passes through ntfy's public server), `phone-claude` (Claude phone app; needs Remote Control on in the
     Claude desktop app), or `none` (just ready in Claude Code).
   - **When:** a time like 07:00, their local time.
2. `node "${CLAUDE_PLUGIN_ROOT}/scripts/setup_delivery.mjs" <where> <HH:MM>`. It saves `delivery.json` (private, not in git); for ntfy it prints
   the channel to subscribe to in the app. Pass those steps on word for word.
3. Test on today's folder (run **2** first if there is none): `node "${CLAUDE_PLUGIN_ROOT}/scripts/notify.mjs" <folder>`. Ask if it arrived.
   If not, help fix it first (macOS may need notifications allowed for "Script Editor").
4. In the Claude desktop app, create a scheduled task (tool `create_scheduled_task`) named `receipts-morning`,
   cron `<MM> <HH> * * *`, working folder `~/.receipts`, with this prompt:
```
Use the receipts skill. Run its "2. Morning news" steps 1-3.
Then send it: the skill's "3. Every morning" step 3 (notify) on that folder.
If it prints "USE_PUSH_TOOL <file>", send that file's text with the PushNotification tool.
Finish by replying with <folder>/digest.md word for word.
If any step fails, say plainly what failed; never invent lines.
```
   Keep the prompt exactly like this: no code paths in it (they change when the plugin updates).
   Tell them: it runs only while the Claude desktop app is open and the computer awake; a missed time is skipped.
   Claude Code in a terminal or Codex: no scheduler yet; they ask "what's my news?" by hand.
5. Change later: rerun step 2 and update the task's time. Stop: delete the `receipts-morning` task.
