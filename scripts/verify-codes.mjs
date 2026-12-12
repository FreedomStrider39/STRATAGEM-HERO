/** Cross-checks src/data/stratagems.ts against the wiki list AND the
 *  individual stratagem pages. Run: node scripts/verify-codes.mjs
 */
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

const UA = "StratagemHeroSync/1.0 (fan project; contact: github.com/FreedomStrider39)";
const LIST = "https://helldivers.wiki.gg/wiki/Stratagems";
const map = { Up: "U", Down: "D", Left: "L", Right: "R" };

async function get(url, tries = 6) {
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(2500 * i);
    const r = await fetch(url, { headers: { "User-Agent": UA } });
    if (r.status !== 429) return r;
  }
  return null;
}

// --- 1. what the data file says
const src = await readFile("src/data/stratagems.ts", "utf8");
const inFile = new Map();
for (const m of src.matchAll(/\{ name: ("(?:[^"\\]|\\.)*"), sequence: \[([^\]]*)\]/g)) {
  inFile.set(JSON.parse(m[1]), [...m[2].matchAll(/"([UDLR])"/g)].map((x) => x[1]).join(""));
}
console.log("data file entries:", inFile.size);

// --- 2. what the list page says
const html = await (await get(LIST)).text();
const summaries = [...html.matchAll(/<summary>([^<]+)<\/summary>/g)].map((m) => ({
  name: m[1].trim(),
  index: m.index,
}));
const inList = new Map();
for (let i = 0; i < summaries.length; i++) {
  const start = summaries[i];
  const next = summaries.find((s) => s.index > start.index);
  const chunk = html.slice(start.index, next ? next.index : html.length);
  for (const row of chunk.split("<tr>").slice(1)) {
    const name = row.match(/<td>\s*<a href="\/wiki\/[^"]+" title="[^"]+">([^<]+)<\/a>/);
    const code = [...row.matchAll(/alt="Stratagem Arrow (\w+)\.svg"/g)].map((m) => map[m[1]]).join("");
    if (name && code) inList.set(name[1].replace(/&amp;/g, "&").trim(), code);
  }
}
console.log("list page entries:", inList.size);

const diffList = [];
const EXTRAS = new Set([
  "Reinforcement Pods",
  "SSSD Delivery",
  "Rapid Acquisition",
  "Seize Industrial Complex",
  "Spread Democracy",
]);
for (const [name, code] of inFile) {
  if (EXTRAS.has(name)) continue; // own pages, not in the summary table
  if (!inList.has(name)) diffList.push(`${name}: missing from list page`);
  else if (inList.get(name) !== code) diffList.push(`${name}: file ${code} vs list ${inList.get(name)}`);
}
console.log("\n--- file vs list page ---");
console.log(diffList.length ? diffList.join("\n") : "all match");

// --- 3. spot-check individual stratagem pages
const SAMPLE = process.argv.includes("--all") ? [...inFile.keys()] : [
  "Orbital Precision Strike", "Orbital Gatling Barrage", "Orbital 120mm HE Barrage",
  "Orbital 380mm HE Barrage", "Orbital Walking Barrage", "Orbital Laser",
  "Orbital Railcannon Strike", "Orbital Napalm Barrage", "Orbital Confetti",
  "Eagle Strafing Run", "Eagle Airstrike", "Eagle 500kg Bomb", "Eagle Rearm", "Eagle Fly By",
  "MG-43 Machine Gun", "GR-8 Recoilless Rifle", "AC-8 Autocannon", "ARC-3 Arc Thrower",
  "RS-422 Railgun", "FAF-14 Spear", "RL-77 Airburst Rocket Launcher", "StA-X3 W.A.S.P. Launcher",
  "AMW-20 Apex", "CQC-20 Breaching Hammer", "PLAS-45 Epoch", "MGX-42 Bullet Storm",
  "S-11 Speargun", "CQC-9 Defoliation Tool", "EAT-411 Leveller", "EAT-700 Expendable Napalm",
  "GL-52 De-Escalator", "B/FLAM-80 Cremator", "LAS-44 Nova", "40-K Meltagun",
  "GL-28 Belt-Fed Grenade Launcher", "M-1000 Maxigun", "B/MD C4 Pack", "CQC-1 One True Flag",
  "MS-11 Solo Silo", "AX/AR-23 Guard Dog", "AX/LAS-5 Rover", "AX/TX-13 Dog Breath",
  "AX/FLAM-75 Hot Dog", "AX/ARC-3 K-9", "SH-51 Directional Shield", "B-100 Portable Hellbomb",
  "LIFT-860 Hover Pack", "LIFT-182 Warp Pack", "B-1 Supply Pack",
  "EXO-45 Patriot Exosuit", "EXO-49 Emancipator Exosuit", "EXO-51 Lumberer Exosuit",
  "EXO-55 Breakthrough Exosuit", "M-102 Gunner FRV", "M-103 Supply FRV",
  "M-104 Incinerator FRV", "TD-110 Maelstrom", "TD-220 Bastion MK XVI",
  "A/MG-43 Machine Gun Sentry", "A/AC-8 Autocannon Sentry", "A/LAS-98 Laser Sentry",
  "A/FLAM-40 Flame Sentry", "A/GM-17 Gas Mortar Sentry", "A/ARC-3 Tesla Tower",
  "E/AT-12 Anti-Tank Emplacement", "E/GL-21 Grenadier Battlement", "E/MG-101 HMG Emplacement",
  "MD-8 Gas Mines", "FX-12 Shield Generator Relay",
  "Reinforce", "Resupply", "SoS Beacon", "SEAF Artillery", "NUX-223 Hellbomb",
  "Super Earth Flag", "Upload Data", "Tectonic Drill", "Call In Super Destroyer",
  "Dark Fluid Vessel", "Aquifer Drill", "Prospecting Drill", "Seismic Probe",
  "Portable Comms Relay", "Cargo Container", "Tactical Video Camera",
];

const diffs = [];
let checked = 0;
for (const name of SAMPLE) {
  const expected = inFile.get(name);
  if (!expected) continue;
  const slug = name.replace(/ /g, "_");
  const r = await get(`https://helldivers.wiki.gg/wiki/${encodeURIComponent(slug)}`);
  if (!r || !r.ok) {
    diffs.push(`${name}: page fetch ${r?.status}`);
    continue;
  }
  const page = await r.text();
  const i = page.indexOf('class="stratcode-parent"');
  if (i < 0) {
    diffs.push(`${name}: no code block on page`);
    continue;
  }
  const block = page.slice(i, page.indexOf("</div>", i));
  const code = [...block.matchAll(/alt="Stratagem Arrow (\w+)\.svg"/g)].map((m) => map[m[1]]).join("");
  checked++;
  if (code !== expected) diffs.push(`${name}: file ${expected} vs page ${code}`);
  await sleep(500);
}

console.log(`\n--- individual pages checked: ${checked} ---`);
console.log(diffs.length ? diffs.join("\n") : "all match");
