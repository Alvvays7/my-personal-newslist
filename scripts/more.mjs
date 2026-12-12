// "Tell me more" about one line of the news, answered only from real headlines and checked like the news lines.
// Usage:
//   node scripts/more.mjs show <digest folder> <item id> <line number> [--search "<a few words>"]
//        -> lists the line's stories, related stories from that day's list, and (with --search) a fresh
//           Google News search of the last 3 days; saved in <folder>/more_stories.json with ids m-1, m-2...
//   (Claude writes <folder>/more_lines.json: { "lines": [ { "text": "...", "stories": ["m-1", "m-4"] } ] })
//   node scripts/more.mjs check <digest folder>
//        -> refuses numbers or names not in those headlines and advice wording; prints the answer with links
import fs from "node:fs";
import path from "node:path";
import { checkLines, nameWords } from "./digest.mjs";
import { searchQuery, parseItems } from "./news_counts.mjs";
import { newsEdition } from "./watchlist.mjs";

export const MAX_MORE_LINES = 6, MAX_RELATED = 25, MAX_SEARCH = 25;
const SKIP = new Set("the a an and or of to in on at for with from by as is are was were be its it this that after over new says said will".split(" "));
const keyWords = t => new Set(nameWords(t).filter(w => w.length > 2 && !SKIP.has(w)));

// pure: the stories for one line: its own first, then others from the same item sharing 2+ key words with them
export function relatedStories(item, line) {
  const own = line.stories.map(id => item.stories.find(s => s.id === id)).filter(Boolean);
  const keys = new Set(own.flatMap(s => [...keyWords(s.title)]));
  const others = item.stories.filter(s => !line.stories.includes(s.id))
    .map(s => ({ s, n: [...keyWords(s.title)].filter(w => keys.has(w)).length })).filter(x => x.n >= 2)
    .sort((a, b) => b.n - a.n).slice(0, MAX_RELATED).map(x => x.s);
  return [...own, ...others];
}

// pure: number the stories m-1, m-2... (repeats of the same link or headline kept once)
export function numberStories(list) {
  const seen = new Set(), out = [];
  for (const s of list) { const k = s.url + "|" + s.title.toLowerCase(); if (seen.has(k) || seen.has(s.title.toLowerCase())) continue; seen.add(k); seen.add(s.title.toLowerCase()); out.push({ ...s, id: `m-${out.length + 1}` }); }
  return out;
}

// pure: check the answer with the news-line rules (numbers and names from its own headlines, no advice, short lines)
export function checkMore(more, answer, maxLines = MAX_MORE_LINES) {
  if (!answer || !Array.isArray(answer.lines) || !answer.lines.length) return ["more_lines.json needs { \"lines\": [ ... ] } with at least one line"];
  return checkLines({ items: [{ id: "more", name: more.item_name, stories: more.stories }] }, { items: { more: answer.lines } }, maxLines);
}

async function search(words) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery(words))}+when:3d&${newsEdition()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseItems(await res.text()).slice(0, MAX_SEARCH);
}

if (process.argv[1] && process.argv[1].endsWith("more.mjs")) {
  const [cmd, dirArg, itemId, lineArg] = process.argv.slice(2);
  const dir = dirArg && path.resolve(dirArg);
  const read = f => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
  if (cmd === "show" && dir && itemId && lineArg) {
    const prep = read("stories.json"), lines = read("lines.json");
    const item = prep.items.find(i => i.id === itemId), line = ((lines.items || {})[itemId] || [])[+lineArg - 1];
    if (!item || !line) { console.error(`REFUSED: no line ${lineArg} for item "${itemId}" in ${dir}`); process.exit(1); }
    let list = relatedStories(item, line);
    const at = process.argv.indexOf("--search");
    if (at > 0 && process.argv[at + 1]) {
      try { list = [...list, ...await search(process.argv[at + 1])]; }
      catch (e) { console.error(`search failed: ${e.message} (answering from the saved stories only)`); }
    }
    const stories = numberStories(list);
    fs.writeFileSync(path.join(dir, "more_stories.json"), JSON.stringify({ item: itemId, item_name: item.name, line: line.text, stories }, null, 2) + "\n");
    console.log(`The line: ${line.text}\nStories (answer only from these; ids for more_lines.json):`);
    for (const s of stories) console.log(`[${s.id}] ${s.published.slice(0, 16).replace("T", " ")} | ${s.title} | ${s.outlet}`);
  } else if (cmd === "check" && dir) {
    const more = read("more_stories.json"), answer = read("more_lines.json");
    const problems = checkMore(more, answer);
    if (problems.length) { console.error("REFUSED:\n- " + problems.join("\n- ").replace(/\bmore line/g, "line")); process.exit(1); }
    const byId = Object.fromEntries(more.stories.map(s => [s.id, s]));
    console.log(`More on: ${more.line}`);
    for (const l of answer.lines) console.log(`- ${l.text} [${byId[l.stories[0]].outlet}](${byId[l.stories[0]].url})${l.stories.length > 1 ? ` (+${l.stories.length - 1} more)` : ""}`);
  } else { console.error('usage: node scripts/more.mjs show <folder> <item id> <line> [--search "words"] | check <folder>'); process.exit(1); }
}
