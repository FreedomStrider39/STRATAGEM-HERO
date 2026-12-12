import { readFile, readdir, stat, unlink } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
// Collect every asset path referenced anywhere in src/.
async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else out.push(p);
  }
  return out;
}

const srcFiles = (await walk(path.join(root, "src"))).filter((f) => /\.(ts|tsx)$/.test(f));
const referenced = new Set();
for (const f of srcFiles) {
  const text = await readFile(f, "utf8");
  for (const m of text.matchAll(/["'](@\/|\.\.\/)([^"']*assets\/icons\/[^"']+)["']/g)) {
    referenced.add(path.normalize(m[2]));
  }
  for (const m of text.matchAll(/icons\/([a-z0-9_\-/]+\.(?:svg|png))/gi)) {
    referenced.add(path.normalize(`assets/icons/${m[1]}`));
  }
}

const iconRoot = path.join(root, "src", "assets", "icons");
const all = (await walk(iconRoot)).filter((f) => /\.(svg|png)$/i.test(f));
const unused = [];
for (const f of all) {
  const rel = path.relative(path.join(root, "src"), f).split(path.sep).join("/");
  const hit = [...referenced].some((r) => r.split(path.sep).join("/").endsWith(rel.replace("assets/icons/", "icons/")));
  if (!hit) unused.push(rel);
}

console.log("total icon files:", all.length);
console.log("referenced:", all.length - unused.length);
console.log("unused:", unused.length);
console.log(unused.join("\n"));

if (process.argv.includes("--delete")) {
  for (const rel of unused) await unlink(path.join(root, "src", rel));
  console.log(`\nDeleted ${unused.length} unused files.`);
}
