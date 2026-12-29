export type ProductCategory =
  | "hoodie"
  | "tee"
  | "knitwear"
  | "bottoms"
  | "outerwear"
  | "headwear"
  | "bag"
  | "accessory"
  | "packaging" // PR Box packaging assets — hidden from the catalog grid, surfaced in the box builder
  | "bundle"; // the PR Box itself — a published catalog product whose PDP is the box builder

// Physical packaging assets that compose a PR Box (the box itself + fillers/branding).
export type PackagingAssetKind =
  | "box"
  | "tissue"
  | "card"
  | "sticker"
  | "fill"
  | "tape"
  | "ribbon"
  | "other";

export type DecorationMethod =
  | "screen_print"
  | "embroidery"
  | "rubber_applique"
  | "puff_print"
  | "patch"
  | "dtg"
  | "sublimation"
  | "woven_label"
  // Box / packaging print finishes
  | "full_color"
  | "spot_uv"
  | "foil_stamp"
  | "emboss";

export type OrderStatus =
  | "awaiting_payment"
  | "paid"
  | "artwork_qa"
  | "awaiting_revision"
  | "approved"
  | "vendor_notified"
  | "in_production"
  | "shipped"
  | "delivered"
  | "cancelled";

export type Vendor = {
  id: string;
  name: string;
  country: string;
  contactName: string;
  contactEmail: string;
  contactWechat: string;
  notes: string;
  isActive: boolean;
};

export type CatalogVariant = {
  id: string;
  label: string;
  fabric: string;
  colorLabel: string;
  colorHex: string;
  colorTcx?: string; // Pantone TCX fabric color code (textile spec)
  mockupTemplateUrl: string;
  isAvailable: boolean;
  frontImage?: string;
  backImage?: string;
  recolor?: boolean; // false = show the grey base as-is (natural/heather)
};

export type CatalogDecoration = {
  id: DecorationMethod;
  label: string;
  description: string;
  perUnitAdderUsd: number;
  placementZones: string[];
  maxColors?: number;
  isAvailable: boolean;
};

export type PriceTier = {
  minQty: number;
  maxQty: number | null;
  perUnitUsd: number;
};

export type FabricTier = "econ" | "premium";
export type FabricOption = {
  id: string;
  tier: FabricTier;
  label: string; // short name, e.g. "Nylon Taslan (4-ply)"
  composition: string; // e.g. "100% nylon"
  weight?: string; // "480gsm" | "12oz" — free text (gsm or oz)
  liner?: string; // jackets/sherpa
  upchargeUsd: number; // 0 for econ; premium per-unit upcharge (TBD until set)
};

export type CatalogProduct = {
  id: string;
  slug: string;
  skuCode: string;
  category: ProductCategory;
  displayName: string;
  headline: string;
  description: string;
  bestFor: string;
  visual: "hoodie" | "tee" | "pant" | "jacket" | "cap" | "tote" | "beanie";
  defaultVendorId?: string;
  vendorUnitCostUsd?: number;
  volumePricing?: boolean;
  moq: number;
  leadTimeDays: number;
  isPublished: boolean;
  sortOrder: number;
  sizes: string[];
  fitNotes?: string;
  // Two fabric tiers per style — econ (base) + premium (carries an upcharge).
  // Customer-selectable; flows into pricing + the Garment Passport BOM shell.
  fabricOptions?: FabricOption[];
  greyFront?: string;
  greyBack?: string;
  // Optional mask (PNG, white = recolor region) confining the live tint to part of
  // the garment — e.g. a trucker hat whose foam front panel must stay white.
  recolorMaskFront?: string;
  recolorMaskBack?: string;
  variants: CatalogVariant[];
  decorations: CatalogDecoration[];
  priceTiers: PriceTier[];
  // --- PR Box (bundle) ---
  // Optional per-SKU override of box eligibility. When unset, eligibility is
  // derived by category (everything published except `packaging`/test SKUs).
  bundleEligible?: boolean;
  // Set on `category: "packaging"` products only.
  assetKind?: PackagingAssetKind;
  packagingRequired?: boolean; // auto-included + non-removable in the box (e.g. the box itself)
  printUpchargeUsd?: number; // per-unit print fee: branded price − blank price (self-serve, auto)
  designRequired?: boolean; // must be branded (a blank one is pointless — e.g. cards, stickers)
  printable?: boolean; // false = can't be branded at all, always plain (e.g. crinkle void fill)
  // True on the single `category: "bundle"` PR Box product. Routing renders the
  // box builder for this product instead of the standard PdpConfigurator.
  isBundleBuilder?: boolean;
};

