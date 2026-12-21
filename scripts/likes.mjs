// What the user likes and doesn't like in their news, in their own words. Saved in ~/.my-personal-newslist/likes.json
// (private, never in git) and printed at the top of each day's stories.txt, so the lines follow it.
// Notes only change which stories get a line and how much room an item gets. They never change the rules:
// numbers and names are still checked by code, and there is never advice.
// Usage:
//   node scripts/likes.mjs add <item id | all> <like | dislike> "<what, in plain words>"
//   node scripts/likes.mjs list
//   node scripts/likes.mjs remove <number>
//   node scripts/likes.mjs length <1-5>      at most this many lines per item (the build enforces it)
//   node scripts/likes.mjs level <1-4 | quick | normal | newspaper | deep>   how much news (default 2, normal):
//                                            1 quick: 1 line, only what moves the price or really matters
//                                            2 normal: up to 2 lines, same rule
//                                            3 newspaper: up to 3 lines, notable stories too
//                                            4 deep: up to 8 lines, figures, who said what, full price line, links
import fs from "node:fs";
import path from "node:path";
import { HOME, loadWatchlist } from "./watchlist.mjs";

export const LIKES = path.join(HOME, "likes.json");
export const MAX_NOTES = 40, MAX_TEXT = 200;
export const LEVELS = [null, { name: "QUICK", lines: 1 }, { name: "NORMAL", lines: 2 }, { name: "NEWSPAPER", lines: 3 }, { name: "DEEP", lines: 8 }];
export const DEFAULT_LEVEL = 2;
const LEVEL_WORDS = { quick: 1, normal: 2, newspaper: 3, deep: 4 };
// pure: the user's level (1-4); an older "detail": "detailed" setting counts as deep
export const levelOf = likes => likes.level >= 1 && likes.level <= 4 ? likes.level : likes.detail === "detailed" ? 4 : DEFAULT_LEVEL;
export const isDeep = likes => levelOf(likes) === 4;
// pure: lines allowed per item: the level's cap, lowered by the user's length setting
export const maxLinesFor = likes => Math.min(LEVELS[levelOf(likes)].lines, likes.max_lines || Infinity);
export const parseLevel = a => LEVEL_WORDS[String(a).toLowerCase()] || (/^[1-4]$/.test(String(a)) ? +a : null);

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
  const lv = levelOf(likes);
  const len = `- Level: ${lv} ${LEVELS[lv].name}. At most ${n} line${n > 1 ? "s" : ""} per item (the build refuses more); follow the skill's rules for this level.\n`;
  return "WHAT THE USER LIKES (their own words; choose and order stories by this, never break the rules for it)\n" + len +
    notes.map(n => `- ${name(n.item)}: ${n.kind === "like" ? "likes" : "doesn't want"} ${n.text}`).join("\n") + (notes.length ? "\n" : "") + "\n";
}

if (process.argv[1] && process.argv[1].endsWith("likes.mjs")) {
  const [cmd, a, b, c] = process.argv.slice(2);
  const likes = loadLikes();
  const show = l => {
    let names = {}; try { names = Object.fromEntries(loadWatchlist().items.map(i => [i.id, i.name])); } catch {} const lv = levelOf(l);
    console.log(`Level ${lv} (${LEVELS[lv].name.toLowerCase()}): at most ${maxLinesFor(l)} line${maxLinesFor(l) > 1 ? "s" : ""} per item.`);
    if (!l.notes.length) console.log("No notes yet.");
    l.notes.forEach((n, k) => console.log(`${k + 1}. ${n.item === "all" ? "Everything" : names[n.item] || n.item}: ${n.kind === "like" ? "likes" : "doesn't want"} ${n.text} (${n.added})`));
  };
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
  } else if (cmd === "level") {
    const lv = parseLevel(a);
    if (!lv) { console.error("REFUSED: level must be 1-4 or quick, normal, newspaper, deep"); process.exit(1); }
    const l = { ...likes }; delete l.detail; if (lv === DEFAULT_LEVEL) delete l.level; else l.level = lv;
    fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(LIKES, JSON.stringify(l, null, 2) + "\n");
    console.log(`level ${lv} (${LEVELS[lv].name.toLowerCase()}) from now on: at most ${LEVELS[lv].lines} line${lv > 1 ? "s" : ""} per item`);
  } else if (cmd === "length") {
    const n = Number(a);
    if (!Number.isInteger(n) || n < 1 || n > 5) { console.error("REFUSED: length must be 1 to 5 lines per item"); process.exit(1); }
    const l = { ...likes }; if (n === 5) delete l.max_lines; else l.max_lines = n;
    fs.mkdirSync(HOME, { recursive: true }); fs.writeFileSync(LIKES, JSON.stringify(l, null, 2) + "\n");
    console.log(`at most ${n} line${n > 1 ? "s" : ""} per item from now on`);
  } else { console.error('usage: node scripts/likes.mjs add <item id | all> <like | dislike> "<text>" | list | remove <number> | length <1-5> | level <1-4>'); process.exit(1); }
}
