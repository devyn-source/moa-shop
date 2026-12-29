import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { LAUNCH_STYLES } from "@/lib/launch";
import { seedProducts } from "@/lib/seed";
import { STUDIO_3D } from "@/lib/studio3d";
import { calculateOrderPrice } from "@/lib/pricing";
import { styleCard } from "@/lib/style-cards";
import { plateFor, renderMockup } from "@/lib/techpack/mockup";
import samples from "@/lib/techpack/studio-samples.generated.json";

describe.each([...LAUNCH_STYLES, "dad-hat"] as const)("3D catalogue / %s", slug => {
  const product = seedProducts.find(p => p.slug === slug)!;
  const plate = plateFor(slug)!;
  const style = STUDIO_3D[slug];

  it("loads packed visibility with the original print coordinates", () => {
    const glb = readFileSync("public" + style.model.split("?")[0]);
    const {meshes,accessors} = JSON.parse(glb.toString("utf8",20,20 + glb.readUInt32LE(12)));
    const cloth = meshes.flatMap((m: {primitives:unknown[]}) => m.primitives).find((p: {attributes:Record<string,number>}) => p.attributes._BEND != null);
    const a = cloth.attributes;
    for (const key of ["_BEND","COLOR_0","TEXCOORD_0","NORMAL"])
      expect(accessors[a[key]].count).toBe(accessors[a.POSITION].count);
    // The legacy buckle cap remains outside the ten-style review.
    if (slug !== "dad-hat") {
      for (const key of ["_KEY0", "_KEY1", "_SCATTER"]) {
        expect(accessors[a[key]]).toMatchObject({
          normalized: true, type: "VEC4", componentType: 5121, count: accessors[a.POSITION].count,
        });
      }
      if (slug !== "rib-knit-beanie") expect(accessors[a._GRAIN]).toMatchObject({
        normalized: true, type: "VEC2", componentType: 5123, count: accessors[a.POSITION].count,
      });
    }
    expect(new Set(style.details.map(d => d.label)).size).toBe(slug === "work-jacket" ? 5 : slug === "track-jacket" ? 4 : 3);
    if (slug === "rib-knit-beanie") {
      expect(accessors[a._RIB]).toMatchObject({
        normalized: true, type: "VEC2", componentType: 5123, count: accessors[a.POSITION].count,
      });
      expect(style.detail).toBeUndefined();
    }
    if (slug === "work-jacket") {
      const gusset = style.details.find(d => d.label === "Gusset")!;
      expect(gusset.target[2]).toBeLessThan(0);
      expect(Math.abs(gusset.az)).toBeGreaterThan(135);
    }
  });

  it("shows the designer's starting unit price at the minimum", () => {
    const card = styleCard(product);
    const prices = product.decorations.filter(d => d.isAvailable !== false).map(d =>
      calculateOrderPrice(product,product.moq,[d.id],{placementCount:1,fabricOptionId:product.fabricOptions?.[0]?.id}).totalUsd);
    expect(card.from * card.moq).toBeCloseTo(Math.min(...prices), 2);
    expect(card.colours[card.lead].front).toBe(card.front);
    expect(card.colours[card.lead].back).toBe(card.back);
  });

  it("registers each front and back to the buyer's camera", async () => {
    const card = styleCard(product);
    const sample = samples[slug];
    const files = sample.files as Record<string,Record<string,string>>;
    for (const c of card.colours) {
      expect(c.href).toBe("/p/"+slug+"?colour="+c.hex.slice(1));
      for (const side of ["front","back"] as const) {
        const file = plate.studioBlanks![c.hex][side];
        expect(c[side]).toBe("/plates/"+slug+"/"+file);
        expect(await sharp("public"+c[side]).metadata()).toMatchObject({width:1600,height:2000,format:"webp"});
        if (!plate.views?.[side]) continue;
        const lens = plate.studioViews?.[side] ?? plate.views[side];
        expect(Math.abs(lens.cfX - lens.w/2)).toBeLessThan(lens.pxPerIn*.25);
        expect(lens.pxPerIn).toBeGreaterThan(0);
        const proof = files[c.hex][side];
        expect(await sharp("public/plates/"+slug+"/"+proof).metadata()).toMatchObject({width:1200,height:1500,format:"webp"});
      }
    }
    expect(await renderMockup(slug,"front","#000001")).toBeNull();
  });
});