// The customer's actual artwork placement — structured (not a string) so it can
// thread to the tech pack, drive a proof, and be reconstructed. Coordinates are
// fractional 0..1 on the 4:5 canvas; inches are populated once a zone publishes
// real-world dimensions.
export type ArtworkPlacement = {
  view: "front" | "back";
  zoneId: string;
  zoneLabel: string;
  box: { x: number; y: number; w: number; h: number; r?: number };
  art: { ox: number; oy: number; sx: number; sy: number; r?: number };
  method?: string; // decoration method label(s)
  colors?: number; // ink-color count = pantones.length (≤ maxColors)
  pantones?: { code: string; name: string; hex: string }[]; // chosen spot inks
  maxColors?: number; // the chosen decoration's max allowed colors (the cap)
  widthIn?: number; // placed art size in inches (when the zone has inch dims)
  heightIn?: number;
  // Per-placement artwork. On a multi-placement order each location carries its
  // own art (e.g. chest logo + back graphic). Absent on the primary placement,
  // which inherits the order-level artworkFileUrl/Name.
  artworkFileUrl?: string;
  artworkPreviewUrl?: string;
  artworkFileName?: string;
  // 3D-driven placement capture (buyer placed art on the 3D garment). `uv` is the
  // mesh UV at the decal center — the production invariant that maps to the DXF
  // pattern → real inches (lib/uv-pattern.ts). Additive: the 2D pipeline ignores
  // it; Phase 2 reads it to derive the exact tech-pack spec.
  placement3d?: { uv: [number, number] | null; sizeUv: number; rotationDeg: number };
  // 3D-ANCHORED spec: the exact real-inch placement captured off the 3D mesh
  // surface, scaled by the SKU's calibration (lib/zones model3dPlacement). This
  // is the production number — the decoration sheet / tech pack read it verbatim
  // (no re-derivation), so the buyer's preview and the vendor's spec are equal.
  spec3d?: { belowHpsIn: number; fromCenterIn: number; widthIn: number; heightIn: number; horizontal: string };
};

