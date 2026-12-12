// Saves the user's own choice of how and when the morning news arrives, into delivery.json (private: not in git).
// Usage: node scripts/setup_delivery.mjs <computer|phone-ntfy|phone-claude|none> [HH:MM]
// For phone-ntfy it makes a private random channel name and prints the steps for the user's phone.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { METHODS, checkDelivery } from "./notify.mjs";
import { HOME } from "./watchlist.mjs";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [method, time] = process.argv.slice(2);
if (!METHODS.includes(method)) { console.error(`usage: node scripts/setup_delivery.mjs <${METHODS.join("|")}> [HH:MM]`); process.exit(1); }
if (method === "computer" && !["darwin", "linux", "win32"].includes(process.platform)) {
  console.error("REFUSED: computer pop-ups work on Mac, Windows and Linux only. On this system choose phone-ntfy, phone-claude or none.");
  process.exit(1);
}
const f = path.join(HOME, "delivery.json");
const old = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
const d = method === "none" ? { notify: "none" } : { time: time || old.time, notify: method };
if (method === "phone-ntfy") d.ntfy_topic = old.ntfy_topic || "receipts-" + crypto.randomBytes(12).toString("hex");
const problems = checkDelivery(d);
if (problems.length) { console.error("REFUSED:\n- " + problems.join("\n- ")); process.exit(1); }
fs.mkdirSync(HOME, { recursive: true });
fs.writeFileSync(f, JSON.stringify(d, null, 2) + "\n");
console.log(`saved: ${JSON.stringify(d)}`);
if (method === "phone-ntfy") console.log(`On the phone: install the free "ntfy" app, tap +, subscribe to: ${d.ntfy_topic}
(Keep this name private: anyone who knows it can read these notifications.)`);
if (method === "phone-claude") console.log("Needs Remote Control turned on in the Claude desktop app, and the Claude app on the phone.");
