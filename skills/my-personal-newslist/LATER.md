# Parked: news every morning (notifications)

Not offered to users for now (owner's call, 2026-12-12: the first demo is "ask in chat", no notifications).
The code still works and is tested: `scripts/notify.mjs`, `scripts/setup_delivery.mjs`, tests sections 3, 4, 22.
To bring it back: move the part below into SKILL.md as part 3, add the trigger line back
("Send it every morning" / "on my phone" -> 3. Every morning), offer it at the end of Setup, and restore the README
"Every morning" bullet and Use step.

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
4. In the Claude desktop app, create a scheduled task (tool `create_scheduled_task`) named `newslist-morning`,
   cron `<MM> <HH> * * *`, working folder `~/.my-personal-newslist`, with this prompt:
```
Use the my-personal-newslist skill. Run its "2. Morning news" steps 1-3.
Then send it: the skill's "3. Every morning" step 3 (notify) on that folder.
If it prints "USE_PUSH_TOOL <file>", send that file's text with the PushNotification tool.
Finish by replying with <folder>/digest.md word for word.
If any step fails, say plainly what failed; never invent lines.
```
   Keep the prompt exactly like this: no code paths in it (they change when the plugin updates).
   Tell them: it runs only while the Claude desktop app is open and the computer awake; a missed time is skipped.
   Claude Code in a terminal or Codex: no scheduler yet; they ask "what's my news?" by hand.
5. Change later: rerun step 2 and update the task's time. Stop: delete the `newslist-morning` task.
