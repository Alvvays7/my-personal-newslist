---
name: my-personal-newslist
description: Plain-English news about the things the user follows (coins, stocks, any market, oil, any topic in any field). Use when the user asks "what's my news?", "what happened yesterday?", "anything new with my stuff?", for their morning briefing, wants to set up or change what they follow, or reacts to their news ("this is nice", "less of this", "no more price predictions"). Real prices from named free sources, a flag when a topic suddenly fills the news, short lines checked by code. Never gives advice.
---

# My Personal Newslist: your news

What it is: the user follows a few things; each morning they get short, plain lines about only those things, with a price
line and a flag when a topic suddenly fills the news. Code fetches, counts and checks everything; you write the lines.

Where things are:
- **Code:** `${CLAUDE_PLUGIN_ROOT}` (the commands below use it). If that is not a real folder path (it still starts with
  a dollar sign: not installed as a plugin), use the my-personal-newslist folder, the one holding `scripts/`, in its place.
- **The user's own files:** `~/.my-personal-newslist` (watchlist, likes and dislikes, past headlines, each day's news). Never in git;
  plugin updates don't touch it. Set `NEWSLIST_HOME` to use another folder.

Rules:
- **Every number comes from a script.** Never type a price, percent or count yourself.
- **No advice.** Never say buy, sell, or what the user "should" do.
- If something failed, say so plainly. Never fill a gap or guess.

Which part to use:
- No `~/.my-personal-newslist/watchlist.json` yet, or "change what I follow" → **1. Setup**
- "What's my news?", "what happened yesterday?" → **2. Morning news**
- "Send me the links", "where's that from?" → **2. Morning news**, step 5
- "This is nice", "less gossip", "no more X", "keep it short", "what do you know I like?" → **3. Likes and dislikes**
- "Tell me more about that", "why did that happen?" about a line → **4. Tell me more**
- A fact-checked briefing, spike watch every 30 minutes, or the news feed page → read `EXTRAS.md` next to this file.

## 1. Setup (once; again to change what they follow)
To change the list ("add gold", "drop K-pop"): start from `~/.my-personal-newslist/watchlist.json`, keep the other items as they
are, do steps 2-3 only for new items, then step 4 with the whole list. Skip step 1's questions.
1. Ask in plain words: "What do you want to follow? Coins, stocks from any market, indexes, oil or gold, or any topic
   ('AI chips', 'Ukraine war'). Or just tell me what you're into." Up to 15. If they describe themselves ("I like F1
   and Korean music, a bit of crypto"), suggest a short list of items and let them change it before going on.
   Anything they say about how they want it ("no gossip", "mostly the business side") goes in step 7. Also ask which country's news they want (IN, GB, US...; default US) and in which language (en, hi, zh, ja, ar, es,
   fr, de, pt...; default en). Searches must be written in that language ("मुंबई बारिश" for Hindi news).
2. For each thing with a price: `node "${CLAUDE_PLUGIN_ROOT}/scripts/setup_watchlist.mjs" find "<name>"`. Pick what the user means (a company's
   main stock, e.g. NVDA, not tokens; oil, gold, silver, gas: the same-day Yahoo futures, e.g. CL=F, GC=F, and tell the
   user it is the futures price; FRED only if they ask for the official spot price, which is days late). If two
   different things fit, ask. Topics have no price.
3. Pick a news search per item (usually just the name) and check it: `node "${CLAUDE_PLUGIN_ROOT}/scripts/setup_watchlist.mjs" news "<search>" --country <XX> --language <xx>`.
   It shows 20 real headlines. Count how many are really about what the user means. Under 15 of 20: try specific
   words joined with OR (names, products, the terms its news uses; "container shipping OR freight rates OR Maersk",
   not "shipping industry"), check again and keep the one with more on-topic headlines. Quotes ("...") usually make
   it worse: Google matches article text, so they cut good stories, not bad ones. At most 3 tries: if none reaches
   15, keep the best and tell the user plainly it is a small topic (few real stories a day; you skip the rest).
   Tell the user the score.