export type ShopOrder = {
  id: string;
  orderNumber: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  companyName: string;
  productId: string;
  variantId: string;
  decorationIds: DecorationMethod[];
  quantity: number;
  perUnitUsd: number;
  decorationAdderUsd: number;
  subtotalUsd: number;
  taxUsd: number;
  totalUsd: number;
  // --- PR Box (bundle) ---
  // A PR Box is a set of ShopOrders sharing a bundleId. Each line keeps its own
  // economics; the box is the group. Null/absent on standalone single-SKU orders.
  bundleId?: string;
  bundleLabel?: string; // e.g. "PR Box"
  bundleRole?: "component" | "packaging";
  perBoxQty?: number; // units of this line per box
  promoId?: string; // promo applied to the box, if any
  bundleDiscountUsd?: number; // this line's share of the box discount (already reflected in totalUsd)
  artworkFileName: string;
  artworkFileUrl?: string;
  artworkPreviewUrl?: string;
  artworkNotes: string;
  artworkPlacement?: ArtworkPlacement; // the primary placement (back-compat)
  artworkPlacements?: ArtworkPlacement[]; // full set for multi-placement orders (incl. the primary)
  wovenLabel?: boolean; // woven-label upsell chosen (priced server-side); spec is in artworkNotes
  fabricOptionId?: string; // chosen fabric tier (econ/premium) — upcharge priced server-side
  fabricLabel?: string; // display label of the chosen fabric
  sizeBreakdown?: Record<string, number>; // size run (e.g. { S: 10, M: 20 })
  mockupUrls?: Partial<Record<"front" | "back", string>>;
  proofUrl?: string; // auto-generated proof image (garment + placed art)
  proofApprovedAt?: string; // customer sign-off — the QA. Gates the vendor send.
  // Proof-approval follow-through (orders that are paid but not yet approved).
  approvalRemindersSent?: number; // auto-nudges sent so far
  lastApprovalReminderAt?: string;
  changesRequestedAt?: string; // customer asked for revisions instead of approving
  changesRequestedNote?: string;
  cancelledAt?: string;
  refundedAt?: string;
  refundId?: string;
  refundStatus?: "requested" | "pending" | "succeeded" | "failed" | "requires_action" | "canceled";
  taxCalculation?: { source: "stripe_checkout"; sessionId: string; subtotalCents: number; taxCents: number; totalCents: number };
  paymentStatus: "simulated_paid" | "paid" | "unpaid" | "refunded";
  status: OrderStatus;
  stripeSessionId?: string;
  checkoutId?: string;
  checkoutMode?: "express_sandbox" | "express_stripe" | "express_stripe_test";
  shipToName: string;
  shipToAddress: {
    line1: string;
    line2: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  trackingCarrier?: string;
  trackingNumber?: string;
  internalNotes: string;
  // Mirror of the order's life in MoaOS's catalog pipeline (pushed on paid).
  // The storefront never authors a PO — it only reflects MoaOS state here.
  fulfillment?: {
    mode: string; // CATALOG_FULFILLMENT_MODE at push time
    pushedAt?: string;
    catalogOrderId?: string;
    poIds?: string[];
    poNumber?: string;
    catalogStatus?: string; // mirrored from MoaOS
    lastSyncedAt?: string;
    dryRunPayload?: unknown; // dry_run mode: what we WOULD have pushed
    lastError?: string;
    trackingCarrier?: string; // mirrored when shipped
    trackingNumber?: string;
    shippedNotifiedAt?: string; // when the customer shipping email went out (idempotency)
  };
  statusLog: Array<{
    statusFrom: OrderStatus | null;
    statusTo: OrderStatus;
    note: string;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

export type OrderInput = {
  mockupUrls?: Partial<Record<"front" | "back", string>>;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  companyName: string;
  productId: string;
  variantId: string;
  decorationIds: DecorationMethod[];
  quantity: number;
  artworkFileName: string;
  artworkFileUrl?: string;
  artworkPreviewUrl?: string;
  artworkNotes: string;
  artworkPlacement?: ArtworkPlacement; // the primary placement (back-compat)
  artworkPlacements?: ArtworkPlacement[]; // full set for multi-placement orders (incl. the primary)
  wovenLabel?: boolean; // woven-label upsell chosen (priced server-side)
  fabricOptionId?: string; // chosen fabric tier — upcharge priced server-side
  fabricLabel?: string;
  sizeBreakdown?: Record<string, number>;
  shipToName: string;
  shipToAddress: ShopOrder["shipToAddress"];
  // --- PR Box (bundle) --- set when this order is one line of a PR Box
  bundleId?: string;
  bundleLabel?: string;
  bundleRole?: "component" | "packaging";
  perBoxQty?: number;
  promoId?: string;
  bundleDiscountUsd?: number; // server-validated share of the box discount for this line
  blankPackaging?: boolean; // packaging line is blank (no print) — server subtracts the print upcharge
};

export type ProductUpdateInput = Partial<
  Pick<
    CatalogProduct,
    | "displayName"
    | "headline"
    | "description"
    | "bestFor"
    | "moq"
    | "leadTimeDays"
    | "vendorUnitCostUsd"
    | "isPublished"
  >
>;
