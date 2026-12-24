// Turns a paid order line (or a sample for a style) into its MOA tech pack.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { scaleVector } from "./art";
import sharp from "sharp";
import type { ArtworkPlacement, CatalogProduct, ShopOrder } from "../types";
import { getCatalogSpec } from "../garment-spec-store";
import { isPassportLocked, reviewBurden, workJacketReview } from "../garment-spec";
import { getProductById, getProductBySlug } from "../store";
import { routeFactory } from "../factory-routing";
import { trackJacketConflict, workJacketConflict } from "../print-area";
import { presetsFor } from "../presets";
import { drawTechPack, type PackGraphic } from "./pdf";
import { plateFor, renderMockup } from "./mockup";
import studioSamples from "./studio-samples.generated.json";

export type PackFile = { placement?: number; fileName: string; pdf: Uint8Array };
export type TechPack = { artworks: PackFile[]; blockers: string[]; pdf: Uint8Array; fileName: string; locked: boolean; toConfirm: number };
const STORAGE = new URL(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://invalid.local").origin;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
const MAX = 25 * 1024 * 1024;

// Only files in our own storage are fetched: an order can never point this at another host.
async function load(url?: string): Promise<Buffer | null> {
  if (!url) return null;
  const u = new URL(url);
  if (u.origin !== STORAGE || !u.pathname.startsWith("/storage/v1/object/")) return null;
  const r = await fetch(u, { signal: AbortSignal.timeout(20000), redirect: "error" });
  if (!r.ok) throw new Error(`Artwork file could not be read (${r.status})`);
  const b = Buffer.from(await r.arrayBuffer());
  if (b.length > MAX) throw new Error("Artwork file is too large");
  return b;
}
async function asFile(b: Buffer | null): Promise<PackGraphic["file"]> {
  if (!b) return null;
  if (b.toString("ascii", 0, 5) === "%PDF-") return { bytes: b, type: "pdf" };
  const { format, orientation } = await sharp(b).metadata();
  if (format === "jpeg" && (orientation ?? 1) === 1) return { bytes: b, type: "jpg" };
  if (format === "png") return { bytes: b, type: "png" };
  return { bytes: await sharp(b).rotate().png().toBuffer(), type: "png" };
}

// Pale artwork: its visible pixels average close to white.
async function isLight(b: Buffer | null): Promise<boolean> {
  if (!b) return false;
  const { data } = await sharp(b).resize(120, 120, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let sum = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 128) { sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]; n++; }
  return n > 0 && n < data.length / 4 * 0.98 && sum / n > 200;
}

