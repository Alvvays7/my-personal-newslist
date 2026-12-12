// Sends "your news is ready" after a morning digest is built. How it's sent is the USER'S choice,
// saved in delivery.json (private, not in git; set up by the skill on first use):
//   { "time": "07:00", "notify": "computer" }                      pop-up on this computer (macOS; Linux notify-send)
//   { "time": "07:00", "notify": "phone-ntfy", "ntfy_topic": "receipts-<random>" }   phone, free ntfy app, no account
//   { "time": "07:00", "notify": "phone-claude" }                   phone, via the Claude app (Remote Control must be on);
//                                                                   the script can't do this itself: Claude sends push.txt
//   { "notify": "none" }                                            no notification
// Usage: node scripts/notify.mjs <digest folder> [--dry-run] [--try <method> [--topic receipts-xxx]]
// The text uses only lines that digest.mjs already checked; no new numbers are added here.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { HOME } from "./watchlist.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
export const METHODS = ["computer", "phone-ntfy", "phone-claude", "none"];

// pure: build the short texts from digest.md
export function notifyText(md) {
  const title = (md.match(/^# (.+)$/m) || [, "Your news"])[1];
  const firsts = [], alerts = [];
  let item = null;
  for (const line of md.split("\n")) {
    if (line.startsWith("⚡ New today:")) { alerts.push(line.replace("⚡ New today: ", "⚡ ")); continue; }
    const h = line.match(/^\*\*(.+)\*\*$/);
    if (h) { item = h[1]; continue; }
    const l = line.match(/^- (.+?)(?: \[read\]\(.*)?$/);
    if (item && l) { if (!l[1].startsWith("Nothing new")) firsts.push({ item, text: l[1] }); item = null; }
  }
  const short = [...alerts, ...firsts.map(f => f.text)].slice(0, 2).join(" · ") || "Nothing big today.";
  const long = [...alerts, ...(firsts.length ? firsts.map(f => `${f.item}: ${f.text}`) : ["Nothing big today."])].join("\n") + "\nOpen Claude Code for the rest.";
  return { title: `Receipts · ${title.replace(/^Your news: /, "")}`, short, long };
}

export function checkDelivery(d) {
  const problems = [];
  if (!d) return ["no delivery.json yet: ask the user how and when (see the skill)"];
  if (!METHODS.includes(d.notify)) problems.push(`delivery.notify must be one of ${METHODS.join(", ")}`);
  if (d.notify !== "none" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time || "")) problems.push(`delivery.time must look like "07:00"`);
  if (d.notify === "phone-ntfy" && !/^receipts-[A-Za-z0-9]{16,}$/.test(d.ntfy_topic || "")) problems.push(`phone-ntfy needs a private ntfy_topic like "receipts-" + 16+ random letters/digits`);
  return problems;
}

if (process.argv[1] && process.argv[1].endsWith("notify.mjs")) {
  const dir = process.argv[2], dry = process.argv.includes("--dry-run");
  if (!dir || !fs.existsSync(path.join(dir, "digest.md"))) { console.error("REFUSED: no digest.md in that folder; build the digest first"); process.exit(1); }
  const df = path.join(HOME, "delivery.json");
  const wl = { delivery: fs.existsSync(df) ? JSON.parse(fs.readFileSync(df, "utf8")) : undefined };
  // --try <method> [--topic receipts-xxx]: one test send during setup, before anything is saved
  const tryAt = process.argv.indexOf("--try"), topicAt = process.argv.indexOf("--topic");
  if (tryAt > 0) wl.delivery = { time: "07:00", notify: process.argv[tryAt + 1], ntfy_topic: topicAt > 0 ? process.argv[topicAt + 1] : (wl.delivery || {}).ntfy_topic };
  const problems = checkDelivery(wl.delivery);
  if (problems.length) { console.error("REFUSED:\n- " + problems.join("\n- ")); process.exit(1); }
  const t = notifyText(fs.readFileSync(path.join(dir, "digest.md"), "utf8"));
  const how = wl.delivery.notify;
  if (dry) { console.log(JSON.stringify({ how, ...t }, null, 2)); process.exit(0); }
  if (how === "none") console.log("notify: none (user chose no notification)");
  else if (how === "computer") {
    if (process.platform === "darwin") {
      const q = s => JSON.stringify(s); // AppleScript string literal
      execFileSync("osascript", ["-e", `display notification ${q(t.short)} with title ${q(t.title)} sound name "default"`]);
    } else if (process.platform === "linux") execFileSync("notify-send", [t.title, t.short]);
    else { console.error("computer notifications are not supported on this system yet; choose phone-ntfy"); process.exit(1); }
    console.log("notify: sent to this computer");
  } else if (how === "phone-ntfy") {
    const res = await fetch(`https://ntfy.sh/${wl.delivery.ntfy_topic}`, { method: "POST", body: t.long, headers: { Title: t.title } });
    if (!res.ok) { console.error(`ntfy failed: HTTP ${res.status}`); process.exit(1); }
    console.log("notify: sent to phone (ntfy)");
  } else if (how === "phone-claude") {
    fs.writeFileSync(path.join(dir, "push.txt"), `${t.title}: ${t.short}`.slice(0, 200) + "\n");
    console.log("USE_PUSH_TOOL " + path.join(dir, "push.txt"));
  }
}
