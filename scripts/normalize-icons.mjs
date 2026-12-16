/**
 * One-shot / maintenance script: normalises every SVG icon in place.
 * Usage: node scripts/normalize-icons.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { normalizeSvg } from "./normalize-svg.mjs";

const root = path.resolve(import.meta.dirname, "..", "src", "assets", "icons");

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const p = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(p) : [p];
  });

let changed = 0;
for (const file of walk(root).filter((f) => f.endsWith(".svg"))) {
  const current = fs.readFileSync(file, "utf8");
  const fixed = normalizeSvg(current);
  if (fixed.trim() !== current.trim()) {
    fs.writeFileSync(file, fixed, "utf8");
    changed++;
    console.log("normalised", path.relative(root, file));
  }
}
console.log(`normalised ${changed} icon(s)`);
