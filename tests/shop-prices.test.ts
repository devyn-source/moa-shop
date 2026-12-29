import { afterEach, expect, it, vi } from "vitest";
import { isLaunchSlug, LAUNCH_STYLES } from "@/lib/launch";
import { seedProducts } from "@/lib/seed";
import { calculateOrderPrice, round2 } from "@/lib/pricing";
import { collectionCards, entryPrice } from "@/lib/style-cards";
import { needsRepricing, shopOrder, RUNS, offerTiers, shopOffer, customerProduct, requestedQuantity, volumeUnit } from "@/lib/shop-offers";

afterEach(() => vi.unstubAllEnvs());

it.each(["0", "1"])("lists the same nine priced styles in public mode with sandbox=%s", sandbox => {
  vi.stubEnv("EXPRESS_SANDBOX", sandbox);
  vi.stubEnv("EXPRESS_CHECKOUT", "1");
  const cards = collectionCards(seedProducts.map(shopOffer), {});
  expect(cards.map(c => c.slug)).toEqual(shopOrder);
  expect(cards.map(c => c.tiers?.[0].perUnitUsd)).toEqual([42,42,90,96,110,135,150,32,34]);
  expect(cards.filter(c => c.preview).map(c => c.slug)).toEqual(["quarter-zip", "hooded-petrol-jacket"]);
  expect(cards.filter(c => !c.preview)).toHaveLength(7);
  expect(["five-panel-snapback", "dad-hat", "hooded-petrol-jacket", "quarter-zip"].some(isLaunchSlug)).toBe(false);
});

it.each(shopOrder)("keeps every additional piece positive at every count for %s", slug => {
  const tiers = offerTiers(slug)!;
  expect(tiers.map(t => t.minQty)).toEqual(RUNS);
  for (let n = 51; n <= 1001; n++) {
    const prev = volumeUnit(tiers, n-1), next = volumeUnit(tiers, n);
    if (!(next <= prev && round2(n*next) > round2((n-1)*prev))) throw new Error(slug + " at " + n);
  }
  for (const t of tiers) expect(volumeUnit(tiers, t.minQty)).toBe(t.perUnitUsd);
  expect(volumeUnit(tiers, 3000)).toBe(tiers[4].perUnitUsd);
});

it.each(LAUNCH_STYLES)("keeps the customer price and the server amount in sync for %s", slug => {
  const original = seedProducts.find(p => p.slug === slug)!;
  const saved = structuredClone(original);
  const p = shopOffer(original);
  expect(shopOffer(p)).toEqual(p);
  expect(original).toEqual(saved);
  expect(customerProduct(p)).not.toHaveProperty("vendorUnitCostUsd");
  expect(customerProduct(p)).not.toHaveProperty("defaultVendorId");
  const standard = p.decorations.find(d => d.isAvailable && d.perUnitAdderUsd === 0)!;
  expect(entryPrice(p)).toBe(p.priceTiers[0].perUnitUsd);
  for (const quantity of [...RUNS, 72, 124, 499, 739, 1333]) {
    const unit = volumeUnit(p.priceTiers,quantity);
    const price = calculateOrderPrice(p,quantity,[standard.id],{placementCount:1});
    expect(price.totalUsd).toBe(round2(quantity * unit));
    expect(price.tier.minQty).toBeLessThanOrEqual(quantity);
    expect(price.tier.maxQty ?? Infinity).toBeGreaterThanOrEqual(quantity);
  }
});

it("includes the first print and only adds selected upgrades once", () => {
  const tee = shopOffer(seedProducts.find(p => p.slug === "heavyweight-tee")!);
  const priced = calculateOrderPrice(tee,75,["embroidery"],{placementCount:2, wovenLabel:true});
  expect(priced.perUnitUsd).toBe(41);
  expect(priced.totalUsd).toBe((41 + 3.5 + 2.5 + 2) * 75);
});

it("accepts bounded whole quantities only", () => {
  expect(requestedQuantity("125")).toBe(125);
  for (const bad of [null, ["125"], "49", "51.9", "100001", "1e2", "-75", "Infinity"]) {
    expect(requestedQuantity(bad)).toBeUndefined();
  }
});

it("charges a consistent upgrade for rubber appliqué, including on embroidered styles", () => {
  for (const slug of LAUNCH_STYLES) {
    const product = shopOffer(seedProducts.find(p => p.slug === slug)!);
    expect(product.decorations.filter(d => d.perUnitAdderUsd === 0)).toHaveLength(1);
    const badge = product.decorations.find(d => d.id === "rubber_applique");
    if (badge) expect(badge.perUnitAdderUsd).toBe(2.5);
  }
});

it("keeps saved prices out of a quote when a style changed or left the shop", () => {
  const line = { slug: "heavyweight-tee", quantity: 75, perUnitUsd: 41 };
  expect(needsRepricing(line)).toBe(false);
  expect(needsRepricing({ ...line, perUnitUsd: 44 })).toBe(true);
  expect(needsRepricing({ ...line, slug: "dad-hat" })).toBe(true);
});
