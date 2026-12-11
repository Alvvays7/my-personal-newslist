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
1. Open the folder in Claude Code and say what you follow, e.g. **"set up my watchlist: Bitcoin, Nvidia, oil and AI chips"**.
   Claude finds the right free price source for each, tests it live, and saves your list (it stays on your computer).
2. Ask: **"what's my news?"** The `receipts` skill (`.claude/skills/receipts/`) does the rest.

3. Want it every morning? Ask Claude: **"send me my news every morning"**. It asks you where (a pop-up on your
   computer, or your phone via the free ntfy app or the Claude app) and what time, sends a test, then schedules it.
   Scheduling needs the Claude desktop app open and the computer awake at that time.

Run the tests (must say ALL PASSED):
```bash
node tests/run.mjs
```

## Planned, slowly
"What happened last time" history for big news, then sentiment.

## License
MIT
