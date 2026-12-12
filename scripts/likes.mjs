// What the user likes and doesn't like in their news, in their own words. Saved in ~/.my-personal-newslist/likes.json
// (private, never in git) and printed at the top of each day's stories.txt, so the lines follow it.
// Notes only change which stories get a line and how much room an item gets. They never change the rules:
// numbers and names are still checked by code, and there is never advice.
// Usage:
//   node scripts/likes.mjs add <item id | all> <like | dislike> "<what, in plain words>"
//   node scripts/likes.mjs list
//   node scripts/likes.mjs remove <number>
//   node scripts/likes.mjs length <1-5>      at most this many lines per item (the build enforces it)
//   node scripts/likes.mjs detail <simple | detailed>   simple (default): at most 3 plain lines per item, price only;
//                                            detailed: up to 5 lines, numbers and the full price line
import fs from "node:fs";
import path from "node:path";
import { HOME, loadWatchlist } from "./watchlist.mjs";

export const LIKES = path.join(HOME, "likes.json");
export const MAX_NOTES = 40, MAX_TEXT = 200;
export const SIMPLE_LINES = 3, DETAILED_LINES = 5;
// pure: lines allowed per item: the mode's cap, lowered by the user's length setting
export const maxLinesFor = likes => Math.min(likes.detail === "detailed" ? DETAILED_LINES : SIMPLE_LINES, likes.max_lines || DETAILED_LINES);

export function loadLikes(file = LIKES) {
  try { const l = JSON.parse(fs.readFileSync(file, "utf8")); return Array.isArray(l.notes) ? l : { ...l, notes: [] }; } catch { return { notes: [] }; }
}

// pure: add a note, or say why not
export function addNote(likes, ids, item, kind, text, today) {
  text = String(text || "").replace(/\s+/g, " ").trim();
  if (item !== "all" && !ids.includes(item)) return { error: `unknown item "${item}"; use one of: all, ${ids.join(", ")}` };
  if (!["like", "dislike"].includes(kind)) return { error: `kind must be like or dislike` };
  if (!text) return { error: "the note is empty" };
  if (text.length > MAX_TEXT) return { error: `keep it under ${MAX_TEXT} characters` };
  if (likes.notes.some(n => n.item === item && n.kind === kind && n.text.toLowerCase() === text.toLowerCase())) return { likes };
  if (likes.notes.length >= MAX_NOTES) return { error: `already ${MAX_NOTES} notes; remove some first (list, then remove <number>)` };
  return { likes: { ...likes, notes: [...likes.notes, { item, kind, text, added: today }] } };
}

// pure: the block at the top of stories.txt (empty when there are no notes)
export function likesText(likes, items) {
  const name = id => id === "all" ? "Everything" : (items.find(i => i.id === id) || {}).name;
  const notes = likes.notes.filter(n => name(n.item)); // notes for items no longer followed are left out
  const n = maxLinesFor(likes);
  const len = likes.detail === "detailed"
    ? `- Detail: DETAILED. Up to ${n} line${n > 1 ? "s" : ""} per item; numbers, data and who said what are welcome.\n`
    : `- Detail: SIMPLE. At most ${n} line${n > 1 ? "s" : ""} per item (the build refuses more); see the skill's simple rules.\n`;
  return "WHAT THE USER LIKES (their own words; choose and order stories by this, never break the rules for it)\n" + len +
    notes.map(n => `- ${name(n.item)}: ${n.kind === "like" ? "likes" : "doesn't want"} ${n.text}`).join("\n") + (notes.length ? "\n" : "") + "\n";
}

if (process.argv[1] && process.argv[1].endsWith("likes.mjs")) {
  const [cmd, a, b, c] = process.argv.slice(2);
  const likes = loadLikes();
  const show = l => l.notes.length ? l.notes.forEach((n, k) => console.log(`${k + 1}. ${n.item}: ${n.kind} ${n.text} (${n.added})`)) : console.log("No notes yet.");
  if (cmd === "list") show(likes);
  else if (cmd === "add") {
    const ids = loadWatchlist().items.map(i => i.id);
    const r = addNote(likes, ids, a, b, c, new Date().toISOString().slice(0, 10));
    if (r.error) { console.error("REFUSED: " + r.error); process.exit(1); }
    fs.mkdirSync(HOME, { recursive: true });
    fs.writeFileSync(LIKES, JSON.stringify(r.likes, null, 2) + "\n");
    show(r.likes);
  } else if (cmd === "remove") {
    const k = Number(a) - 1;
    if (!Number.isInteger(k) || !likes.notes[k]) { console.error(`REFUSED: no note number ${a}`); process.exit(1); }
    likes.notes.splice(k, 1);
    fs.writeFileSync(LIKES, JSON.stringify(likes, null, 2) + "\n");
    show(likes);
  } else if (cmd === "detail") {
    if (!["simple", "detailed"].includes(a)) { console.error("REFUSED: detail must be simple or detailed"); process.exit(1); }
    const l = { ...likes }; if (a === "simple") delete l.detail; else l.detail = a;
    fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(LIKES, JSON.stringify(l, null, 2) + "\n");
    console.log(a === "simple" ? "simple news from now on (default)" : "detailed news from now on");
  } else if (cmd === "length") {
    const n = Number(a);
    if (!Number.isInteger(n) || n < 1 || n > 5) { console.error("REFUSED: length must be 1 to 5 lines per item"); process.exit(1); }
    const l = { ...likes }; if (n === 5) delete l.max_lines; else l.max_lines = n;
    fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(LIKES, JSON.stringify(l, null, 2) + "\n");
    console.log(`at most ${n} line${n > 1 ? "s" : ""} per item from now on`);
  } else { console.error('usage: node scripts/likes.mjs add <item id | all> <like | dislike> "<text>" | list | remove <number> | length <1-5> | detail <simple | detailed>'); process.exit(1); }
}
