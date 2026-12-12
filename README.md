# My Personal Newslist

Your morning news, in plain English, for only the things you follow.

Instead of opening five news apps, open Claude Code (or Codex) and ask **"what's my news?"**.
It reads the last 24 hours of news for each item on your watchlist and gives you up to
5 short lines per item, with the original stories one tap away.

> **Status: early, work in progress.** Not for trading. No buy/sell advice, ever.

## What it does today
- **Morning news:** up to 5 short plain-English lines per item. Repeats merged, off-topic stories dropped.
  Every number in a line is checked by code against the real headlines before you see it.
- **Price line:** today's price and move for each coin, stock or commodity, with its source and date.
- **"New today" flag:** when one topic suddenly fills an item's headlines (e.g. "quantum" in 24% of Bitcoin headlines,
  usually 2%).

Free: runs on your own Claude Code / Codex. No server, no account, no database.
News comes from Google News search; prices from FRED, CoinGecko and Yahoo Finance.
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
2. Ask: **"what's my news?"**
   Any time, any day: open Claude Code or Codex and ask. The news comes right there in the chat.

Your own files (watchlist, past headlines, each day's news) stay on your computer in `~/.my-personal-newslist`.
Updates never touch them. Set `NEWSLIST_HOME` to use another folder.

## Update
Claude Code: `/plugin marketplace update my-personal-newslist`. Codex: `git pull` in the my-personal-newslist folder.

## For developers
Run the tests (must say ALL PASSED): `node tests/run.mjs`. The skill is in `skills/my-personal-newslist/`.

## Planned, slowly
"What happened last time" history for big news, then sentiment.

## License
MIT
