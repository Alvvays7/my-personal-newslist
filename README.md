# My Personal Newslist

[![tests](https://github.com/Alvvays7/my-personal-newslist/actions/workflows/tests.yml/badge.svg)](https://github.com/Alvvays7/my-personal-newslist/actions/workflows/tests.yml) [![MIT license](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Your morning news in plain English, for only the things you follow.**
Free. Runs on your own Claude Code or Codex. No account, no server, no ads.

You ask **"what's my news?"** and get this (a real run, Dec 26, 2026):

> **Bitcoin** · $49,366
> - US spot Bitcoin ETFs are heading for their first year of net outflows.
> - China plans to widen its curbs on Bitcoin mining.
>
> **Nvidia** · $141.83
> - SpaceX is reportedly buying $250 billion of AI chips from Nvidia.
> - Short bets against Nvidia hit their highest level since March 2023.
>
> **Oil** · $80.93
> - Iran says tankers hit mines near Hormuz.
> - Oil rose after Russia-Ukraine talks ended abruptly.
>
> **AI models**
> - Musk says Grok 4.8 ships next week and Grok 4.9 in January.
> - Tencent released open weights for its Hy4.1 flash model.

Out of about 300 headlines that day, it kept 8. No predictions, no "a famous investor says", no clickbait.
Every name and number above was checked by code against the real headlines before it was shown.

**Not for trading. No buy/sell advice, ever.** Early, work in progress.

## Quick start (Claude Code)
```
/plugin marketplace add Alvvays7/my-personal-newslist
/plugin install my-personal-newslist@my-personal-newslist
```
Then say **"set up my watchlist: Bitcoin, Nvidia, oil and AI models"**, and after that **"what's my news?"**.
The news takes about 15 seconds for 4 items, the first time too.
Codex and other ways to install are [below](#install).

## What it does
- **Short, plain news:** 1 to 2 lines per item by default, only news that matters. For anything with a price,
  only news that moves or could move it. Repeats merged, gossip and off-topic stories dropped. Every number and
  name in a line is checked by code against the real headlines before you see it.
- **4 levels:** Quick (1 line), Normal (default, 2 lines), Newspaper (3 lines), Deep dive (up to 8 lines, with
  figures, sources and links). Say "level 3" or "more detail" any time.
- **Price:** today's price next to each coin, stock or commodity. The source and date are on the news page.
- **What happened last time (history only, never a forecast):** on an item's biggest days, after a US Fed rate
  change, or after a big event (a hack, a war, a ban), one line counts what it did a month after every past case:
  "the last 20 times Bitcoin fell this sharply in a day, a month later it was higher 13 times and lower 7."
- **"New today" flag:** when one topic suddenly fills an item's headlines.
- **It learns what you like:** say "this is nice", "less gossip" or "keep it short" and it remembers.
- **Only what's new:** each time you ask, you get news since you last asked; away a few days, it catches you up.
  "Start fresh" shows the full last 24 hours.
- **Ask more:** "tell me more about that", "why did that happen?" (only from headlines), "send me the links".

News comes from Google News search; prices from Yahoo Finance, CoinGecko and FRED; US Fed rates from the New York Fed.
Needs [Node.js](https://nodejs.org) 20+. No packages to install.

## Install

**Claude Code**: type these two lines in Claude Code:
```
/plugin marketplace add Alvvays7/my-personal-newslist
/plugin install my-personal-newslist@my-personal-newslist
```
(On Claude Code 2.1.275 or later, one line also works: `/plugin install my-personal-newslist --marketplace Alvvays7/my-personal-newslist`.)

**Codex** (or Claude Code without the plugin):
```bash
git clone https://github.com/Alvvays7/my-personal-newslist
cd my-personal-newslist
```
Open that folder in Codex. It reads `AGENTS.md`.

## Use
1. Say what you follow: **"set up my watchlist: Bitcoin, Nvidia, oil and AI chips"**.
   It finds a free price source for each, tests it live, and saves your list.
   It also asks how much news you want (the 4 levels).
2. Ask: **"what's my news?"**
   Any time, any day: open Claude Code or Codex and ask. The news comes right there in the chat.
3. React to it: **"less of this"**, **"more on race results"**, **"level 1"**. It remembers.

Your own files (watchlist, past headlines, each day's news) stay on your computer in `~/.my-personal-newslist`.
Updates never touch them. Set `NEWSLIST_HOME` to use another folder.

## Update
Claude Code: `/plugin marketplace update my-personal-newslist`. Codex: `git pull` in the my-personal-newslist folder.

## For developers
Run the tests (must say ALL PASSED): `node tests/run.mjs`. The skill is in `skills/my-personal-newslist/`.
How it was built and the fact-check rules: [docs/](docs/).

## Planned, slowly
European Central Bank rate changes in the history lines, then sentiment.

## License
MIT
