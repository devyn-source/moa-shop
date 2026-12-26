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
    expect(readFileSync("public"+previewConfig(item).model.split("?")[0]).toString("ascii",0,4)).toBe("glTF");
    for (const c of card.colours) {
      expect(c.href).toBe("/preview/"+item.slug+"?colour="+c.hex.slice(1));
      for (const src of [c.front,c.back]) {
        const {data}=await sharp("public"+src).resize(50).extractChannel("alpha").raw().toBuffer({resolveWithObject:true});
        expect(data.filter(v=>v>128).length).toBeGreaterThan(350);
      }
    }
  }
});
