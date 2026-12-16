/**
 * Normalises a wiki SVG icon into the same self-contained shape as the rest of
 * the icon set: inline fills, no embedded <style> block, no XML prolog /
 * DOCTYPE / CorelDRAW metadata, and a unitless 256x256 viewBox.
 *
 * Some browsers / renderers ignore CSS classes inside SVG images, which made
 * raw CorelDRAW exports (e.g. the Meltagun icon) draw as a solid black square.
 */

export const normalizeSvg = (input) => {
  let svg = String(input);

  // Strip prolog, doctype, comments and metadata wrappers.
  svg = svg
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<metadata[\s\S]*?<\/metadata>/gi, "")
    .replace(/<metadata[^>]*\/>/gi, "");

  // Harvest `.class { declarations }` rules from any embedded <style> block.
  const classes = new Map();
  for (const styleTag of svg.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    const css = styleTag[1].replace(/<!\[CDATA\[/g, "").replace(/\]\]>/g, "");
    for (const rule of css.matchAll(/\.([A-Za-z_][\w-]*)\s*\{([^}]*)\}/g)) {
      const decls = rule[2].trim().replace(/\s+/g, " ");
      if (decls) classes.set(rule[1], decls);
    }
  }

  // Convert class="..." on every opening tag into inline style="...".
  if (classes.size > 0) {
    svg = svg.replace(/<([A-Za-z][\w:-]*)([^<>]*?)(\/?)>/g, (whole, name, attrs, selfClose) => {
      const classMatch = attrs.match(/\sclass="([^"]*)"/);
      if (!classMatch) return whole;
      const decls = classMatch[1]
        .split(/\s+/)
        .map((c) => classes.get(c))
        .filter(Boolean)
        .join("; ");
      let nextAttrs = attrs.replace(/\sclass="([^"]*)"/, "");
      if (decls) {
        if (/\sstyle="/.test(nextAttrs)) {
          nextAttrs = nextAttrs.replace(
            /\sstyle="([^"]*)"/,
            (_m, old) => ` style="${old.trim().replace(/;$/, "")}; ${decls}"`
          );
        } else {
          nextAttrs += ` style="${decls}"`;
        }
      }
      return `<${name}${nextAttrs}${selfClose}>`;
    });
  }

  // Remove style blocks, empty defs and unused namespace leftovers.
  svg = svg
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<defs>\s*<\/defs>/gi, "")
    .replace(/\sxmlns:xodm="[^"]*"/gi, "")
    .replace(/\sxmlns:xlink="[^"]*"/gi, "")
    .replace(/\sxmlns:affinity="[^"]*"/gi, "")
    .replace(/\saffinity:[\w-]+="[^"]*"/gi, "");

  // Normalise the root <svg> tag: unitless square viewBox on a 256 grid.
  const open = svg.match(/<svg\b([^>]*)>/i);
  if (open) {
    let attrs = open[1]
      .replace(/\swidth="[^"]*"/gi, "")
      .replace(/\sheight="[^"]*"/gi, "")
      .replace(/\sversion="[^"]*"/gi, "");
    const vbMatch = attrs.match(
      /\sviewBox="\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/i
    );
    const closeIdx = svg.lastIndexOf("</svg>");
    const startIdx = open.index + open[0].length;
    if (vbMatch && closeIdx > startIdx) {
      const [minX, minY, w, h] = vbMatch.slice(1).map(Number);
      let inner = svg.slice(startIdx, closeIdx);
      if (minX === 0 && minY === 0 && w === h && Math.abs(w - 256) > 0.01) {
        const scale = Number((256 / w).toFixed(6));
        inner = `<g transform="scale(${scale})">${inner}</g>`;
        attrs = attrs.replace(/\sviewBox="[^"]*"/i, ' viewBox="0 0 256 256"');
      }
      svg = `<svg${attrs}>${inner}</svg>`;
    }
  }

  return svg.trim() + "\n";
};