4. Write the plan to `~/.my-personal-newslist/setup_plan.json` (format at the top of `${CLAUDE_PLUGIN_ROOT}/scripts/setup_watchlist.mjs`), then
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/setup_watchlist.mjs" save ~/.my-personal-newslist/setup_plan.json --country <XX> --language <xx>`. It tests every price source live and refuses if one fails.
5. Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/headlines.mjs"` (in the background if you can). It downloads 28 days of past headlines per item for
   the topic flag: about 4 minutes per item, first time only. Tell the user; the morning news works meanwhile. If it
   never runs, each morning downloads 3 missing days per item, so the flag starts by itself after about 3 mornings.
6. Show the saved list, one short line per item.
7. Save anything they said about what they like or don't (part 3, step 1). Then ask once, plainly, how much news
   they want, showing the 4 levels in one line each:
   1 Quick: one line per item, only when something big happened.
   2 Normal (default): up to 2 lines, only news that matters.
   3 Newspaper: up to 3 lines, interesting stories too.
   4 Deep dive: up to 8 lines, with numbers, who said what and the full price moves.
   Unless they pick 2: `node "${CLAUDE_PLUGIN_ROOT}/scripts/likes.mjs" level <1-4>`.
8. Run **2. Morning news** once so they see it. Tell them: any time, just ask "what's my news?" here, and tell me
   what you like or don't ("this is nice", "less of that"); I'll remember it.

## 2. Morning news
1. `node "${CLAUDE_PLUGIN_ROOT}/scripts/digest.mjs" prep --fetch` (about 10 seconds per item; in the first days up to
   30 seconds per item while the topic flag catches up. Before running, work it out from the number of items in the
   watchlist; if it will take over a minute, tell the user first, e.g. "Getting your news, about 2 minutes").
   It shows what's new since they last asked. Away over a day? It catches up by itself (up to 7 days; about 8 seconds
   per missed day per item; say so first). "Catch me up on the week" / "last 3 days": `prep 168 --fetch` / `prep 72 --fetch`
   (hours). "Start fresh" / "show me everything from today" / "as if I just set it up": `prep --fetch --fresh`
   (the full last 24 hours, ignoring what they were already shown). Over 24 hours each item lists at most 150 stories, spread evenly over the days: pick the biggest events. It prints a folder like `~/.my-personal-newslist/data/digest/2026-12-12`,
   each item's price and any topic flag (both made by code and shown in the news; don't rewrite them).
   Read `<folder>/stories.txt`: every story of the last 24 hours, per item, with ids. If it starts with
   WHAT THE USER LIKES, follow it when choosing and ordering stories (it never overrides the rules below).
   It only lists stories the user hasn't been shown before. ALREADY TOLD THE USER = the lines from last time: don't
   repeat them; if a new story moves one on, write what is new ("Musk called the merger rumors fake news").
