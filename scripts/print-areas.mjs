// Run from the repo root after changing calibration or meshes:
// node --experimental-strip-types scripts/print-areas.mjs
import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";
import { buildCoverage, helperMaps2D, MM } from "../lib/plates.ts";

const manifests = JSON.parse(await readFile("lib/plates.generated.json", "utf8"));
const output = {};
for (const [slug, manifest] of Object.entries(manifests)) {
  const clearance = ["dad-hat", "rib-knit-beanie", "standard-tote"].includes(slug) ? .4 : .75;
  const views = {};
  for (const [view, cal] of Object.entries(manifest.views)) {
    const w = Math.round(cal.w / 4), h = Math.round(cal.h / 4);
    const pixels = await sharp(`public/plates/${slug}/${view}.webp`).ensureAlpha().resize(w,h).raw().toBuffer();
    const maps = helperMaps2D(new Uint8ClampedArray(pixels), w,h,.25,cal,view);
    const { inside, cell, u0, v0, cols, rows } = buildCoverage(maps.uv,maps.pieces,view === "front" ? 1 : 2,clearance * MM);
    // Each pair is a half-open interval of printable cells. Retain holes and islands.
    const runs = [];
    for (let i = 0; i < inside.length;) {
      if (!inside[i]) { i++; continue; }
      runs.push(i);
      while (inside[i]) i++;
      runs.push(i);
    }
    if (!runs.length) throw Error(`Empty print area for ${slug} ${view}`);
    views[view] = { cell, u0, v0, cols, rows, runs };
  }
  output[slug] = { version: manifest.v, clearance, views };
}
await writeFile("lib/print-areas.generated.json", JSON.stringify(output).replaceAll(',"version":',',\n"version":').replaceAll('},"','},\n"') + "\n");
