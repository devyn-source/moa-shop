import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { checkStudioPlacement, placementAspect, studioAreas } from "@/lib/print-area";
import printAreas from "@/lib/print-areas.generated.json";
import manifests from "@/lib/plates.generated.json";
import { buildCoverage, helperMaps2D, MM, type PlatePlacement, type PlateView } from "@/lib/plates";
import { seedProducts } from "@/lib/seed";
import { STUDIO_3D } from "@/lib/studio3d";

describe("3D editor and server print boundaries", () => {
  it("covers every studio style", () => {
    expect(Object.keys(printAreas).sort()).toEqual(Object.keys(STUDIO_3D).sort());
  });
  for (const slug of Object.keys(printAreas) as (keyof typeof printAreas)[]) {
    it("matches every cell of the checkout mask on " + slug, async () => {
      const manifest = manifests[slug], source = printAreas[slug], grids = studioAreas(source);
      expect(source.version).toBe(manifest.v);
      const product = seedProducts.find(p => p.slug === slug)!;
      const clearance = ["headwear", "bag", "accessory"].includes(product.category) ? .4 : .75;
      expect(source.clearance).toBe(clearance);
      expect(Object.keys(grids)).toEqual(Object.keys(manifest.views));
      for (const [side, cal] of Object.entries(manifest.views)) {
        const view = side as PlateView;
        const w = Math.round(cal.w/4), h = Math.round(cal.h/4);
        const pixels = await sharp("public/plates/" + slug + "/" + side + ".webp").ensureAlpha().resize(w,h).raw().toBuffer();
        const maps = helperMaps2D(new Uint8ClampedArray(pixels),w,h,.25,cal,view);
        const expected = buildCoverage(maps.uv, maps.pieces, view === "front" ? 1 : 2, clearance * MM);
        const actual = grids[view]!;
        expect(Buffer.from(actual.inside).equals(Buffer.from(expected.inside))).toBe(true);
        for (const k of ["piece","cell","u0","v0","cols","rows"] as const) expect(actual[k]).toBe(expected[k]);
      }
    });
  }
  const q: PlatePlacement = { id: "left-chest", artUrl: "test", piece: 1, fromCfIn: 5.25, widthIn: 3.5, belowHpsIn: 11.25 };
  const jacket = studioAreas(printAreas["work-jacket"]);
  it("keeps vintage prints inside the steeper set-in sleeves on both sides", () => {
    const slug = "vintage-cut-tee";
    const grid = studioAreas(printAreas[slug]);
    for (const piece of [1, 2] as const) {
      const fit = (x: number, w: number) => checkStudioPlacement(slug, grid, .75,
        { ...q, piece, fromCfIn: x, belowHpsIn: 7.5, widthIn: w }, 1);
      expect(fit(0, 12).ok).toBe(true);
      expect(fit(4, 3.5).ok).toBe(true);
      expect(fit(-6, 3.5).ok).toBe(false);
    }
  });
  it("keeps the box tee print on the torso and below the appropriate neck seam", () => {
    const tee = studioAreas(printAreas["heavyweight-tee"]);
    const fit = (x: number, y: number, w: number, back = false) =>
      checkStudioPlacement("heavyweight-tee", tee, .75, {
        ...q, piece: back ? 2 : 1, fromCfIn: x, belowHpsIn: y, widthIn: w,
      }, 1);
    expect(fit(0, 7.5, 12).ok).toBe(true);
    expect(fit(0, 4, 12, true).ok).toBe(true);
    expect(fit(0, 3.75, 3, true).ok).toBe(true);
    expect(fit(0, 3.75, 3).reason).toMatch(/collar/);
    expect(fit(0, 1, 3, true).reason).toMatch(/collar/);
    expect(fit(0, 24, 4).reason).toMatch(/hem/);
    for (const side of [-1, 1]) {
      expect(fit(side * 4, 7, 3.5).ok).toBe(true);
      expect(fit(side * 10, 8, 2).reason).toMatch(/armhole/);
      expect(fit(side * 10, 8, 2, true).reason).toMatch(/armhole/);
    }
  });
  it("keeps both nylon welts and the zip clear without losing the chest and back presets", () => {
    const areas = studioAreas(printAreas["track-jacket"]);
    const fit = (x: number, y: number, w: number, back = false) =>
      checkStudioPlacement("track-jacket", areas, .75, {
        ...q, piece: back ? 2 : 1, fromCfIn: x, belowHpsIn: y, widthIn: w,
      }, 1);
    for (const side of [-1, 1]) {
      expect(fit(4.5 * side, 7.5, 3.5).ok).toBe(true);
      expect(fit(6.5 * side, 16, 1).reason).toMatch(/hand pocket/);
      expect(fit(6.5 * side, 16, 1, true).ok).toBe(true);
      expect(fit(8.5 * side, 9, 2).reason).toMatch(/armhole/);
    }
    expect(fit(1, 8, 1).reason).toMatch(/zipper/);
    expect(fit(0, .5, 2, true).reason).toMatch(/collar/);
    expect(fit(0, 6, 11, true).ok).toBe(true);
    expect(fit(0, 21, 2, true).reason).toMatch(/hem/);
  });
  it("rejects a zipper overlap on the front only", () => {
    expect(checkStudioPlacement("work-jacket",jacket,.75,q,1).ok).toBe(true);
    expect(checkStudioPlacement("work-jacket",jacket,.75,{ ...q, fromCfIn: 0 },1).reason).toMatch(/zipper/);
    expect(checkStudioPlacement("work-jacket",jacket,.75,{ ...q, piece: 2, fromCfIn: 0 },1).ok).toBe(true);
  });
  it("offers a one-click move below the zip without rewriting saved art", () => {
    const old = { ...q, belowHpsIn: 8, fromCfIn: 4.5 };
    const fit = checkStudioPlacement("work-jacket", jacket, .75, old, 1);
    expect(fit).toMatchObject({ok:false, fitWidth:3.5, fitBelowHpsIn:11});
    expect(fit.reason).toMatch(/chest zip/);
    expect(old.belowHpsIn).toBe(8);
    expect(checkStudioPlacement("work-jacket", jacket, .75, {...old, belowHpsIn:fit.fitBelowHpsIn!}, 1).ok).toBe(true);
    expect(checkStudioPlacement("work-jacket", jacket, .75, {...old, fromCfIn:-4.5}, 1).ok).toBe(true);
    expect(checkStudioPlacement("work-jacket", jacket, .75, {...old, piece:2}, 1).ok).toBe(true);
    expect(checkStudioPlacement("work-jacket", jacket, .75, {...q, belowHpsIn:15}, 1).reason).toMatch(/hand pocket/);
  });
  it("protects the higher inner ends of both seven-inch jacket welts", () => {
    for (const side of [-1, 1]) {
      const art = { ...q, widthIn: 1, fromCfIn: 3 * side, belowHpsIn: 14.75 };
      expect(checkStudioPlacement("work-jacket", jacket, .75, art, 1).reason).toMatch(/hand pocket/);
      expect(checkStudioPlacement("work-jacket", jacket, .75, { ...art, belowHpsIn: 14.5 }, 1).ok).toBe(true);
      expect(checkStudioPlacement("work-jacket", jacket, .75, { ...art, piece: 2 }, 1).ok).toBe(true);
    }
  });
  it("offers the largest safe eighth-inch fit without moving the centre", () => {
    const result = checkStudioPlacement("work-jacket",jacket,.75,{ ...q, widthIn: 10 },1);
    expect(result.ok).toBe(false);
    expect(result.fitWidth).toBeDefined();
    expect(checkStudioPlacement("work-jacket",jacket,.75,{ ...q, widthIn: result.fitWidth! },1).ok).toBe(true);
    expect(checkStudioPlacement("work-jacket",jacket,.75,{ ...q, widthIn: result.fitWidth! + .125 },1).ok).toBe(false);
  });
  it("blocks uncalibrated sides and uses the correct artwork for each side", () => {
    expect(checkStudioPlacement("dad-hat",studioAreas(printAreas["dad-hat"]),.4,{...q,piece:2},1).ok).toBe(false);
    expect(placementAspect({...q,pixelWidth:450,pixelHeight:300},2)).toBe(1.5);
    expect(placementAspect({...q,aspect:3},2)).toBe(3);
  });
});

