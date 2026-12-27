import { afterEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { seedProducts } from "@/lib/seed";
import { developments, previewConfig } from "@/lib/development-styles";
import { collectionCards } from "@/lib/style-cards";
import { isLaunchSlug } from "@/lib/launch";

afterEach(() => vi.unstubAllEnvs());
it("keeps development styles out of checkout and the regular store", () => {
  vi.stubEnv("EXPRESS_SANDBOX","0");
  expect(collectionCards(seedProducts,{}).map(x=>x.slug)).toEqual(seedProducts.map(x=>x.slug));
  for (const item of developments) expect(isLaunchSlug(item.slug)).toBe(false);
});
it("shows the five-panel cap, hooded jacket and quarter zip in sandbox with two real views per colour", async () => {
  vi.stubEnv("EXPRESS_SANDBOX","1");
  const cards=collectionCards(seedProducts,{});
  expect(cards.some(x=>x.slug==="dad-hat")).toBe(false);
  expect(cards.filter(x=>x.preview)).toHaveLength(3);
  for (const item of developments) {
    const card=cards.find(x=>x.slug===item.slug)!;
    expect(card.preview).toBe(true);
    const model=readFileSync("public"+previewConfig(item).model.split("?")[0]);
    expect(model.toString("ascii",0,4)).toBe("glTF");
    const doc=JSON.parse(model.toString("utf8",20,20+model.readUInt32LE(12)));
    const fabric=doc.meshes[0].primitives.find((p:{material:number})=>doc.materials[p.material].name==="fabric");
    const pos=doc.accessors[fabric.attributes.POSITION];
    // Without the directional bake the sleeves and the collar lose their contact shadows.
    expect(doc.accessors[fabric.attributes._BEND]).toMatchObject({normalized:true,type:"VEC4",count:pos.count});
    expect(doc.materials.some((m:{name:string})=>m.name==="metal")).toBe(item.fabric!=="twill");
    // The camera is fit to the garment, excluding the surrounding plate
    // and the visor's contact shadow. Catch regressions in the cuts too.
    // The hooded jacket's sleeves fall in beside the chest, at nearly
    // the same pitch as the quarter zip. Keep the cap silhouette fixed.
    const ratios: Record<string,number> = {CAP101:.775, HJK101:1.137, QZP101:1.126};
    const mask=await sharp("public"+card.front).resize(512).extractChannel("alpha").raw().toBuffer();
    let x1=Infinity,x2=0,y1=Infinity,y2=0;
    mask.forEach((v,i)=>{
      if (v<=243) return;
      const x=i%512, y=Math.floor(i/512);
      x1=Math.min(x,x1); x2=Math.max(x,x2);
      y1=Math.min(y,y1); y2=Math.max(y,y2);
    });
    expect(Math.abs((y2-y1+1)/(x2-x1+1) - ratios[item.code])).toBeLessThan(.012);
    for (const c of card.colours) {
      expect(c.href).toBe("/preview/"+item.slug+"?colour="+c.hex.slice(1));
      expect(c.front).not.toBe(c.back);
      for (const src of [c.front,c.back]) {
        const {data}=await sharp("public"+src).resize(50).extractChannel("alpha").raw().toBuffer({resolveWithObject:true});
        expect(data.filter(v=>v>128).length).toBeGreaterThan(350);
        // A frame boundary must never trim the brim, sleeves or cuffs.
        const border=data.filter((_,i)=>i<50 || i>=data.length-50 || i%50===0 || i%50===49);
        expect(Math.max(...border)).toBeLessThan(60);
      }
    }
  }
});
