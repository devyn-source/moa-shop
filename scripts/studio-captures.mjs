// Run with Node 24+, Playwright and Chrome against the local dev server.
// node scripts/studio-captures.mjs http://localhost:3040 [--samples-only]
// Both the catalogue and internal sample packs use the actual proof lens.
// This tool makes no orders and never writes a live record.
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { seedProducts } from "../lib/seed.ts";
import { presetsFor } from "../lib/presets.ts";
import sharp from "sharp";
const { chromium } = createRequire(import.meta.url)("playwright");
const host = new URL(process.argv[2]);
if (!["localhost","127.0.0.1"].includes(host.hostname)) throw Error("Use the local development server");
const path = "lib/plates.generated.json", plates = JSON.parse(readFileSync(path));
const browser = await chromium.launch({channel:"chrome",args:["--enable-gpu"]});
const context = await browser.newContext({viewport:{width:800,height:1000},deviceScaleFactor:2,reducedMotion:"reduce"});
const samples = {};
const save = (file,data) => writeFileSync(file, JSON.stringify(data,null,1)+"\n");
const hash = bytes => createHash("sha256").update(bytes).digest("hex").slice(0,10);

async function render(slug, variant, method, views) {
  const page = await context.newPage();
  const url = new URL("/lab/studio3d",host);
  url.searchParams.set("s",slug);
  url.searchParams.set("c",variant.colorHex.slice(1));
  if (/heather/i.test(variant.colorLabel)) url.searchParams.set("h","1");
  if (method) {
    url.searchParams.set("sample","1");
    url.searchParams.set("m",method);
  } else url.searchParams.set("art","0");
  const files = {};
  const plate = plates[slug];
  try {
    await page.goto(url.href);
    await page.waitForFunction(() => typeof window.captureStudio === "function");
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    for (const side of views) {
      const data = await page.evaluate(async side => {
        const image = await window.captureStudio(side);
        const reader = new FileReader();
        return new Promise((resolve,reject) => {
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.onerror = reject;
          reader.readAsDataURL(image);
        });
      }, side);
      const original = Buffer.from(data,"base64");
      const meta = await sharp(original).metadata();
      if (meta.width !== 1600 || meta.height !== 2000 || original.length < 12000) throw Error("Failed to render "+slug);
      const bytes = method ? await sharp(original).resize(1200).webp({quality:85}).toBuffer() : original;
      const card = side === "front" ? "card" : "cardBack";
      const lead = plate.lead === variant.colorLabel;
      const prefix = method ? "sample-"+side : lead ? card.toLowerCase() : "studio-"+side;
      files[side] = prefix+"-"+hash(bytes)+".webp";
      writeFileSync("public/plates/"+slug+"/"+files[side],bytes);
      if (!method && lead) plate[card] = files[side];
    }
    return files;
  } finally { await page.close(); }
}

try {
  for (const [slug,plate] of Object.entries(plates)) {
    const product = seedProducts.find(p => p.slug === slug);
    const presets = presetsFor(slug,product.category);
    const first = presets.find(p => p.view === "front"), second = presets.find(p => p.view === "back" && (p.widthIn >= 10 || slug === "standard-tote"));
    const method = product.decorations.find(d => d.isAvailable).id;
    const entry = samples[slug] = {method, presets:[first,second].filter(Boolean), files:{}};
    for (const variant of product.variants) {
      const hex = variant.colorHex.toUpperCase();
      if (!process.argv.includes("--samples-only")) {
        plate.studioBlanks[hex] = await render(slug,variant,null,["front","back"]);
      }
      entry.files[hex] = await render(slug,variant,method,entry.presets.map(p => p.view));
      console.log(slug,variant.colorLabel);
    }
  }
  save("lib/techpack/studio-samples.generated.json",samples);
  if (!process.argv.includes("--samples-only")) {
    for (const [slug,plate] of Object.entries(plates)) save("public/plates/"+slug+"/manifest.json",plate);
    save(path,plates);
  }
} finally { await browser.close(); }
