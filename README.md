# Receipts

Your morning news, in plain English, for only the things you follow.

Instead of opening five news apps, open Claude Code (or Codex) and ask **"what's my news?"**.
Receipts reads the last 24 hours of news for each item on your watchlist and gives you up to
5 short lines per item, with the original stories one tap away.

> **Status: early, work in progress.** Not for trading. No buy/sell advice, ever.

## What it does today
- **Morning news:** short plain-English lines per item. Repeats merged, off-topic stories dropped.
  Every number in a line is checked by code against the real headlines before you see it.
- **News feed page:** every saved story, newest first, filter by item.
- **News spikes:** flags when an item suddenly gets far more news than its normal day.

Free: runs on your own Claude Code / Codex. No server, no account, no database.
News comes from Google News search; prices from FRED, CoinGecko and Yahoo Finance.

## Try it
Needs [Node.js](https://nodejs.org) 20+ and Claude Code (or Codex). No packages to install.

```bash
git clone <this repo>
cd receipts
```
1. Edit `watchlist.json` with your own items (the ones there are examples).
2. Open the folder in Claude Code and ask: **"what's my news?"**
   The `receipts` skill (`.claude/skills/receipts/`) does the rest.

Run the tests (must say ALL PASSED):
```bash
node tests/run.mjs
```

## Planned, slowly
Briefing that arrives on its own when you wake up, then "what happened last time" history for big news, then sentiment.

## License
MIT
