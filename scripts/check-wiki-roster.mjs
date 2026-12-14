/**
 * Read-only check: does the app contain every stratagem the wiki lists?
 * Does not download icons or modify any file.
 */
import fs from "node:fs";

const WIKI = "https://helldivers.wiki.gg";
const LIST_PAGE = `${WIKI}/wiki/Stratagems`;

const SECTIONS = [
  { summary: "Orbital Strikes", category: "Orbital" },
  { summary: "Eagle Strikes", category: "Eagle" },
  { summary: "Support Weapons", category: "Support" },
  { summary: "Backpacks", category: "Backpack" },
  { summary: "Vehicles", category: "Vehicle" },
  { summary: "Sentries", category: "Sentry" },
  { summary: "Emplacements", category: "Emplacement" },
  { summary: "Mission Stratagems", category: "Mission" },
];
const SKIP = new Set(["Reinforcement Pods", "SSSD Delivery"]);
const arrowLetter = { Up: "U", Down: "D", Left: "L", Right: "R" };
const UA = "StratagemHeroSync/1.0 (fan project; contact: github.com/FreedomStrider39)";

const get = async (url) => {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 3000 * attempt));
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.ok) return res;
    if (res.status !== 429) return res;
  }
  return null;
};

// --- app roster ---------------------------------------------------------
const dataFile = fs.readFileSync("src/data/stratagems.ts", "utf8");
const appEntries = new Map();
for (const block of dataFile.split("{ name:").slice(1)) {
  const name = block.match(/^\s*"([^"]+)"/)?.[1];
  const seqMatch = block.match(/sequence:\s*\[([^\]]*)\]/);
  if (!name || !seqMatch) continue;
  const code = [...seqMatch[1].matchAll(/"([UDLR])"/g)].map((m) => m[1]).join("");
  if (code) appEntries.set(name, code);
}

// --- wiki roster --------------------------------------------------------
const res = await get(LIST_PAGE);
if (!res) throw new Error("wiki unavailable");
const html = await res.text();

const summaries = [...html.matchAll(/<summary>([^<]+)<\/summary>/g)].map((m) => ({
  name: m[1].trim(),
  index: m.index,
}));

const wikiEntries = new Map();
for (const section of SECTIONS) {
  const start = summaries.find((s) => s.name === section.summary);
  if (!start) continue;
  const next = summaries.find((s) => s.index > start.index);
  const chunk = html.slice(start.index, next ? next.index : html.length);

  for (const row of chunk.split("<tr>").slice(1)) {
    const nameMatch = row.match(/<td>\s*<a href="\/wiki\/[^"]+" title="[^"]+">([^<]+)<\/a>/);
    const arrows = [...row.matchAll(/alt="Stratagem Arrow (\w+)\.svg"/g)].map((m) => arrowLetter[m[1]]);
    if (!nameMatch || !arrows.length) continue;

    const name = nameMatch[1].replace(/&amp;/g, "&").replace(/&#39;/g, "'").trim();
    if (SKIP.has(name) || wikiEntries.has(name)) continue;
    wikiEntries.set(name, arrows.join(""));
  }
}

// --- compare ------------------------------------------------------------
const missing = [...wikiEntries.keys()].filter((n) => !appEntries.has(n));
const extra = [...appEntries.keys()].filter((n) => !wikiEntries.has(n));
const codeMismatch = [...wikiEntries.entries()]
  .filter(([n, c]) => appEntries.has(n) && appEntries.get(n) !== c)
  .map(([n, c]) => `${n}: wiki ${c} vs app ${appEntries.get(n)}`);

console.log("app entries:", appEntries.size);
console.log("wiki entries:", wikiEntries.size);
console.log("missing from app:", missing.length ? missing : "none");
console.log("extra in app:", extra.length ? extra : "none");
console.log("code mismatches:", codeMismatch.length ? codeMismatch : "none");
