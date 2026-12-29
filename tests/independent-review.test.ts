// Offline shop-to-engine contract checks. No network, credentials, payments or sends.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAUNCH_STYLES } from "@/lib/launch";
import { seedProducts } from "@/lib/seed";
import { calculateOrderPrice, EXTRA_PLACEMENT_ADDER_USD, WOVEN_LABEL_ADDER_USD } from "@/lib/pricing";
import { checkoutContactSchema } from "@/lib/checkout-contact";
import { validateCheckoutSelection } from "@/lib/checkout-selection";
import type { ShopOrder } from "@/lib/types";

const store = vi.hoisted(() => ({
  getCheckoutOrders: vi.fn(), markOrderPaid: vi.fn(), setOrderFulfillment: vi.fn(),
  getProductById: vi.fn(), getStripe: vi.fn(),
}));
vi.mock("@/lib/store", () => store);
vi.mock("@/lib/stripe", () => ({ getStripe: store.getStripe }));
import { checkoutTotalCents, completeExpressPayment } from "@/lib/express-payment";

const http = vi.fn();
const contact = checkoutContactSchema.parse({
  contactName: "Sample Customer", contactEmail: "buyer@example.test",
  shipToAddress: { line1: "100 Test", city: "Los Angeles", state: "CA", country: "United States", postalCode: "90012" },
});
const catalog = LAUNCH_STYLES.map(slug => seedProducts.find(p => p.slug === slug)!);

function orderLines(): ShopOrder[] {
  return catalog.map((p, i) => {
    const quantity = p.moq;
    const sizeBreakdown = Object.fromEntries(p.sizes.map((size, n) => [size, n ? 1 : quantity + 1 - p.sizes.length]));
    const decoration = p.decorations.find(d => d.isAvailable)!;
    const fabric = p.fabricOptions?.at(-1);
    const price = calculateOrderPrice(p, quantity, [decoration.id], { fabricOptionId: fabric?.id, placementCount: 1 });
    const artworkFileUrl = `https://files.example.test/${p.slug}.pdf`;
    const artworkPlacement = {
      view: "front" as const, zoneId: "front", zoneLabel: "Front", method: decoration.label, artworkFileUrl,
      box: { x: 0, y: 0, w: 1, h: 1 }, art: { ox: 0, oy: 0, sx: 1, sy: 1 },
      spec3d: { widthIn: 2, heightIn: 1, belowHpsIn: 1.25, fromCenterIn: 0, horizontal: "centred" },
    };
    return {
      ...contact, id: `line-${i}`, checkoutId: "line-0", checkoutMode: "express_sandbox",
      orderNumber: `TEST-${i}`, productId: p.id, variantId: p.variants[0].id, quantity, sizeBreakdown,
      decorationIds: [decoration.id], fabricOptionId: fabric?.id, fabricLabel: fabric?.label,
      perUnitUsd: price.perUnitUsd, decorationAdderUsd: price.decorationAdderUsd,
      subtotalUsd: price.subtotalUsd, taxUsd: 0, totalUsd: price.totalUsd,
      artworkPlacement, artworkPlacements: [artworkPlacement], artworkFileName: `${p.slug}.pdf`,
      artworkFileUrl, artworkNotes: "", paymentStatus: "unpaid", status: "awaiting_payment",
      internalNotes: "", createdAt: "", updatedAt: "", statusLog: [],
    };
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", http);
  vi.stubEnv("EXPRESS_SANDBOX", "1");
  vi.stubEnv("EXPRESS_SECRET", "offline-only");
  vi.stubEnv("MOAOS_EXPRESS_URL", "https://engine.example.test");
  store.getProductById.mockImplementation(async id => catalog.find(p => p.id === id));
  http.mockImplementation(async () => Response.json({ ok: true, paymentRecorded: true, orderNumber: "EXP-TEST" }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("independent catalog review", () => {
  it.each(LAUNCH_STYLES)("checks every tier boundary and rejects an invalid size split for %s", slug => {
    const p = catalog.find(p => p.slug === slug)!;
    const d = p.decorations.find(v => v.isAvailable)!;
    const fabric = p.fabricOptions?.at(-1);
    for (const tier of p.priceTiers) {
      for (const quantity of [tier.minQty, tier.maxQty ?? tier.minQty + 1]) {
        const price = calculateOrderPrice(p, quantity, [d.id], {
          fabricOptionId: fabric?.id, wovenLabel: true, placementCount: 2,
        });
        const expectedUnit = tier.perUnitUsd + d.perUnitAdderUsd + (fabric?.upchargeUsd ?? 0) + WOVEN_LABEL_ADDER_USD + EXTRA_PLACEMENT_ADDER_USD;
        expect(Math.round(price.totalUsd * 100)).toBe(Math.round(expectedUnit * 100) * quantity);
      }
    }
    const item = orderLines().find(line => line.productId === p.id)!;
    expect(() => validateCheckoutSelection(p, { ...item, sizeBreakdown: { [p.sizes[0]]: p.moq - 1 } })).toThrow();
    expect(() => validateCheckoutSelection(p, { ...item, sizeBreakdown: { [p.sizes[0]]: p.moq + 1, invalid: -1 } })).toThrow();
  });

  it("replays an interrupted paid cart with one unchanged reference, every launch style and exact cents", async () => {
    const lines = orderLines();
    store.getCheckoutOrders.mockImplementation(async () => structuredClone(lines));
    store.setOrderFulfillment.mockImplementation(async (id, patch) => {
      lines.find(o => o.id === id)!.fulfillment = patch;
    });
    const payment = {
      id: "sandbox_line-0", method: "sandbox" as const, amountUsd: checkoutTotalCents(lines) / 100,
      paidAt: "2026-12-21T16:00:00.000Z",
    };
    await expect(completeExpressPayment("line-0", { ...payment, amountUsd: payment.amountUsd - 0.01 })).rejects.toThrow();
    expect(store.markOrderPaid).not.toHaveBeenCalled();
    expect(http).not.toHaveBeenCalled();
    http.mockRejectedValueOnce(new Error("Dropped connection"));
    await expect(completeExpressPayment("line-0", payment)).rejects.toThrow();
    expect(store.setOrderFulfillment).not.toHaveBeenCalled();
    await expect(completeExpressPayment("line-0", payment)).resolves.toBe("EXP-TEST");
    await expect(completeExpressPayment("line-0", payment)).resolves.toBe("EXP-TEST");
    expect(store.getStripe).not.toHaveBeenCalled();
    expect(http).toHaveBeenCalledTimes(2);
    const [first, retry] = http.mock.calls.map(([, init]) => JSON.parse(init.body));
    expect(retry).toEqual(first);
    expect(retry.payment).toEqual(payment);
    expect(retry.sandbox).toBe(true);
    expect(retry.lines).toHaveLength(catalog.length);
    for (const [i, o] of lines.entries()) {
      expect(retry.lines[i]).toMatchObject({
        shopOrderId: o.id, productSlug: catalog[i].slug, qty: o.quantity,
        sizeBreakdown: o.sizeBreakdown, totalUsd: o.totalUsd,
        placements: [expect.objectContaining({ ...o.artworkPlacement!.spec3d, artworkFileUrl: o.artworkFileUrl })],
      });
    }
    // The receiving fulfillment service requires this exact code for a US address.
    expect(retry.shipTo.country).toBe("US");
  });
});