type Side = { placement: ArtworkPlacement; original: Buffer | null; preview: Buffer | null };
async function pack(product: CatalogProduct, o: { variantId: string; fabricOptionId?: string; number: string; brand: string; quantity: number; date: string; sizes?: Record<string,number>; wovenLabel?: boolean; mockupUrls?: ShopOrder["mockupUrls"]; sample?: Partial<Record<"front" | "back", string>> }, sides: Side[]): Promise<TechPack> {
  const spec = await getCatalogSpec(product.slug), plate = plateFor(product.slug);
  if (!spec || !plate) throw new Error("This style has no specification yet");
  const variant = product.variants.find(v => v.id === o.variantId);
  if (!variant) throw Error("The ordered colour is unavailable");
  const fabric = product.fabricOptions?.find(f => f.id === o.fabricOptionId) ?? null;
  const blockers: string[] = [], artworks: PackFile[] = [];
  if (!isPassportLocked(spec)) blockers.push("Style measurements, construction or materials need approval");
  if (product.slug === "work-jacket") blockers.push(...workJacketReview(spec));
  if (!variant.colorTcx || /TBC|TBD/.test(variant.colorTcx)) blockers.push("Confirm garment Pantone");
  if (product.fabricOptions?.length && !fabric) blockers.push("Confirm fabric");
  if (!sides.length) blockers.push("Missing artwork");
  if (o.wovenLabel) blockers.push("Confirm woven label artwork and placement");
  if (!routeFactory(product.slug,o.quantity)) blockers.push("Confirm factory");
  const run = Object.entries(o.sizes ?? {}).filter(([,n])=>n>0);
  if (run.reduce((n,[,v])=>n+v,0)!==o.quantity || run.some(([k,v])=>!Number.isInteger(v) || !product.sizes.includes(k) || spec.sizeChart.poms.some(p=>!Number.isFinite(p.bySize[k]))))
    blockers.push("Confirm order size run and grading");
  const graphics: PackGraphic[] = [];
  for (const { placement: p, original, preview } of sides) {
    const s = p.spec3d; if (!s) throw new Error(`${p.zoneLabel || "A placement"} has no saved measurements`);
    const file = await asFile(original), raster = preview ?? (file && file.type !== "pdf" ? file.bytes : null);
    const label = p.zoneLabel || p.zoneId;
    if (!p.pantones?.length) blockers.push(label + " needs Pantones");
    if (!p.method || ![s.widthIn,s.heightIn,s.fromCenterIn,s.belowHpsIn].every(Number.isFinite)) blockers.push(label + " needs a measured placement");
    if (product.slug === "work-jacket" && p.view === "front") {
      const conflict = workJacketConflict(s.fromCenterIn, s.belowHpsIn, s.widthIn, s.heightIn, .75);
      if (conflict) blockers.push(label + " / " + conflict);
    }
    if (product.slug === "track-jacket") {
      const conflict = trackJacketConflict(p.view, s.fromCenterIn, s.belowHpsIn, s.widthIn, s.heightIn, .75);
      if (conflict) blockers.push(label + " / " + conflict);
    }
    let vector = false;
    try {
      if (!original || file?.type !== "pdf") throw Error("Supply outlined vector artwork");
      const pdf = await scaleVector(original, s.widthIn, s.heightIn);
      artworks.push({ placement:graphics.length, fileName: `${o.number}-${p.view}-${graphics.length+1}.pdf`, pdf });
      vector = true;
    } catch (error) {
      blockers.push(label + " / " + (error instanceof Error ? error.message : "Check vector source"));
    }
    graphics.push({ vector, name: p.zoneLabel || p.zoneId, view: p.view, method: p.method || "TBC", colours: p.pantones?.length ? p.pantones.map((x) => x.code).join(", ") : "Confirm Pantones", fileName: p.artworkFileName || "artwork", widthIn: s.widthIn, heightIn: s.heightIn, belowHpsIn: s.belowHpsIn, fromCenterIn: s.fromCenterIn, rotDeg: p.art?.r, file: vector || file?.type !== "pdf" ? file : await asFile(preview), light: await isLight(raster) });
  }
  const draw = (v: "front" | "back") => renderMockup(product.slug, v, variant.colorHex);
  const [blankFront, blankBack] = await Promise.all([draw("front"), draw("back")]);
  if (!blankFront || (plate.views?.back && !blankBack)) blockers.push("Missing 3D colour reference");
  // A decorated side needs the buyer's actual proof. A missing or incompatible
  // view blocks release. Only internal samples may use the studio logo renders.
  const decorated = async (side: "front" | "back", blank: typeof blankFront) => {
    if (!sides.some(s => s.placement.view === side)) return blank;
    if (!blank) { blockers.push("Missing print calibration / " + side); return null; }
    const sample = o.sample?.[side];
    const bytes = sample ? await readFile(path.join(process.cwd(),"public/plates",product.slug,sample)) : await load(o.mockupUrls?.[side]);
    if (!bytes) {
      blockers.push("Missing reviewed 3D view / " + side);
      return blank;
    }
    const image = sharp(bytes);
    const meta = await image.metadata();
    const width = sample ? 1200 : 1600;
    if (meta.width !== width || meta.height !== width * 1.25) {
      blockers.push("Refresh the 3D proof / " + side);
      return blank;
    }
    const jpg = await image.flatten({background:"#ffffff"}).jpeg({quality:95,chromaSubsampling:"4:4:4"}).toBuffer();
    return { ...blank, jpg };
  };
  const [front, back] = await Promise.all([decorated("front", blankFront), decorated("back", blankBack)]);
  const locked = !blockers.length, burden = reviewBurden(spec), sizes = product.sizes ?? [];
  // the chart lists only the sizes the shop sells
  const sold = new Set(sizes), poms = spec.sizeChart.poms.map((q) => ({ ...q, bySize: Object.fromEntries(Object.entries(q.bySize).filter(([z]) => sold.has(z))) }));
  const pdf = await drawTechPack({
    covers: {},
    wovenLabel:o.wovenLabel, sizeRun: o.sizes ? [o.quantity + " PCS", ...sizes.filter(k=>o.sizes![k]>0).map(k=>k+" "+o.sizes![k])].join("    /    ") : "SAMPLE",
    spec: { ...spec, sizeChart: { ...spec.sizeChart, poms } }, sizeRange: sizes.length > 1 ? `${sizes[0]} - ${sizes[sizes.length - 1]}` : "ONE SIZE", date: o.date,
    vendor: routeFactory(product.slug, o.quantity)?.factory.short ?? "TBC", projectNumber: o.number, brand: o.brand, stage: locked ? "BULK" : "DRAFT",
    colour: { name: variant.colorLabel, tcx: variant.colorTcx ?? "", hex: variant.colorHex }, fabric,
    mockups: { ...(front ? { front } : {}), ...(back ? { back } : {}) }, blanks: { ...(blankFront ? { front: blankFront } : {}), ...(blankBack ? { back: blankBack } : {}) }, graphics,
  });
  return { artworks, blockers, pdf, fileName: `MOA Tech Pack - ${spec.styleName} - ${o.number}.pdf`.replace(/[^\w .-]/g, ""), locked, toConfirm: burden.assumed + burden.questions + blockers.length };
}

