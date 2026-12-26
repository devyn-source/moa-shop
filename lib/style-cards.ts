import { developments, previewCard } from "./development-styles";
import plateIndex from "@/lib/plates.generated.json";
import type { PlateManifest } from "@/lib/plates";
import { calculateOrderPrice } from "@/lib/pricing";
import type { CatalogProduct } from "@/lib/types";

type Sides = { front?: string; back?: string };
export type StyleCard = Sides & {
  slug: string; name: string; lead: number;
  colours: (Sides & { label: string; hex: string; href: string })[];
} & ({preview?: false; from: number; moq: number} | {preview: true});

export function collectionCards(products: CatalogProduct[], thumbs: Record<string,string>): StyleCard[] {
  const review = process.env.EXPRESS_SANDBOX === "1";
  const cards: StyleCard[] = products.filter(p=>!review || p.slug !== "dad-hat").map(p=>styleCard(p,thumbs[p.slug]));
  if (review) cards.splice(Math.min(3,cards.length),0,...developments.map(previewCard));
  return cards;
}
const index = plateIndex as Record<string, PlateManifest>;

// Match a fresh design on the product page. Use its default fabric, one
// placement and the least expensive available method at the actual minimum.
export function entryPrice(p: CatalogProduct) {
  const method = p.decorations.filter(d => d.isAvailable !== false).sort((a,b) => a.perUnitAdderUsd - b.perUnitAdderUsd)[0];
  const price = calculateOrderPrice(p, p.moq, method ? [method.id] : [], { placementCount: 1, fabricOptionId: p.fabricOptions?.[0]?.id });
  return price.perUnitUsd + price.decorationAdderUsd;
}

export function styleCard(p: CatalogProduct, thumb?: string): StyleCard & {preview?: false} {
  const m = index[p.slug];
  const file = (f?: string) => f ? `/plates/${p.slug}/${f}` : undefined;
  return {
    slug: p.slug, name: p.displayName, from: entryPrice(p), moq: p.moq,
    colours: p.variants.map(v => {
      const hex = v.colorHex.toUpperCase(), views = m?.studioBlanks?.[hex];
      return { label: v.colorLabel, hex, front: file(views?.front), back: file(views?.back),
        href: `/p/${p.slug}?colour=${hex.slice(1)}` };
    }),
    lead: Math.max(0, p.variants.findIndex(v => v.colorLabel === m?.lead)),
    front: file(m?.card) ?? thumb, back: file(m?.cardBack),
  };
}
