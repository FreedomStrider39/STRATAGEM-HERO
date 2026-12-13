import fs from "node:fs";
import path from "node:path";

const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (/\.(ts|tsx|css|html)$/.test(entry.name)) files.push(full);
  }
};
walk("src");
files.push("index.html");

// Mojibake sequences: UTF-8 bytes that were re-read as Windows-1252.
const replacements = [
  ["\u00e2\u20ac\u201d", "\u2014"], // "â€”" -> em dash
  ["\u00c2\u00b7", "\u00b7"],       // "Â·"  -> middle dot
  ["\u00e2\u20ac\u2122", "\u2019"], // "â€™" -> right single quote
  ["\u00e2\u20ac\u0153", "\u201c"], // "â€œ" -> left double quote
  ["\u00e2\u20ac\u009d", "\u201d"], // "â€<C1>" -> right double quote
];

let changed = 0;
for (const file of files) {
  const original = fs.readFileSync(file, "utf8");
  let text = original.replace(/^\uFEFF/, "");
  for (const [from, to] of replacements) text = text.split(from).join(to);
  if (text !== original) {
    fs.writeFileSync(file, text, "utf8");
    console.log("fixed:", file);
    changed++;
  }
}
console.log("total files fixed:", changed);
