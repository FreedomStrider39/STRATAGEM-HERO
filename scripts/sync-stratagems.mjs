/**
 * Syncs src/data/stratagems.ts + icons directly from the Helldivers wiki.
 *
 * Usage:  node scripts/sync-stratagems.mjs
 *
 * The wiki renders stratagem codes as arrow images, but the raw HTML keeps the
 * arrow file names in the <img alt="..."> text, so the full code list can be
 * parsed without a third party source.
 */
import { mkdir, writeFile, stat, readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { normalizeSvg } from "./normalize-svg.mjs";

const WIKI = "https://helldivers.wiki.gg";
const LIST_PAGE = `${WIKI}/wiki/Stratagems`;
const ROOT = path.resolve(import.meta.dirname, "..");
const ICON_DIR = path.join(ROOT, "src", "assets", "icons");
const DATA_FILE = path.join(ROOT, "src", "data", "stratagems.ts");

const SECTIONS = [
  { summary: "Orbital Strikes", category: "Orbital", folder: "orbital" },
  { summary: "Eagle Strikes", category: "Eagle", folder: "eagle" },
  { summary: "Support Weapons", category: "Support", folder: "support" },
  { summary: "Backpacks", category: "Backpack", folder: "support" },
  { summary: "Vehicles", category: "Vehicle", folder: "support" },
  { summary: "Sentries", category: "Sentry", folder: "defensive" },
  { summary: "Emplacements", category: "Emplacement", folder: "defensive" },
  { summary: "Mission Stratagems", category: "Mission", folder: "mission" },
];

// Entries on the wiki that are duplicates / not real selectable stratagems.
const SKIP = new Set(["Reinforcement Pods", "SSSD Delivery"]);

// Mission stratagems that live on their own wiki pages (mission-specific
// variants) instead of the main table. Some reuse another stratagem's code and
// icon on purpose - they are still distinct entries in game.
const EXTRAS = [
  { name: "Reinforcement Pods", page: "Reinforcement_Pods", iconFile: "Upload_Data_Stratagem_Icon_Background.svg" },
  { name: "SSSD Delivery", page: "SSSD_Delivery", iconFile: "Upload_Data_Stratagem_Icon_Background.svg" },
  { name: "Rapid Acquisition", page: "Rapid_Acquisition", iconFile: "Cargo_Container_Stratagem_Icon_Background.svg" },
  { name: "Seize Industrial Complex", page: "Seize_Industrial_Complex", iconFile: "Upload_Data_Stratagem_Icon_Background.svg" },
  { name: "Spread Democracy", page: "Spread_Democracy", iconFile: "Super_Earth_Flag_Stratagem_Icon_Background.svg" },
];

// `node scripts/sync-stratagems.mjs --force` re-downloads every icon.
const FORCE = process.argv.includes("--force");

// Force a stratagem into a category even though the wiki files it elsewhere.
const CATEGORY_OVERRIDES = { "Eagle Rearm": "Eagle" };

// Stratagems the wiki has no icon for yet -> reuse the closest art for now.
const ICON_FALLBACKS = {
  "Orbital Confetti": "orbital/orbital_confetti.png",
  "Eagle Fly By": "eagle/strafing.svg",
};

const arrowLetter = { Up: "U", Down: "D", Left: "L", Right: "R" };

const UA =
  "StratagemHeroSync/1.0 (fan project; contact: github.com/FreedomStrider39)";

async function get(url, tries = 6) {
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt) await sleep(3000 * attempt);
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (res.status !== 429) return res;
    console.warn(`  429 on ${url} (retry ${attempt + 1}/${tries})`);
  }
  return null;
}

