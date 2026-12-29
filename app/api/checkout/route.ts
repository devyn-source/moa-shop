import { oncePerCart } from "@/lib/checkout-retry";
import { validateArt } from "@/lib/checkout-art";
import { getCheckoutCatalog } from "@/lib/store";
import { checkoutContactSchema } from "@/lib/checkout-contact";
import { validMockupUrls } from "@/lib/mockup-urls";
import { NextResponse } from "next/server";
import { createOrder, getProductById } from "@/lib/store";
import { getStripe } from "@/lib/stripe";
import { assertExpressPaymentReady, beginExpressPayment } from "@/lib/express-payment";
import { expressCheckoutEnabled } from "@/lib/express-bridge";
import { generateProof } from "@/lib/proof";
import { setOrderProof, updateOrderStatus } from "@/lib/store";
import { calculateOrderPrice, getPriceTier, round2 } from "@/lib/pricing";
import { isPromoWithinWindow, PR_BOX_PROMO } from "@/lib/promo";
import { apiError } from "@/lib/errors";
import { isLaunchSlug, quoteOrdering } from "@/lib/launch";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { currentCustomerEmail } from "@/lib/order-access";
import { assertRehearsalCustomer } from "@/lib/express-payment-mode";
import { validateCheckoutSelection } from "@/lib/checkout-selection";
import type { DecorationMethod, OrderInput, ShopOrder } from "@/lib/types";

export const runtime = "nodejs";

type CartLine = {
  reviewedCents?: number;
  mockupUrls?: OrderInput["mockupUrls"];
  productId: string;
  variantId: string;
  decorationIds: string[];
  quantity: number;
  displayName: string;
  colorLabel?: string;
  decorationLabel?: string;
  artworkFileName?: string;
  artworkFileUrl?: string;
  artworkNotes?: string;
  artworkPlacement?: OrderInput["artworkPlacement"];
  artworkPlacements?: OrderInput["artworkPlacements"];
  wovenLabel?: boolean;
  fabricOptionId?: string;
  sizeBreakdown?: Record<string, number>;
  // PR Box (bundle) — present on lines that belong to a box
  bundleId?: string;
  bundleLabel?: string;
  bundleRole?: "component" | "packaging";
  perBoxQty?: number;
  printed?: boolean; // packaging: branded (printed) vs blank
};

type Body = {
  items: CartLine[];
  ipAttested?: boolean;
  contact: {
    contactName: string;
    contactEmail: string;
    contactPhone: string;
    companyName: string;
    shipToName: string;
    shipToAddress: OrderInput["shipToAddress"];
  };
};

