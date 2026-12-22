import path from "node:path";
import sharp from "sharp";
import type { ArtworkPlacement, CatalogProduct, OrderInput } from "./types";
import { buildCoverage, checkPrintable, helperMaps2D, MM, type PlateManifest } from "./plates";
import plates from "./plates.generated.json";
import { presetsFor } from "./presets";
import { validMockupUrls } from "./mockup-urls";
import { PMS_PALETTE } from "./pantones";

type ArtLine = Pick<OrderInput, "artworkPlacements" | "mockupUrls" | "wovenLabel" | "fabricOptionId"> & { decorationIds: string[] };
function uploadPath(raw?: string) {
  try {
    if (!raw || raw.length > 1000) return;
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.origin !== new URL(process.env.SUPABASE_URL!).origin || u.username || u.password || !u.searchParams.get("token")) return;
    return u.pathname.match(/^\/storage\/v1\/object\/sign\/artwork\/([a-f0-9-]{36})\/([a-zA-Z0-9._-]+)$/);
  } catch { return; }
}

export async function validateArt(product: CatalogProduct, item: ArtLine) {
  const list = item.artworkPlacements;
  const plate = (plates as Record<string,PlateManifest>)[product.slug];
  if (!plate || !list?.length || list.length > 2 || new Set(list.map(p=>p.view)).size !== list.length) throw new Error("Save one design per printed side.");
  if (!validMockupUrls(item.mockupUrls, process.env.SUPABASE_URL)) throw new Error("Open the design and save the 3D preview again.");
  if (product.fabricOptions?.length && !item.fabricOptionId) throw new Error("Choose your fabric.");
  if (item.wovenLabel !== undefined && typeof item.wovenLabel !== "boolean") throw new Error("Check your woven label.");
  const method = product.decorations.find(d=>d.id === item.decorationIds[0]);
  for (const p of list) {
    const preset = presetsFor(product.slug,product.category).find(q=>q.id === p.zoneId && q.view === p.view);
    const cal = plate.views?.[p.view], s = p.spec3d;
    if (!cal || !preset || !item.mockupUrls[p.view] || !s) throw new Error("Choose a placement and save each decorated side.");
    if (item.decorationIds.length !== 1 || !method || method.label !== p.method) throw new Error("The decoration changed. Review your design again.");
    const source = uploadPath(p.artworkFileUrl), preview = uploadPath(p.artworkPreviewUrl);
    if (!source || !preview || source[1] !== preview[1] || source[2] === preview[2] || !/^mockup-preview(-2)?\.png$/.test(preview[2]) || !p.artworkFileName?.trim() || p.artworkFileName.length>300) throw new Error("Upload the original artwork again.");
    if (![s.widthIn,s.heightIn,s.belowHpsIn,s.fromCenterIn].every(Number.isFinite) || s.widthIn<=0 || s.heightIn<=0 || s.belowHpsIn<0 || p.art?.r || !p.art || !p.box || typeof s.horizontal !== "string" || s.horizontal.length>40) throw new Error("Check the artwork dimensions.");
    if (p.pantones && (!Array.isArray(p.pantones) || p.pantones.length>Math.min(12,method.maxColors ?? 12) || new Set(p.pantones.map(c=>c.code)).size!==p.pantones.length || p.pantones.some(c=>!PMS_PALETTE.some(v=>v.code===c.code && v.name===c.name && v.hex===c.hex)))) throw new Error("Check the artwork colours.");
    if (product.slug.endsWith("-jacket") && p.view==="front" && Math.abs(s.fromCenterIn) <= s.widthIn/2) throw new Error("Move the artwork clear of the zipper.");
    const clearance = ["headwear","bag","accessory"].includes(product.category) ? .4 : .75;
    const w = Math.round(cal.w/4), h = Math.round(cal.h/4);
    const pixels = await sharp(path.join(process.cwd(),"public/plates",product.slug,p.view+".webp")).ensureAlpha().resize(w,h).raw().toBuffer();
    const maps = helperMaps2D(new Uint8ClampedArray(pixels), w,h,.25,cal,p.view);
    const coverage = buildCoverage(maps.uv,maps.pieces,p.view==="front"?1:2,clearance*MM);
    const check = checkPrintable(coverage,{u0:(s.fromCenterIn-s.widthIn/2)*MM,vTop:-s.belowHpsIn*MM,w:s.widthIn*MM,h:s.heightIn*MM},clearance);
    if (!check.ok) throw new Error(check.reason);
    p.zoneLabel = preset.label;
    p.widthIn = s.widthIn; p.heightIn = s.heightIn;
  }
  return list as ArtworkPlacement[];
}
