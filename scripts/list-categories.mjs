import { readFile } from "node:fs/promises";

const src = await readFile("src/data/stratagems.ts", "utf8");
const out = new Map();
for (const m of src.matchAll(/\{ name: "([^"]+)", sequence: \[([^\]]*)\], category: "([^"]+)"/g)) {
  const [, name, , cat] = m;
  if (!out.has(cat)) out.set(cat, []);
  out.get(cat).push(name);
}
const order = ["Orbital", "Eagle", "Support", "Backpack", "Vehicle", "Sentry", "Emplacement", "Mission"];
let total = 0;
for (const cat of order) {
  const names = (out.get(cat) ?? []).sort();
  total += names.length;
  console.log(`\n== ${cat} (${names.length})`);
  console.log("   " + names.join(" | "));
}
console.log(`\nTOTAL: ${total}`);
