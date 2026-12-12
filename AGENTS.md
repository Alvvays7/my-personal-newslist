# My Personal Newslist (for Codex and other coding agents)

This folder is My Personal Newslist: plain-English morning news about only the things the user follows.

When the user asks for their news ("what's my news?", "morning briefing"), wants to set up or change what they
follow: read `skills/my-personal-newslist/SKILL.md` and follow it.
- In that file, `${CLAUDE_PLUGIN_ROOT}` means this folder. Run the commands from here, e.g.
  `node scripts/digest.mjs prep --fetch`.
- The user's own files live in `~/.my-personal-newslist` (or `$NEWSLIST_HOME`), never in this folder.
- Never give buy/sell or investment advice. Never type a price or number yourself: the scripts make them.

Working on the code itself: read `CLAUDE.md` (project rules) and run `node tests/run.mjs` (must say ALL PASSED).
