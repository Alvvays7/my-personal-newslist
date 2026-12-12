# Receipts

Your morning news, in plain English, for only the things you follow.

Instead of opening five news apps, open Claude Code (or Codex) and ask **"what's my news?"**.
Receipts reads the last 24 hours of news for each item on your watchlist and gives you up to
5 short lines per item, with the original stories one tap away.

> **Status: early, work in progress.** Not for trading. No buy/sell advice, ever.

## What it does today
- **Morning news:** up to 5 short plain-English lines per item. Repeats merged, off-topic stories dropped.
  Every number in a line is checked by code against the real headlines before you see it.
- **Price line:** today's price and move for each coin, stock or commodity, with its source and date.
- **"New today" flag:** when one topic suddenly fills an item's headlines (e.g. "quantum" in 24% of Bitcoin headlines,
  usually 2%).
- **Every morning, automatically:** a pop-up on your computer or a phone notification, at the time you choose.

Free: runs on your own Claude Code / Codex. No server, no account, no database.
News comes from Google News search; prices from FRED, CoinGecko and Yahoo Finance.
Needs [Node.js](https://nodejs.org) 20+. No packages to install.

## Install

**Claude Code**: type these two lines in Claude Code:
```
/plugin marketplace add Alvvays7/receipts
/plugin install receipts@receipts
```
(On Claude Code 2.1.275 or later, one line also works: `/plugin install receipts --marketplace Alvvays7/receipts`.)

**Codex** (or Claude Code without the plugin):
```bash
git clone https://github.com/Alvvays7/receipts
cd receipts
```
Open that folder in Codex. It reads `AGENTS.md`.

## Use
1. Say what you follow: **"set up my watchlist: Bitcoin, Nvidia, oil and AI chips"**.
   It finds a free price source for each, tests it live, and saves your list.
2. Ask: **"what's my news?"**
3. Want it every morning? Ask: **"send me my news every morning"**. You choose where (a pop-up on your computer,
   or your phone via the free ntfy app or the Claude app) and what time. It sends a test, then schedules it.
   Scheduling needs the Claude desktop app open and the computer awake at that time.

Your own files (watchlist, delivery choice, past headlines, each day's news) stay on your computer in `~/.receipts`.
Updates never touch them. Set `RECEIPTS_HOME` to use another folder.

## Update
Claude Code: `/plugin marketplace update receipts`. Codex: `git pull` in the receipts folder.

## For developers
Run the tests (must say ALL PASSED): `node tests/run.mjs`. The skill is in `skills/receipts/`.

## Planned, slowly
"What happened last time" history for big news, then sentiment.

## License
MIT