// Collapse overlap before the asynchronous coverage checks. The persisted order
// key below is still authoritative across processes and browser retries.
const inFlight = new Set<string>();
export async function POST(request: Request) {
  let active: string | undefined;
  try {
    if (expressCheckoutEnabled() && process.env.EXPRESS_CHECKOUT_PAUSED === "1") {
      return NextResponse.json({ error: "New orders are temporarily paused. Your cart is saved. Please try again later." }, { status: 503, headers: { "Retry-After": "900" } });
    }
    if (process.env.VERCEL_ENV === "production" && quoteOrdering()) {
      return NextResponse.json({ error: "Request a quote from your cart. Card payments are currently unavailable." }, { status: 503 });
    }
    if (!(await rateLimit("checkout", clientIp(request)))) {
      return NextResponse.json({ error: "Too many checkout attempts. Please wait a few minutes." }, { status: 429 });
    }
    const { items, contact: rawContact, ipAttested } = (await request.json()) as Body;
    if (!Array.isArray(items) || !items.length) {
      return NextResponse.json({ error: "Cart is empty" }, { status: 400 });
    }
    if (items.length > 30) return NextResponse.json({ error: "Please check out with up to 30 items at a time." }, { status: 400 });
    // Artwork IP attestation — the customer must certify they hold the rights.
    if (ipAttested !== true) {
      return NextResponse.json({ error: "Please confirm you own or have the rights to use this artwork." }, { status: 400 });
    }
    const parsedContact = checkoutContactSchema.safeParse(rawContact);
    if (!parsedContact.success) {
      return NextResponse.json({ error: parsedContact.error.issues[0]?.message || "Check your contact and shipping details." }, { status: 400 });
    }
    const contact = parsedContact.data;
    const email = await currentCustomerEmail();
    if (!email) return NextResponse.json({ error: "Sign in required to order" }, { status: 401 });
    if (contact.contactEmail !== email) return NextResponse.json({ error: "Use your signed-in account email so you can review your proof and manage this order." }, { status: 400 });
    assertRehearsalCustomer(email);

    const requestKey = request.headers.get("idempotency-key");
    if (requestKey && /^[a-f0-9-]{36}$/i.test(requestKey)) {
      const ticket = email + "/" + requestKey;
      if (inFlight.has(ticket)) return NextResponse.json({error:"This order is saving. Please wait a moment."},{status:409});
      active = ticket; inFlight.add(active);
    }
    // Confirm the paid-order receiver is ready before creating a checkout.
    const express = expressCheckoutEnabled();
    const stripe = express ? null : getStripe();
    if (express) {
      try { await assertExpressPaymentReady(); }
      catch { return NextResponse.json({ error: "Card payments are temporarily unavailable. Your cart is saved. Please try again shortly." }, { status: 503 }); }
    }

    const origin = process.env.NEXT_PUBLIC_SITE_ORIGIN?.replace(/\/$/, "") || new URL(request.url).origin;
    if (express) {
      if (!["United States","USA","US"].includes(contact.shipToAddress.country)) return NextResponse.json({error:"Delivery is available in the United States."},{status:400});
      const catalog = await getCheckoutCatalog();
      const lines: {product: import("@/lib/types").CatalogProduct;input:OrderInput}[] = [];
      for (const item of items) {
        const product = catalog.find(p=>p.id===item.productId && isLaunchSlug(p.slug));
        if (!product || item.bundleId) return NextResponse.json({error:"This style is no longer available. Please check your cart."},{status:400});
        try {
          validateCheckoutSelection(product,item);
          const placements = await validateArt(product,item);
          const primary = placements[0];
          const price = calculateOrderPrice(product,item.quantity,item.decorationIds as DecorationMethod[],{placementCount:placements.length,wovenLabel:item.wovenLabel,fabricOptionId:item.fabricOptionId});
          if (!product.priceTiers.includes(price.tier) || item.quantity < price.tier.minQty || (price.tier.maxQty !== null && item.quantity > price.tier.maxQty) || !Number.isFinite(price.totalUsd) || price.totalUsd<=0 || (item.reviewedCents !== undefined && item.reviewedCents !== Math.round(price.totalUsd*100)))
            return NextResponse.json({error:"Pricing changed. Open "+product.displayName+" in your cart and review the new total."},{status:409});
          const notes = (item.artworkNotes || "").replace(/^  Art file: .*$/gm,"").trim();
          if (notes.length>2000) throw new Error("Shorten the artwork notes to 2,000 characters.");
          const input: OrderInput = { ...contact, productId: product.id, variantId: item.variantId, quantity:item.quantity,
            decorationIds:item.decorationIds as DecorationMethod[], fabricOptionId:item.fabricOptionId, wovenLabel:item.wovenLabel,
            sizeBreakdown:item.sizeBreakdown, artworkFileName:primary.artworkFileName!, artworkFileUrl:primary.artworkFileUrl,
            artworkPlacement:primary, artworkPlacements:placements, artworkNotes:notes, mockupUrls:item.mockupUrls };
          lines.push({product,input});
        } catch (e) {
          const message = e instanceof Error && !/[/\\]|TypeError|undefined|property|function/.test(e.message) ? e.message : "Open this design and check the artwork.";
          return NextResponse.json({error:product.displayName + ". " + message},{status:400});
        }
      }
      const key = request.headers.get("idempotency-key");
      if (!key || !/^[a-f0-9-]{36}$/i.test(key)) return NextResponse.json({error:"Refresh checkout and try again."},{status:400});
      const payload = JSON.stringify([key, email, lines.map(l=>l.input)]);
      return await oncePerCart(payload,email,lines.length,origin,async ids=>{
        const orders: ShopOrder[] = [];
        try {
          for (const [i,line] of lines.entries()) orders.push(await createOrder(line.input,{id:ids[i],product:line.product,paid:false}));
          // Bound concurrency so large carts do not hold thirty full-size images in memory.
          for (let i=0;i<orders.length;i+=3) {
            const batch = await Promise.allSettled(orders.slice(i,i+3).map(async order=>{
              const url = await generateProof(order,origin);
              if (!url) throw new Error("Proof unavailable");
              await setOrderProof(order.id,url); order.proofUrl=url;
            }));
            if (batch.some(r=>r.status==="rejected")) throw new Error("Proof could not be stored");
          }
          return NextResponse.json({url:await beginExpressPayment(orders,origin)});
        } catch {
          await Promise.allSettled(orders.map(o=>updateOrderStatus(o.id,"cancelled","Checkout interrupted before payment.")));
          return NextResponse.json({error:"Checkout could not start. Your cart is saved. Please retry.", resetAttempt:orders.length>0},{status:502});
        }
      });
    }

    for (const item of items) {
      if (item.mockupUrls && !validMockupUrls(item.mockupUrls, process.env.SUPABASE_URL)) {
        return NextResponse.json({ error: "A saved mockup is invalid. Open that item and save the design again." }, { status: 400 });
      }
    }

    // Split standalone SKUs from PR Box groups (lines sharing a bundleId).
    const singles: CartLine[] = [];
    const bundleGroups = new Map<string, CartLine[]>();
    for (const item of items) {
      if (item.bundleId) {
        const group = bundleGroups.get(item.bundleId) ?? [];
        group.push(item);
        bundleGroups.set(item.bundleId, group);
      } else {
        singles.push(item);
      }
    }

    // Create one pending, server-priced order per cart line (never trust client totals).
    const created: { order: ShopOrder; item: CartLine }[] = [];

    for (const item of singles) {
      const order = await createOrder(
        {
          ...contact,
          productId: item.productId,
          variantId: item.variantId,
          decorationIds: item.decorationIds as OrderInput["decorationIds"],
          quantity: item.quantity,
          artworkFileName: item.artworkFileName || "Artwork file pending",
          artworkFileUrl: item.artworkFileUrl,
          artworkNotes: item.artworkNotes || "",
          artworkPlacement: item.artworkPlacement,
          artworkPlacements: item.artworkPlacements,
          mockupUrls: item.mockupUrls,
          wovenLabel: item.wovenLabel,
          fabricOptionId: item.fabricOptionId,
          sizeBreakdown: item.sizeBreakdown
        },
        { paid: false }
      );
      created.push({ order, item });
    }

    // PR Box: re-price the whole box on the server (re-validates the promo +
    // active window), allocate the discount across lines, then create one order
    // per line with its server-validated discount share.
    for (const [bundleId, group] of bundleGroups) {
      const compItems = group.filter((i) => i.bundleRole !== "packaging");
      const packItems = group.filter((i) => i.bundleRole === "packaging");

      const resolve = async (line: CartLine) => {
        const product = await getProductById(line.productId);
        if (!product) throw new Error(`PR Box item not found: ${line.productId}`);
        return { line, product };
      };
      const compResolved = await Promise.all(compItems.map(resolve));
      const packResolved = await Promise.all(packItems.map(resolve));

      // Full-PDP model: each item is a complete order line (its own size run +
      // quantity + features). Re-price every line server-side (never trust client
      // totals); the box is the grouping + packaging + the bundle discount.
      const compPriced = compResolved.map(({ line, product }) => {
        const decorationIds = (line.decorationIds ?? []).filter((id) =>
          product.decorations.some((d) => d.id === id)
        ) as DecorationMethod[];
        const priced = calculateOrderPrice(product, line.quantity, decorationIds, {
          placementCount: line.artworkPlacements?.length,
          wovenLabel: line.wovenLabel,
          fabricOptionId: line.fabricOptionId
        });
        return { line, decorationIds, gross: priced.totalUsd };
      });
      const packPriced = packResolved.map(({ line, product }) => {
        const tier = getPriceTier(product, line.quantity).perUnitUsd;
        const blank = line.printed === false && product.printable !== false;
        const perUnit = blank ? Math.max(0, tier - (product.printUpchargeUsd ?? 0)) : tier;
        return { line, blank, gross: round2(perUnit * line.quantity) };
      });

      // Program size = one of each item per box.
      const boxQty = Math.max(1, packResolved[0]?.line.quantity ?? 0, ...compResolved.map((c) => c.line.quantity || 0));
      const grossTotal = round2(
        compPriced.reduce((s, x) => s + x.gross, 0) + packPriced.reduce((s, x) => s + x.gross, 0)
      );
      const active = isPromoWithinWindow(PR_BOX_PROMO);
      const qualifies =
        active &&
        compPriced.length >= PR_BOX_PROMO.qualify.minComponents &&
        (!PR_BOX_PROMO.qualify.requirePackaging || packPriced.length > 0) &&
        boxQty >= PR_BOX_PROMO.qualify.minBoxes;
      const percent = qualifies ? Math.min(1, Math.max(0, PR_BOX_PROMO.discount.value)) : 0;
      const discountTotal = round2(grossTotal * percent);

      // Allocate the discount across every line, proportional to its gross.
      const allPriced = [...compPriced, ...packPriced];
      let remaining = discountTotal;
      const shares = allPriced.map((x, i) => {
        const isLast = i === allPriced.length - 1;
        const d = isLast ? round2(remaining) : round2(grossTotal > 0 ? discountTotal * (x.gross / grossTotal) : 0);
        remaining = round2(remaining - d);
        return d;
      });
      const promoId = qualifies ? PR_BOX_PROMO.id : undefined;

      let shareIdx = 0;
      for (const x of compPriced) {
        const src = x.line;
        const order = await createOrder(
          {
            ...contact,
            productId: src.productId,
            variantId: src.variantId,
            decorationIds: x.decorationIds as OrderInput["decorationIds"],
            quantity: src.quantity,
            artworkFileName: src.artworkFileName || "Artwork file pending",
            artworkFileUrl: src.artworkFileUrl,
            artworkNotes: src.artworkNotes || "",
            artworkPlacement: src.artworkPlacement,
            artworkPlacements: src.artworkPlacements,
            mockupUrls: src.mockupUrls,
            wovenLabel: src.wovenLabel,
            fabricOptionId: src.fabricOptionId,
            sizeBreakdown: src.sizeBreakdown,
            bundleId,
            bundleLabel: src.bundleLabel || "PR Box",
            bundleRole: "component",
            promoId,
            bundleDiscountUsd: shares[shareIdx++]
          },
          { paid: false }
        );
        created.push({ order, item: src });
      }
      for (const x of packPriced) {
        const src = x.line;
        const order = await createOrder(
          {
            ...contact,
            productId: src.productId,
            variantId: src.variantId,
            decorationIds: [] as OrderInput["decorationIds"],
            quantity: src.quantity,
            artworkFileName: src.artworkFileName || "Artwork file pending",
            artworkFileUrl: src.artworkFileUrl,
            artworkNotes: src.artworkNotes || "",
            bundleId,
            bundleLabel: src.bundleLabel || "PR Box",
            bundleRole: "packaging",
            blankPackaging: x.blank,
            promoId,
            bundleDiscountUsd: shares[shareIdx++]
          },
          { paid: false }
        );
        created.push({ order, item: src });
      }
    }

    if (created.length === 0) {
      return NextResponse.json({ error: "Nothing to check out" }, { status: 400 });
    }

    if (!stripe) throw new Error("Stripe is not configured");
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: contact.contactEmail,
      line_items: created.map(({ order, item }) => ({
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: Math.round(order.totalUsd * 100),
          product_data: {
            name: `${item.bundleLabel ? `${item.bundleLabel}: ` : ""}${item.displayName}${item.colorLabel ? `, ${item.colorLabel}` : ""}`,
            description: `${order.quantity} units · ${item.decorationLabel ?? "decoration"}`
          }
        }
      })),
      metadata: { orderIds: created.map(({ order }) => order.id).join(",") },
      // Stripe Tax — ready, but OFF until you activate Tax + registrations in
      // the Stripe dashboard and set STRIPE_TAX_ENABLED=true (else it'd error).
      ...(process.env.STRIPE_TAX_ENABLED === "true"
        ? { automatic_tax: { enabled: true }, billing_address_collection: "required" as const }
        : {}),
      success_url: `${origin}/checkout/success?orders=${created.map(({ order }) => order.id).join(",")}`,
      cancel_url: `${origin}/cart`
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    return apiError(error, { fallback: "Checkout failed. Please try again.", status: 400 });
  } finally { if (active) inFlight.delete(active); }
}
