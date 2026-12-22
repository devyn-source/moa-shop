import { describe, expect, it, vi } from "vitest";
import { PDFDict, PDFDocument, PDFName, type PDFRawStream } from "pdf-lib";
import { writeFileSync } from "node:fs";
import { LAUNCH_STYLES } from "@/lib/launch";
import { seedProducts } from "@/lib/seed";
import specs from "@/lib/garment-specs.generated.json";
import type { GarmentPassport } from "@/lib/garment-spec";
import { isPassportLocked } from "@/lib/garment-spec";
import { routeFactory } from "@/lib/factory-routing";

vi.mock("@/lib/store", () => ({ getProductBySlug: async (s: string) => seedProducts.find((p) => p.slug === s), getProductById: async (s: string) => seedProducts.find((p) => p.id === s) }));
vi.mock("@/lib/garment-spec-store", () => ({ getCatalogSpec: async (s: string) => (specs as unknown as Record<string, GarmentPassport>)[s] }));
const { sampleTechPack, techPackForOrder } = await import("@/lib/techpack/build");
const OUT = process.env.PACK_OUT;

describe("automatic tech pack", () => {
  it.each(LAUNCH_STYLES)("draws %s", async (slug) => {
    const p = await sampleTechPack(slug);
    if (slug === "work-jacket") {
      expect(p.blockers).toContain("Confirm the left chest zip trim, dimensions and placement");
      expect(p.blockers.some(msg => msg.includes("Move the artwork"))).toBe(false);
    }
    if (OUT) writeFileSync(`${OUT}/${p.fileName}`, p.pdf);
    const pdf = await PDFDocument.load(p.pdf);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(6);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
    expect(p.locked).toBe(false); // unconfirmed specs never read as releasable
  }, 30000);
  it("has a factory for every launch style and splits hoodies by run size", () => {
    for (const s of LAUNCH_STYLES) expect(routeFactory(s, 50)).not.toBeNull();
    expect(routeFactory("heavyweight-hoodie", 99)!.factory.short).toBe("Weimi");
    expect(routeFactory("heavyweight-hoodie", 100)!.factory.short).toBe("Best Cover");
  });
  it("never fetches artwork from another host", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    const product = seedProducts.find((p) => p.slug === "heavyweight-tee")!;
    await techPackForOrder({ productId: product.id, variantId: product.variants[0].id, quantity: 50, orderNumber: "T", companyName: "Test", artworkPlacements: [{ view: "front", zoneId: "x", zoneLabel: "Chest", box: { x: 0, y: 0, w: 1, h: 1 }, art: { ox: 0, oy: 0, sx: 1, sy: 1 }, artworkFileUrl: "https://example.com/a.png", spec3d: { widthIn: 4, heightIn: 2, belowHpsIn: 7, fromCenterIn: 0, horizontal: "" } }] } as never);
    expect(f).not.toHaveBeenCalled();
  });
  it("keeps a customer's PDF artwork as vector at its printed size", async () => {
    const src = await PDFDocument.create(); src.addPage([400, 200]).drawCircle({ x: 200, y: 100, size: 90 });
    const bytes = Buffer.from(await src.save());
    vi.stubEnv("SUPABASE_URL", "https://files.example.co");
    vi.resetModules();
    const { techPackForOrder: build } = await import("@/lib/techpack/build");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(new Uint8Array(bytes)));
    const product = seedProducts.find((p) => p.slug === "heavyweight-tee")!;
    const pack = await build({ productId: product.id, variantId: product.variants[0].id, quantity: 50, orderNumber: "VECTOR", companyName: "Test", artworkPlacements: [{ view: "front", zoneId: "x", zoneLabel: "Chest", method: "Screen print", artworkFileName: "a.pdf", box: { x: 0, y: 0, w: 1, h: 1 }, art: { ox: 0, oy: 0, sx: 1, sy: 1 }, artworkFileUrl: "https://files.example.co/storage/v1/object/public/a.pdf", spec3d: { widthIn: 4, heightIn: 2, belowHpsIn: 7, fromCenterIn: 0, horizontal: "" } }] } as never);
    if (OUT) writeFileSync(`${OUT}/vector.pdf`, pack.pdf);
    const page = (await PDFDocument.load(pack.pdf)).getPage(2), objects = page.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    const kinds = objects.keys().map((k) => (objects.lookup(k) as PDFRawStream).dict.get(PDFName.of("Subtype"))?.toString());
    expect(kinds).toContain("/Form"); // an embedded page, not a picture of one
    vi.unstubAllEnvs(); vi.restoreAllMocks();
  }, 30000);
  it("keeps every launch spec unlocked until it is confirmed", () => {
    for (const s of LAUNCH_STYLES) expect(isPassportLocked((specs as unknown as Record<string, GarmentPassport>)[s])).toBe(false);
  });
});

it("uses the matching 3D colour for both jacket sides even if only one is decorated", async () => {
  const { plateFor, renderMockup } = await import("@/lib/techpack/mockup");
  const { default: sharp } = await import("sharp");
  const blanks = plateFor("work-jacket")!.studioBlanks!;
  const variants = seedProducts.find(p => p.slug === "work-jacket")!.variants;
  for (const variant of variants) {
    for (const side of ["front", "back"] as const) {
      const hex = variant.colorHex;
      const mockup = (await renderMockup("work-jacket", side, hex.toLowerCase(), false, []))!;
      const original = sharp("public/plates/work-jacket/" + blanks[hex.toUpperCase()][side]);
      const patch = { left: 450, top: 680, width: 500, height: 260 };
      const reference = await original.resize(mockup.w, mockup.h).extract(patch).removeAlpha().toBuffer();
      const output = await sharp(mockup.jpg).extract(patch).toBuffer();
      const expected = (await sharp(reference).stats()).channels;
      const actual = (await sharp(output).stats()).channels;
      for (const c of [0, 1, 2]) expect(Math.abs(actual[c].mean - expected[c].mean)).toBeLessThan(2);
    }
  }
}, 15000);