export async function techPackForOrder(order: ShopOrder): Promise<TechPack> {
  const product = await getProductById(order.productId);
  if (!product) throw new Error("Style not found");
  const list = order.artworkPlacements?.length ? order.artworkPlacements : order.artworkPlacement ? [order.artworkPlacement] : [];
  const sides = await Promise.all(list.map(async (placement, i) => {
    const [original, preview] = await Promise.all([load(placement.artworkFileUrl ?? (i === 0 ? order.artworkFileUrl : undefined)), load(placement.artworkPreviewUrl)]);
    return { placement, original, preview };
  }));
  return pack(product, { variantId: order.variantId, fabricOptionId: order.fabricOptionId, number: order.orderNumber, brand: order.companyName, quantity: order.quantity, sizes:order.sizeBreakdown, wovenLabel:order.wovenLabel, mockupUrls:order.mockupUrls, date: new Date(order.createdAt).toLocaleDateString("en-CA",{timeZone:"America/Los_Angeles"}) }, sides);
}

// A blank-order example of a style's pack, with the MOA logo in its standard placements.
export async function sampleTechPack(slug: string, colour?: string): Promise<TechPack> {
  const product = await getProductBySlug(slug);
  if (!product) throw new Error("Style not found");
  const logo = await readFile(path.join(process.cwd(), "public/brand/logos/moa-logo.png")), meta = await sharp(logo).metadata();
  const presets = presetsFor(slug, product.category);
  const sample = studioSamples[slug as keyof typeof studioSamples];
  if (!sample) throw Error("Render the 3D sample first");
  const picks = sample.presets.map(p => {
    const current = presets.find(x => x.id === p.id);
    if (!current || current.view !== p.view || current.widthIn !== p.widthIn || current.belowHpsIn !== p.belowHpsIn || current.fromCfIn !== p.fromCfIn)
      throw Error("Refresh the 3D samples for the current placement");
    return current;
  });
  const method = product.decorations.find(d => d.id === sample.method && d.isAvailable !== false)?.label;
  if (!method) throw Error("Refresh the 3D samples for the current decoration");
  const sides = picks.map((p) => ({ original: logo, preview: logo, placement: { view: p.view, zoneId: p.zoneId, zoneLabel: p.label, box: { x: 0, y: 0, w: 1, h: 1 }, art: { ox: 0, oy: 0, sx: 1, sy: 1 }, method, artworkFileName: "moa-logo.png",
    spec3d: { widthIn: p.widthIn, heightIn: (p.widthIn * meta.height!) / meta.width!, belowHpsIn: p.belowHpsIn, fromCenterIn: p.view === "front" ? p.fromCfIn : -p.fromCfIn, horizontal: "" } } as ArtworkPlacement }));
  const variant = product.variants.find((v) => v.colorLabel === colour) ?? product.variants[0];
  const files = (sample.files as Record<string,{front:string; back?:string}>)[variant.colorHex.toUpperCase()];
  if (!files) throw Error("Render the 3D sample for this colour");
  return pack(product, { variantId: variant.id, number: "SAMPLE", brand: "MOA", quantity: product.moq, date: today(), sample:files }, sides);
}