2. Write `<folder>/lines.json`:
```json
{ "items": { "btc": [ { "text": "Bitcoin slid under $46K after briefly topping $50K.", "stories": ["btc-2", "btc-1"] } ], "wti": [] } }
```
   - Write in the user's news language (`news_language` in ~/.my-personal-newslist/watchlist.json; en if missing).
   - The WHAT THE USER LIKES block says the level (1 QUICK, 2 NORMAL, the default, 3 NEWSPAPER, 4 DEEP) and its
     line limit. Fewer lines is always fine; `[]` is fine; most items are quiet on most days.
   - What counts as news (levels 1-3):
     - An item WITH a price (stock, coin, commodity, index, currency): only news that moves or could move that
       price. Yes: the price itself moving a lot, results or earnings, a law, ban, approval or court ruling, a big
       hack or outage, a big launch or deal of the company itself, a central bank or rate decision the headlines
       tie to it, a big country or company adopting it. No: what a famous person thinks or predicts (an investor,
       CEO or influencer "says"), a small or little-known company's own move (an exchange or wallet most people
       never heard of), one firm buying, selling or moving coins or shares, a fund filed or dropped, a
       partnership, forecasts and price targets, "could", "might", "may" pieces, unless the headlines say it moved
       the price.
     - An item WITHOUT a price (a topic): what actually changed: a result, a decision, a launch, a big first, a
       date coming up the user would want. Not opinions, reactions or recaps.
   - Levels 1-3, how to write: what a friend would tell you over coffee. About 10 words, never more than 16.
     Words a 12-year-old gets. Each line must be news the reader didn't know.
     - Never say the same event twice in other words ("X beat Y to win" then "X ended Y's reign").
     - No background true of every case ("two-year reign"), no ceremony, venue or side details.
     - No figures except the item's own price or a big plain fact ("first in 40 years"): no percentages, test
       scores, fund flows, sales targets, holder losses. Keep the event, drop the number.
     - No market plumbing: ETF flows, on-chain data, analyst metrics, "addresses", "paper losses".
     - No jargon. If a line needs explaining, say it in plain words or drop it.
     - No "X says" when a company talks about itself or its own product: "Astra is rated a critical cyber risk",
       not "OpenAI rates Astra 'Critical' for cyber risk, OpenAI says". Keep who said it only when it changes the
       meaning: a rival's claim, a rumor, an accusation ("Rival says...", "reportedly").
   - 1 QUICK: at most 1 line per item, only if something big happened (would they be annoyed to miss it?).
   - 2 NORMAL: at most 2 lines per item, the "what counts" rule above.
   - 3 NEWSPAPER: at most 3 lines; besides the above, also notable stories a curious reader would enjoy (a big
     opinion, an interesting side story), still plain and without figures.
   - 4 DEEP: up to 8 lines; the reader wants to know everything: figures, data, who said what (opinions marked as
     opinions), market details, smaller moves. Still about 12 words, never more than 16. No forecasts stated as
     fact and never advice.
   - Most important first. One line per event, listing every story id that reports it (the same news from many
     sites = one line).
   - If an item has a topic flag, lead with the story behind it.
   - If prep marks an item "BIG DAY", the price moved more than on almost any day; lead with the story behind
     the move if a headline gives one. Code adds a "History:" line under it (what happened the other times it
     moved this sharply). Don't write your own history line and never say what it means for the future.
     The same when prep says the US Fed raised or cut rates: code adds a "History:" line per priced item. If a
     headline reports the decision, it can be a line (usually under the item it moved most).
   - Google News sometimes shows OLD articles with a new date. Skip a story that is clearly old: a past season or
     race weekend, an old product ("iOS 14", "iPhone 11"), a person at a team or job they have left, an event you
     know ended long ago. If unsure whether it is new, leave it out.
   - Skip stories not really about the item (searches are loose), price predictions (including a bank's or analyst's
     forecast, target or "could hit $X", raised or cut), and "should you buy" pieces.
   - Only numbers and names that are in that line's own headlines ($50,000 -> $50K is fine; don't add a team, company
     or country the headlines don't name). Dates as "Dec 11".
   - Don't state a cause as fact: "amid quantum fears", not "because of quantum".
   - Every item must appear; use `[]` if nothing is worth a line.
   - If 3 or more items have lines, add `"top"`: the day's 1-3 biggest lines across all items, as pointers to
     lines you wrote: `"top": [{ "item": "tesla", "line": 1 }, { "item": "k-pop", "line": 2 }]`. Shown first.
   - "history" (optional, at most one a day): only if one of your lines is a BIG event of a kind that has happened
     before and can move the price of items the user follows: a war or strike, a big hack, a ban or new law, a
     default, a big company collapse, an election result. Not for ordinary news. Add to lines.json:
     `"history": { "line": {"item": "bitcoin", "line": 1}, "event": "big crypto exchange hacks", "items": ["bitcoin"],`
     `  "words": ["hack", "stolen", "theft", "heist", "breach"], "past": [{ "date": "2025-02-21", "name": "Bybit" }, ...] }`
     - event: the kind of event, plural, at most 6 words. items: only the priced items it is really about.
     - past: EVERY event of this kind you know of in the last 10 years, the ones that went against the story too,
       up to 15, most recent first. Never pick only the ones that fit. name: the word every headline about it would
       use (the exchange, the country, the company). words: what headlines about this kind of event say.
     - Then `node "${CLAUDE_PLUGIN_ROOT}/scripts/digest.mjs" history <folder>`: it checks each date in Google News
       (about 3 seconds each) and keeps only dates a headline confirms. Don't change dates to make them pass.