const sanitize = (file) =>
  file
    .replace(/_Stratagem_Icon_Background\.svg$/i, "")
    .replace(/\.svg$/i, "")
    .toLowerCase()
    .replace(/[.'"]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

const identifier = (slug) => {
  const parts = slug.split("_").filter(Boolean);
  const camel = parts.map((p, i) => (i === 0 ? p : p[0].toUpperCase() + p.slice(1)));
  let id = camel.join("");
  if (/^[0-9]/.test(id)) id = "_" + id;
  return id + "Svg";
};

async function main() {
  const res = await get(LIST_PAGE);
  if (!res || !res.ok) throw new Error(`Failed to fetch wiki: ${res?.status}`);
  const html = await res.text();

  // Locate each section's <summary> and slice its chunk of HTML.
  const summaries = [...html.matchAll(/<summary>([^<]+)<\/summary>/g)].map((m) => ({
    name: m[1].trim(),
    index: m.index,
  }));

  const records = [];
  const seen = new Set();

  for (const section of SECTIONS) {
    const start = summaries.find((s) => s.name === section.summary);
    if (!start) continue;
    const next = summaries.find((s) => s.index > start.index);
    const chunk = html.slice(start.index, next ? next.index : html.length);

    for (const row of chunk.split("<tr>").slice(1)) {
      const nameMatch = row.match(/<td>\s*<a href="\/wiki\/[^"]+" title="[^"]+">([^<]+)<\/a>/);
      const arrows = [...row.matchAll(/alt="Stratagem Arrow (\w+)\.svg"/g)].map(
        (m) => arrowLetter[m[1]]
      );
      const iconMatch = row.match(/src="\/images\/([^"?]+Stratagem_Icon[^"?]+\.svg)/);
      if (!nameMatch || !arrows.length) continue;

      const name = nameMatch[1]
        .replace(/&amp;/g, "&")
        .replace(/&#39;/g, "'")
        .trim();
      if (SKIP.has(name) || seen.has(name)) continue;
      seen.add(name);

      const category = CATEGORY_OVERRIDES[name] ?? section.category;
      const folder =
        SECTIONS.find((s) => s.category === category)?.folder ?? section.folder;
      const iconFile = iconMatch ? iconMatch[1] : null;

      records.push({
        name,
        code: arrows.join(""),
        category,
        folder,
        iconFile,
        slug: iconFile ? sanitize(iconFile) : sanitize(name),
      });
    }
  }

  // Mission variants that only exist as their own wiki pages.
  for (const extra of EXTRAS) {
    if (seen.has(extra.name)) continue;
    const res = await get(`${WIKI}/wiki/${extra.page}`);
    if (!res || !res.ok) {
      console.warn(`  ! extra page ${res?.status}: ${extra.name}`);
      continue;
    }
    const page = await res.text();
    const i = page.indexOf('class="stratcode-parent"');
    const block = i < 0 ? "" : page.slice(i, page.indexOf("</div>", i));
    const arrows = [...block.matchAll(/alt="Stratagem Arrow (\w+)\.svg"/g)].map(
      (m) => arrowLetter[m[1]]
    );
    if (!arrows.length) {
      console.warn(`  ! no code for ${extra.name}`);
      continue;
    }
    seen.add(extra.name);
    records.push({
      name: extra.name,
      code: arrows.join(""),
      category: "Mission",
      folder: "mission",
      iconFile: extra.iconFile,
      slug: sanitize(extra.iconFile),
    });
    await sleep(300);
  }

  // Order sections the way the app displays them.
  const order = ["Orbital", "Eagle", "Support", "Backpack", "Vehicle", "Sentry", "Emplacement", "Mission"];
  records.sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category));
  // Download every icon that we have a wiki file for. wiki.gg rate limits
  // aggressively, so pace the requests, retry on 429, and skip existing files.
  let downloaded = 0;
  let skipped = 0;
  const doneFiles = new Set();
  for (const rec of records) {
    if (!rec.iconFile) continue;
    const dir = path.join(ICON_DIR, rec.folder);
    await mkdir(dir, { recursive: true });
    const dest = path.join(dir, `${rec.slug}.svg`);
    if (doneFiles.has(dest)) continue;
    doneFiles.add(dest);

    const existing = await stat(dest).catch(() => null);
    if (!FORCE && existing && existing.size > 100) {
      // Auto-heal legacy raw exports (embedded <style>, CorelDRAW inch sizing):
      // some renderers ignore CSS classes inside SVG images and draw them as a
      // solid black square. Normalise in place instead of skipping forever.
      const current = await readFile(dest, "utf8").catch(() => "");
      const needsFix =
        /<style[\s>]/i.test(current) ||
        /CorelDRAW/i.test(current) ||
        /\swidth="[^"]*in"/i.test(current);
      if (needsFix) {
        const fixed = normalizeSvg(current);
        if (fixed.trim() !== current.trim()) {
          await writeFile(dest, fixed, "utf8");
          downloaded++;
          console.log(`  ~ normalised ${rec.folder}/${rec.slug}.svg`);
          continue;
        }
      }
      skipped++;
      continue;
    }

    const url = `${WIKI}/images/${rec.iconFile}`;
    let svg = null;
    const r = await get(url, 5);
    if (r && r.ok) {
      const body = await r.text();
      if (body.includes("<svg")) svg = normalizeSvg(body);
      else console.warn(`  ! not an svg: ${rec.iconFile}`);
    } else if (r) {
      console.warn(`  ! icon ${r.status}: ${rec.iconFile}`);
    }

    if (svg === null) {
      console.warn(`  x could not fetch ${rec.iconFile}`);
      continue;
    }
    await writeFile(dest, svg, "utf8");
    downloaded++;
    await sleep(800);
  }

  // Build the TypeScript module. Several stratagems share one icon file, so
  // imports are deduplicated by path and every identifier is made unique.
  const usedIds = new Set();
  const idByRel = new Map();

  for (const rec of records) {
    const rel = ICON_FALLBACKS[rec.name] ?? `${rec.folder}/${rec.slug}.svg`;
    rec.rel = rel;
    if (idByRel.has(rel)) {
      rec.id = idByRel.get(rel);
      continue;
    }
    let id = identifier(rec.slug);
    if (usedIds.has(id)) id = identifier(`${rec.folder}_${rec.slug}`);
    let n = 2;
    while (usedIds.has(id)) id = identifier(rec.slug) + n++;
    usedIds.add(id);
    idByRel.set(rel, id);
    rec.id = id;
  }

  const importLines = [...idByRel.entries()]
    .map(([rel, id]) => `import ${id} from "../assets/icons/${rel}";`)
    .join("\n");

  const rows = [];
  let lastCategory = null;
  for (const rec of records) {
    if (rec.category !== lastCategory) {
      if (lastCategory !== null) rows.push("");
      rows.push(`  // --- ${rec.category.toUpperCase()} ---`);
      lastCategory = rec.category;
    }
    const seq = rec.code.split("").map((d) => `"${d}"`).join(", ");
    rows.push(
      `  { name: ${JSON.stringify(rec.name)}, sequence: [${seq}], category: "${rec.category}", iconUrl: ${rec.id} },`
    );
  }

  const content = `// AUTO-GENERATED - run \`node scripts/sync-stratagems.mjs\` to refresh.
// Source: ${LIST_PAGE}
// Codes are read from the wiki's stratagem-arrow images; icons are the wiki
// "_Stratagem_Icon_Background.svg" files.

${importLines}

export type Direction = "U" | "D" | "L" | "R";

export type StratagemCategory =
  | "Orbital"
  | "Eagle"
  | "Support"
  | "Backpack"
  | "Vehicle"
  | "Sentry"
  | "Emplacement"
  | "Mission";

export interface Stratagem {
  name: string;
  sequence: Direction[];
  category: StratagemCategory;
  iconUrl: string;
}

export const STRATAGEMS: Stratagem[] = [
${rows.join("\n")}
];

export const RANKS = [
  { minScore: 0, name: "Cadet" },
  { minScore: 250, name: "Space Cadet" },
  { minScore: 750, name: "Sergeant" },
  { minScore: 1500, name: "Master Sergeant" },
  { minScore: 3000, name: "Chief" },
  { minScore: 5000, name: "Space Chief Prime" },
  { minScore: 8000, name: "Death Captain" },
  { minScore: 12000, name: "Marshal" },
  { minScore: 18000, name: "Star Marshal" },
  { minScore: 25000, name: "Admiral" },
  { minScore: 35000, name: "Fleet Admiral" },
  { minScore: 50000, name: "Skull Admiral" },
  { minScore: 75000, name: "Commander" },
  { minScore: 100000, name: "Galactic Commander" },
  { minScore: 150000, name: "Hell Commander" },
  { minScore: 250000, name: "General" },
  { minScore: 400000, name: "Chief General" },
  { minScore: 600000, name: "Space Admiral" },
  { minScore: 1000000, name: "Super Citizen" },
  { minScore: 2000000, name: "Super Private" },
];

export const getRank = (totalScore: number) => {
  return [...RANKS].reverse().find(r => totalScore >= r.minScore)?.name || "Cadet";
};
`;

  await writeFile(DATA_FILE, content, "utf8");

  const byCat = {};
  for (const r of records) byCat[r.category] = (byCat[r.category] ?? 0) + 1;
  console.log(`Parsed ${records.length} stratagems`);
  console.log(byCat);
  console.log(`Downloaded ${downloaded} icons`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
