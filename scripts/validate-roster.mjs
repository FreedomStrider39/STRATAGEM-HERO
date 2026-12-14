/**
 * Validates the generated roster before anything is committed or deployed.
 * Runs in CI after sync-stratagems.mjs; exits non-zero on suspicious output so a
 * broken wiki layout can never reach the live site.
 */
import fs from "node:fs";

const FILE = "src/data/stratagems.ts";
const MIN_ENTRIES = 110;
const MAX_ARROWS = 12;
const CATEGORIES = new Set([
  "Orbital",
  "Eagle",
  "Support",
  "Backpack",
  "Vehicle",
  "Sentry",
  "Emplacement",
  "Mission",
]);

const text = fs.readFileSync(FILE, "utf8");
const errors = [];

const entries = [];
for (const block of text.split("{ name:").slice(1)) {
  const name = block.match(/^\s*"([^"]+)"/)?.[1];
  const seqMatch = block.match(/sequence:\s*\[([^\]]*)\]/);
  const category = block.match(/category:\s*"([^"]+)"/)?.[1];
  const icon = block.match(/iconUrl:\s*([A-Za-z0-9_]+)/)?.[1];
  if (!name || !seqMatch) continue;

  const arrows = [...seqMatch[1].matchAll(/"([UDLR])"/g)].map((m) => m[1]);
  entries.push({ name, arrows, category, icon });
}

if (entries.length < MIN_ENTRIES) {
  errors.push(`only ${entries.length} entries found (expected at least ${MIN_ENTRIES})`);
}

const seen = new Set();
for (const entry of entries) {
  if (!entry.name.trim()) errors.push("entry with an empty name");
  if (seen.has(entry.name)) errors.push(`duplicate name: ${entry.name}`);
  seen.add(entry.name);
  if (entry.arrows.length === 0) errors.push(`${entry.name}: empty code`);
  if (entry.arrows.length > MAX_ARROWS) errors.push(`${entry.name}: ${entry.arrows.length} arrows`);
  if (!entry.category || !CATEGORIES.has(entry.category)) {
    errors.push(`${entry.name}: bad category "${entry.category}"`);
  }
  if (!entry.icon) errors.push(`${entry.name}: missing icon reference`);
}

// Every referenced icon must exist.
const iconRefs = [...text.matchAll(/import\s+([A-Za-z0-9_]+)\s+from\s+"\.\.\/assets\/icons\/([^"]+)"/g)];
for (const [, , file] of iconRefs) {
  if (!fs.existsSync(`src/assets/icons/${file}`)) {
    errors.push(`missing icon file: ${file}`);
  }
}

console.log(`entries: ${entries.length} | icons: ${iconRefs.length}`);

if (errors.length > 0) {
  console.error("roster validation failed:");
  for (const error of errors.slice(0, 20)) console.error(" -", error);
  process.exit(1);
}

console.log("roster validation passed");