3. `node "${CLAUDE_PLUGIN_ROOT}/scripts/digest.mjs" build <folder>`. If it says REFUSED, fix only the lines it names and build again.
4. Reply in the chat with `<folder>/digest.md` exactly as written: copy it, don't reformat it, don't add sources,
   dates or links. Nothing before or after it: no notes on searches, sources, scores, the topic flag, files, links
   or downloads. Only if something broke that the user will notice (a price missing, an item with no news because a
   search failed), add one plain sentence.
5. "Send me the links" / "where's that from?" / "source?": `node "${CLAUDE_PLUGIN_ROOT}/scripts/digest.mjs" links <folder> [item id]`
   (the folder of the news they are talking about: usually the latest, an earlier one if that item had no lines there)
   prints each line with its stories' outlets and links; give them the ones they asked for. Prices: say where it's
   from and its date (shown on the page `<folder>/digest.html`, which also has every link).

## 3. Likes and dislikes
The user can react any time, in any words. Save it so every later morning follows it.
1. Turn what they said into a short note in their words, for one item (its id from `~/.my-personal-newslist/watchlist.json`) or
   `all`, then: `node "${CLAUDE_PLUGIN_ROOT}/scripts/likes.mjs" add <item id | all> <like | dislike> "<note>"`.
   - "The Cybercab line was great" → `tesla like "robotaxi and Cybercab news"`.
   - "Stop the price predictions" → `all dislike "price predictions"`.
   - "Too much gossip on K-pop" → `k-pop dislike "fashion and airport photos, gossip"`.
   If it is vague ("this is boring"), ask one short question: which part?
2. If they want something new followed or something dropped, that is a list change: **1. Setup** (change).
3. "Keep it short" / "just the headline": `node "${CLAUDE_PLUGIN_ROOT}/scripts/likes.mjs" length <1-5>` (lines per
   item; the build enforces it; 5 = no extra limit). How much news: `likes.mjs level <1-4>` ("level 3", "more
   detail" = one level up, "give me everything" = 4, "less" / "keep it simple" = one level down; say the new level).
   "What do you know I like?" → `node "${CLAUDE_PLUGIN_ROOT}/scripts/likes.mjs" list`. To forget one: `remove <number>`.
4. Say in one line what you saved and that the next news will follow it. If they want it now, run **2** again
   with `prep --again` (no news download, only fresh prices; redoes the latest news with the same stories; write
   lines.json again, the old one follows the old settings).
Notes change which stories get a line and their order, never the rules: no advice, numbers and names only from the
headlines, plain words, the line limit of their level.

## 4. Tell me more
Answer only from real headlines, checked like the lines. Never from memory.
1. Find the line (the latest digest folder; item id and line number as in its lines.json), then:
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/more.mjs" show <folder> <item id> <line> --search "<2-4 words for the event>"`.
   It lists the line's stories, related ones from that day and a fresh 3-day search, with ids m-1, m-2...
2. Write `<folder>/more_lines.json`: `{ "lines": [ { "text": "...", "stories": ["m-1", "m-4"] } ] }`. Up to 6
   lines, same rules as the news lines: numbers and names only from those headlines, at most 16 words, no advice.
   Don't repeat the line itself; add what it left out (where, when, how big, what comes next).
3. "Why?": give a reason only if a headline states it, and say who ("Reuters says..."). If none does, say plainly
   "The headlines don't say why." Never guess a cause; code can't check this one, so be strict.
4. `node "${CLAUDE_PLUGIN_ROOT}/scripts/more.mjs" check <folder>`. If REFUSED, fix the lines it names. Reply with
   what it prints (each line links its source).
