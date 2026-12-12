/** Verifies every stratagem's category against the wiki "Permit Type" field.
 *  node scripts/check-categories.mjs
 */
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

const UA = "StratagemHeroSync/1.0 (fan project; contact: github.com/FreedomStrider39)";
const GROUP = {
  Orbital: "Offensive",
  Eagle: "Offensive",
  Support: "Supply",
  Backpack: "Supply",
  Vehicle: "Supply",
  Sentry: "Defensive",
  Emplacement: "Defensive",
  Mission: "Mission",
};

const src = await readFile("src/data/stratagems.ts", "utf8");
const ours = new Map();
for (const m of src.matchAll(/\{ name: ("(?:[^"\\]|\\.)*"), sequence: \[([^\]]*)\], category: "([^"]+)"/g)) {
  ours.set(JSON.parse(m[1]), m[3]);
}

const api = "https://helldivers.wiki.gg/api.php?action=query&list=categorymembers&cmtitle=Category:Stratagems&cmlimit=500&format=json&cmnamespace=0";
const members = (await (await fetch(api)).json()).query.categorymembers.map((m) => m.title);
const ign = /(disambiguation|Equipment Traits|April Fools|^Stratagems$)/;
const pages = members.filter((n) => !ign.test(n));

const strip = (s) => s.replace(/<[^>]+>/g, " ").replace(/&#160;|&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const permits = new Map();
for (const name of pages) {
  const url = `https://helldivers.wiki.gg/wiki/${encodeURIComponent(name.replace(/ /g, "_"))}`;
  const r = await fetch(url, { headers: { "User-Agent": UA } });
  if (!r.ok) {
    permits.set(name, `FETCH ${r.status}`);
    continue;
  }
  const html = await r.text();
  const m = html.match(/Permit Type<\/div>\s*<div class="druid-data[^"]*">([\s\S]{0,900}?)<\/div>/);
  if (!m) {
    permits.set(name, "?");
    continue;
  }
  const value = strip(m[1]).split(" ")[0];
  permits.set(name, value || "?");
  await sleep(250);
}

const norm = (v) => (v === "Offense" ? "Offensive" : v);
const problems = [];
for (const [name, cat] of ours) {
  const p = permits.get(name);
  if (!p) {
    problems.push(`${name}: not on wiki category list (db=${cat})`);
    continue;
  }
  if (p.startsWith("FETCH")) {
    problems.push(`${name}: ${p}`);
    continue;
  }
  const want = GROUP[cat];
  if (norm(p) !== want) problems.push(`${name}: db=${cat} (${want}) but wiki permit=${p}`);
}

console.log(`db entries: ${ours.size} | wiki pages: ${pages.length}`);
console.log(problems.length ? problems.join("\n") : "every category matches the wiki permit type");