describe("seams inside the model silhouette", () => {
  const q: PlatePlacement = { id: "front-centre", artUrl: "test", piece: 1, fromCfIn: 0, widthIn: 3.5, belowHpsIn: 1.75 };
  it("keeps cap art on the crown without changing the uploaded placement", () => {
    const grid = studioAreas(printAreas["dad-hat"]);
    const check = checkStudioPlacement("dad-hat", grid, .4, q, 1.285);
    expect(check.reason).toMatch(/brim/);
    expect(q.widthIn).toBe(3.5);
    expect(check.fitWidth).toBe(2.625);
    expect(checkStudioPlacement("dad-hat", grid, .4, { ...q, widthIn: check.fitWidth! }, 1.285).ok).toBe(true);
  });
  it("keeps tote art off the handles and both pocket openings", () => {
    const grid = studioAreas(printAreas["standard-tote"]);
    const art = { ...q, widthIn: 10, belowHpsIn: 3 };
    const check = checkStudioPlacement("standard-tote", grid, .4, art, 1.285);
    expect(check.reason).toMatch(/handles/);
    const resized = { ...art, widthIn: check.fitWidth! };
    expect(checkStudioPlacement("standard-tote",grid,.4,resized,1.285).reason).toMatch(/pocket/);
    expect(checkStudioPlacement("standard-tote",grid,.4,{...resized, piece: 2},1.285).reason).toMatch(/pocket/);
    for (const piece of [1,2]) {
      expect(checkStudioPlacement("standard-tote",grid,.4,{...art, piece, widthIn:5.875, belowHpsIn:5.5},1.285).ok).toBe(true);
    }
    expect(checkStudioPlacement("standard-tote",grid,.4,{...resized, belowHpsIn: check.fitBelowHpsIn!},1.285).ok).toBe(true);
  });
});
