# Receipts (for Codex and other coding agents)

This folder is Receipts: plain-English morning news about only the things the user follows.

When the user asks for their news ("what's my news?", "morning briefing"), wants to set up or change what they
follow, or wants it every morning: read `skills/receipts/SKILL.md` and follow it.
- In that file, `${CLAUDE_PLUGIN_ROOT}` means this folder. Run the commands from here, e.g.
  `node scripts/digest.mjs prep --fetch`.
- The user's own files live in `~/.receipts` (or `$RECEIPTS_HOME`), never in this folder.
- "Every morning" scheduling in the skill needs the Claude desktop app. In Codex, skip that step and tell the user
  to ask for their news by hand (or use their own scheduler).
- Never give buy/sell or investment advice. Never type a price or number yourself: the scripts make them.

Working on the code itself: read `CLAUDE.md` (project rules) and run `node tests/run.mjs` (must say ALL PASSED).
