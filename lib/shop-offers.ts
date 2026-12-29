import type { CatalogProduct, PriceTier } from "./types";

// Public USD prices with one standard placement and standard US delivery.
// The two inquiry-only styles share this schedule but never enter checkout.
export const RUNS = [50, 100, 250, 500, 1000] as const;
const offers = {
  "heavyweight-tee": [42, 40, 38, 36, 34],
  "vintage-cut-tee": [42, 40, 38, 36, 34],
  "heavyweight-hoodie": [90, 84, 80, 76, 74],
  "quarter-zip": [96, 90, 86, 82, 78],
  "track-jacket": [110, 104, 98, 94, 90],
  "work-jacket": [135, 128, 120, 114, 108],
  "hooded-petrol-jacket": [150, 140, 132, 126, 120],
  "rib-knit-beanie": [32, 30, 28, 26, 24],
  "standard-tote": [34, 32, 30, 28, 26],
} satisfies Record<string, [number, number, number, number, number]>;
export const shopOrder = Object.keys(offers);
export const inquiryStyles = ["quarter-zip", "hooded-petrol-jacket"];

export function offerTiers(slug: string): PriceTier[] | undefined {
  if (!Object.hasOwn(offers, slug)) return;
  const prices = offers[slug as keyof typeof offers];
  return RUNS.map((minQty, i) => ({
    minQty, maxQty: RUNS[i+1] ? RUNS[i+1]-1 : null, perUnitUsd: prices[i],
  }));
}

// Interpolate unit cents between advertised quantities, rounding up once.
// At higher quantities hold the final price. The order total must always
// increase as pieces are added (tested for every count between anchors).
export function volumeUnit(tiers: PriceTier[], quantity: number): number {
  const i = tiers.findIndex(t => t.minQty >= quantity);
  if (i < 0) return tiers[tiers.length-1].perUnitUsd;
  if (i === 0) return tiers[0].perUnitUsd;
  const a = tiers[i-1], b = tiers[i];
  const cents = Math.round(a.perUnitUsd*100)*(b.minQty-quantity) + Math.round(b.perUnitUsd*100)*(quantity-a.minQty);
  return Math.ceil(cents/(b.minQty-a.minQty))/100;
}

// Saved cart lines are customer snapshots. Keep the design, but never
// carry an old price across to a new quote when the public offer has changed.
export function needsRepricing(item: { slug: string; quantity: number; perUnitUsd: number }) {
  const tiers = offerTiers(item.slug);
  return !tiers || item.quantity < tiers[0].minQty || item.perUnitUsd !== volumeUnit(tiers, item.quantity);
}

export function requestedQuantity(value: unknown) {
  if (typeof value !== "string" || !/^\d{2,6}$/.test(value)) return;
  const n = Number(value);
  if (n >= RUNS[0] && n <= 100000) return n;
}

// Keep the shared catalog intact. The same transformation runs when reading
// for the collection, the configurator, saved orders and server checkout.
export function shopOffer(p: CatalogProduct): CatalogProduct {
  const priceTiers = offerTiers(p.slug);
  if (!priceTiers || p.volumePricing) return p;
  const standard = p.decorations.some(d => d.id === "screen_print" && d.isAvailable !== false)
    ? "screen_print" : "embroidery";
  const included = p.decorations.find(d => d.id === standard && d.isAvailable !== false);
  if (!included || p.moq !== RUNS[0]) return p;
  // Standard embroidery is included where print isn't offered. Keep the
  // same rubber badge upgrade across styles that sell it as an option.
  return {
    ...p, priceTiers, volumePricing: true,
    decorations: p.decorations.map(d => ({
      ...d, perUnitAdderUsd: d.id === "rubber_applique" ? 2.5 :
        Math.max(0, Math.round((d.perUnitAdderUsd - included.perUnitAdderUsd) * 100) / 100),
    })),
  };
}

// A client component only needs the customer's side of the catalog.
export function customerProduct({ defaultVendorId, vendorUnitCostUsd, ...product }: CatalogProduct) {
  return product;
}
