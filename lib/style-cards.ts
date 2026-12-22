import plateIndex from "@/lib/plates.generated.json";
import type { CatalogProduct } from "@/lib/types";

// What a style shows outside its own page: cutouts on the page itself, front with the back on hover.
export type StyleCard = { slug: string; name: string; from: number; colours: { label: string; hex: string }[]; lead: number; front?: string; back?: string };
const index = plateIndex as Record<string, { card?: string; cardBack?: string; lead?: string }>;

export function styleCard(p: CatalogProduct, thumb?: string): StyleCard {
  const m = index[p.slug];
  const file = (f?: string) => (f ? `/plates/${p.slug}/${f}` : undefined);
  return {
    slug: p.slug, name: p.displayName, from: Math.min(...p.priceTiers.map((t) => t.perUnitUsd)),
    colours: p.variants.map((v) => ({ label: v.colorLabel, hex: v.colorHex })),
    lead: Math.max(0, p.variants.findIndex((v) => v.colorLabel === m?.lead)),
    front: file(m?.card) ?? thumb, back: file(m?.cardBack),
  };
}
