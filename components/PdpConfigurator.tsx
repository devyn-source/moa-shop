"use client";

import { createPortal } from "react-dom";

import nextDynamic from "next/dynamic";
import { studioStyle } from "@/lib/studio3d";
import type { StageHandle } from "./studio3d/GarmentStage";
import Image from "next/image";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { savedMix, sizeRun, type SizeMix, type SizeRun } from "@/lib/size-run";
import { ProductShot } from "./ProductShot";
import { useToast } from "./ToastProvider";
import { METHOD_MEDIA } from "@/lib/method-media";
import { DraggableArt, type ArtTransform } from "./DraggableArt";
import Garment3DClient from "./Garment3DClient";
import Garment3DDecoratorClient from "./Garment3DDecoratorClient";
import Garment3DPreviewClient from "./Garment3DPreviewClient";
import type { StudioCapture } from "./Garment3DDecorator";
import { useCart } from "./CartProvider";
import { RunPrice } from "./hx/RunPrice";
import { deliveryEstimate, shopDay } from "@/lib/delivery";
import { volumeUnit } from "@/lib/shop-offers";
import { currency, round2, formatLeadTime, WOVEN_LABEL_ADDER_USD, EXTRA_PLACEMENT_ADDER_USD } from "@/lib/pricing";
import { getDefaultZones, normaliseZonesPayload, isZoneSpecable, normaliseCalibration, derivePlacement, horizontalLabel, type ProductZones, type ProductCalibration } from "@/lib/zones";
import { PMS_PALETTE, type PmsColor } from "@/lib/pantones";
import type { CatalogProduct } from "@/lib/types";
import { analytics } from "@/lib/analytics";
import { presetsFor, presetSpec, type PlacementPreset } from "@/lib/presets";
import { readArtColours, nearestPms } from "@/lib/art-colours";
import PlateComposite, { type PlateHandle, type PlateStatus } from "./PlateComposite";
import { draftKey, readDesignDraft, type DesignDraft } from "@/lib/design-draft";
import { colourSlug, type PlateRef } from "@/lib/plates-server";
import { studioAreas, checkStudioPlacement, placementAspect, type PrintAreas } from "@/lib/print-area";
import type { PlatePlacement, PlateView, PrintCheck, DecorationMethod } from "@/lib/plates";
import { WovenLabelModal, type WovenLabel } from "./WovenLabelModal";

// Upsell rates mirror the server's pricing source (lib/pricing.ts) so the live
// breakdown and the charged total can never disagree. The first placement is
// included; each extra location (full back, sleeve) adds the flat per-unit fee.
const WOVEN_LABEL_ADDER = WOVEN_LABEL_ADDER_USD;
const EXTRA_PLACEMENT_ADDER = EXTRA_PLACEMENT_ADDER_USD;

// A finalised additional placement (beyond the one in the live editor). Each
// carries its own artwork + zone so a buyer can put a chest logo on the front
// and a different graphic on the back.
type ExtraPlacement = {
  id: string;
  view: "front" | "back";
  zoneId: string;
  zoneLabel: string;
  box: { x: number; y: number; w: number; h: number; r?: number };
  art: ArtTransform;
  artworkUrl: string;
  artworkName: string | null;
  artMeta: { width: number; height: number } | null;
};

type Step = "color" | "fabric" | "decoration" | "placement" | "size";

const STEPS: { key: Step; label: string }[] = [
  { key: "color", label: "Colour" },
  { key: "placement", label: "Artwork" },
  { key: "fabric", label: "Fabric" },
  { key: "decoration", label: "Decoration" },
  { key: "size", label: "Size & quantity" }
];

// When present, the configurator opens in EDIT mode — pre-filled from an
// existing order, and the CTA regenerates that order's proof instead of adding
// a new cart line. This is the self-serve "request changes" → re-proof loop.
export type EditSeed = {
  orderId?: string;
  variantId?: string;
  decorationIds?: string[];
  pantones?: PmsColor[];
  view?: "front" | "back";
  zoneId?: string;
  art?: ArtTransform;
  artworkFileUrl?: string;
  artworkFileName?: string;
  sizeQty?: Record<string, number>;
  extraPlacements?: ExtraPlacement[];
  // Canonical placement list (box + art + view) — works for BOTH 2D and the 3D
  // Studio, so a shared config restores the exact placement on either path.
  placements?: import("@/lib/types").ArtworkPlacement[];
};

// A fully-configured box item produced by the PDP in bundle mode. It is the
// EXACT cart payload a standalone order produces (all features: multi-placement,
// woven label, size run, decoration) PLUS the seed extras needed to re-open it
// in the configurator for editing.
export type BundleItemConfig = {
  productId: string;
  slug: string;
  displayName: string;
  skuCode: string;
  variantId: string;
  colorLabel: string;
  colorHex?: string;
  image?: string;
  decorationIds: string[];
  decorationLabel: string;
  sizeQty: Record<string, number>;
  quantity: number;
  perUnitUsd: number;
  decorationAdderUsd: number;
  subtotalUsd: number;
  totalUsd: number;
  artworkFileName: string;
  artworkFileUrl?: string;
  artworkNotes: string;
  artworkPlacement?: import("@/lib/types").ArtworkPlacement;
  artworkPlacements?: import("@/lib/types").ArtworkPlacement[];
  wovenLabel?: boolean;
  // re-edit seed extras
  seed: EditSeed;
};

export type BundleMode = {
  boxQty: number; // program size — the size run totals to this
  editing?: boolean; // CTA says "Save changes" instead of "Add to box"
  onUse: (cfg: BundleItemConfig) => void;
  onCancel?: () => void;
};

const GarmentStage = nextDynamic(() => import("./studio3d/GarmentStage"), { ssr: false });

export function PdpConfigurator({
  product,
  editOrder,
  seed,
  bundle,
  modelUrl,
  plate,
  printAreas,
  initialVariantId,
  initialView = "front",
  initialQuantity,
  today = shopDay(),
  cartLineId
}: {
  product: CatalogProduct;
  editOrder?: EditSeed;
  seed?: EditSeed;
  bundle?: BundleMode;
  // Public GLB URL for this SKU (sku-models bucket) — enables the 3D viewer.
  modelUrl?: string | null;
  // Photoreal plates for this style (sku-plates bucket). When the chosen colour has
  // a plate, the composite is the main stage and placements are held in inches.
  plate?: PlateRef | null;
  printAreas?: PrintAreas;
  initialVariantId?: string;
  initialView?: PlateView;
  initialQuantity?: number;
  today?: string;
  cartLineId?: string;
}) {
  const delivery = deliveryEstimate(product.leadTimeDays, today);
  const deliveryTime = delivery.pauseDays ? Math.ceil(delivery.days / 7) + " weeks" : formatLeadTime(delivery.days);
  // editOrder = editing an existing order (CTA updates it). seed = a shared config
  // pre-fill (CTA adds to cart normally). Both seed the same initial state.
  const seed0 = editOrder ?? seed;
  // Defaults from lib/zones; if /studio has authored a Supabase override for
  // this slug we swap it in on mount.
  const [zones, setZones] = useState<ProductZones>(() => getDefaultZones(product));
  const [calibration, setCalibration] = useState<ProductCalibration | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/zones/${product.slug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        const override = normaliseZonesPayload(data?.zones);
        if (override && (override.front.length || override.back.length)) {
          setZones({
            front: override.front.length ? override.front : zones.front,
            back: override.back.length ? override.back : zones.back
          });
        }
        setCalibration(normaliseCalibration(data?.calibration));
      })
      .catch(() => {
        // network failure → keep defaults
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.slug]);
  const requested = !seed0 && !cartLineId && !bundle && initialVariantId
    ? product.variants.find(v => v.id === initialVariantId) : undefined;
  const defaultVariant = requested ?? product.variants.find(v => v.colorLabel === plate?.manifest.lead)
    ?? product.variants.find(v => v.frontImage) ?? product.variants[0];
  // Packaging pieces (PR Box) configure ONLY artwork placement — no color/
  // decoration/size run (1 per box). Freeform placement (no calibrated zones).
  const isPackaging = product.category === "packaging";
  // Packaging: color step only if the piece is colorable (>1 variant, e.g. the box);
  // always the placement step. No decoration/size.
  const visibleSteps = (
    isPackaging
      ? STEPS.filter(
          (s) =>
            s.key === "placement" ||
            (s.key === "color" && product.variants.length > 1) ||
            (s.key === "decoration" && product.decorations.length > 0)
        )
      : // In a PR Box, the size run is set once at the program level — hide the
        // per-item size step here so each piece inherits the box breakdown.
        bundle
        ? STEPS.filter((s) => s.key !== "size" && s.key !== "fabric")
        : STEPS
  )
    // Fabric step only when the SKU has fabric tiers to choose from.
    // Fabric choice is off for now (one fabric per style, named in the description).
    .filter((s) => s.key !== "fabric")
    .map((s) => (isPackaging && s.key === "decoration" ? { ...s, label: "Finish" } : s));
  const [variantId, setVariantId] = useState(seed0?.variantId ?? defaultVariant?.id ?? "");
  const [view, setView] = useState<"front" | "back">(seed0?.view ?? initialView);
  const [step, setStep] = useState<Step | null>(
    isPackaging ? (product.variants.length > 1 ? "color" : "placement") : seed0 ? "placement" : "color"
  );
  const [decorationIds, setDecorationIds] = useState<string[]>(seed0?.decorationIds ?? []);
  const [pantones, setPantones] = useState<PmsColor[]>(seed0?.pantones ?? []);
  const [artworkUrl, setArtworkUrl] = useState<string | null>(seed0?.artworkFileUrl ?? null);
  const [artworkSourceUrl, setArtworkSourceUrl] = useState<string | null>(seed0?.artworkFileUrl ?? null);
  const [artIsVector, setArtIsVector] = useState(false);
  const [artworkName, setArtworkName] = useState<string | null>(seed0?.artworkFileName ?? null);
  // Native pixel dims of a raster upload — for print-resolution QA against the
  // ACTUAL physical print size (the 1200px upload floor only knows absolute px).
  const [artMeta, setArtMeta] = useState<{ width: number; height: number } | null>(null);
  const [placementId, setPlacementId] = useState<string | null>(seed0?.zoneId ?? null);
  // Free position + size of the artwork WITHIN the chosen bounding box.
  // Reset to "fill the box" whenever the shopper picks a different zone — but
  // NOT on the initial mount in edit mode (we'd wipe the seeded placement).
  const [artTransform, setArtTransform] = useState<ArtTransform>(seed0?.art ?? { ox: 0, oy: 0, sx: 1, sy: 1 });
  const skipArtReset = useRef(Boolean(seed0));
  useEffect(() => {
    if (skipArtReset.current) {
      skipArtReset.current = false;
      return;
    }
    setArtTransform({ ox: 0, oy: 0, sx: 1, sy: 1 });
  }, [placementId, view]);
  const [sizeQty, setSizeQty] = useState<SizeRun>(() =>
    seed0?.sizeQty ?? sizeRun(product.sizes, Math.max(product.moq, bundle?.boxQty ?? initialQuantity ?? 0), bundle ? "even" : "curve")
  );
  const [sizeMix, setSizeMix] = useState<SizeMix>(seed0?.sizeQty ? "custom" : "curve");
  const customRun = useRef(sizeQty);
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // 2D recolor mock vs the rotatable 3D model. Policy: where a SKU has a GLB,
  // 3D REPLACES 2D as the default hero — the 2D flat is kept only as a fallback
  // and for artwork placement (you can't drag art onto a spinning model).
  const has3d = Boolean(modelUrl);
  // 3D SKUs place artwork ON the model (decal → captured UV). Non-3D SKUs keep
  // the proven 2D flat zone flow. Blast radius = only SKUs that have a GLB.
  const use3dPlacement = has3d;
  const [stageMode, setStageMode] = useState<"2d" | "3d">(has3d ? "3d" : "2d");
  const [place3d, setPlace3d] = useState<StudioCapture[]>(() =>
    has3d && seed0?.placements?.length
      ? seed0.placements.map((p, i) => ({
          id: `seed-${i}`,
          view: p.view,
          zoneId: p.zoneId,
          zoneLabel: p.zoneLabel,
          box: p.box,
          art: p.art,
          spec3d: p.spec3d,
          widthIn: p.spec3d?.widthIn ?? null,
          dpi: null,
        }))
      : []
  );
  const is3d = has3d && stageMode === "3d";
  // MOA standard placements in real inches (3D styles). The first one is applied
  // as soon as artwork lands, so the logo is on the garment immediately.
  const presets = useMemo(() => (use3dPlacement || plate ? presetsFor(product.slug, product.category) : []), [use3dPlacement, plate, product.slug, product.category]);
  const [preset, setPreset] = useState<(PlacementPreset & { key: string }) | null>(null);
  const applyPreset3d = (p: PlacementPreset) => setPreset({ ...p, key: `${p.id}-${Date.now()}` });
  // One print per area: the front, the back, and the back neck (which sits above a back print).
  // The back neck stacks with a back print, so on the back the "area" for replacing is the body print.
  const areaOf = (p: Pick<PlacementPreset, "id" | "view">) => p.view;
  const AREA_LABEL: Record<string, string> = { front: "Front", back: "Back" };

  // Same artwork on another style: the last upload (and its method, inks and
  // placement) is remembered in this browser for a week and offered on the next PDP.
  type SavedArt = { sourceUrl?: string; isVector?: boolean; url: string; name: string; meta: { width: number; height: number } | null; decorationIds?: string[]; pantones?: PmsColor[]; presetId?: string; ts: number };
  const ART_KEY = "moa:last-artwork";
  const rememberArt = (a: Omit<SavedArt, "ts">) => {
    try { localStorage.setItem(ART_KEY, JSON.stringify({ ...a, ts: Date.now() })); } catch { /* storage unavailable */ }
  };
  const [lastArt, setLastArt] = useState<SavedArt | null>(null);
  const applyLastArt = (a: SavedArt) => {
    const match = presets.find((p) => p.id === a.presetId) ?? presets[0];
    if (match) applyPreset3d(match);
    const ok = (a.decorationIds ?? []).filter((id) => product.decorations.some((d) => d.id === id));
    if (ok.length && !decorationIds.length) { setDecorationIds(ok); setPantones(a.pantones ?? []); }
    setArtworkName(a.name);
    setArtMeta(a.meta);
    setArtworkUrl(a.url);
    setArtworkSourceUrl(a.sourceUrl ?? a.url);
    setArtIsVector(Boolean(a.isVector));
    if (plate && match) {
      setPlateP((all) => [...all.filter((p) => p.piece !== (plateView === "front" ? 1 : 2)), {
        id: match.id, artUrl: a.url, fileUrl: a.sourceUrl ?? a.url, fileName: a.name,
        pixelWidth: a.meta?.width, pixelHeight: a.meta?.height, isVector: a.isVector,
        piece: match.view === "front" ? 1 : 2, widthIn: match.widthIn, belowHpsIn: match.belowHpsIn, fromCfIn: match.fromCfIn,
      }]);
      setPlateView(match.view); setPlateActive(match.id);
    }
    setLastArt(null);
    analytics.track("artwork_reused", { slug: product.slug });
  };
  useEffect(() => {
    if (seed0 || bundle) return;
    try {
      const a = JSON.parse(localStorage.getItem(ART_KEY) || "null") as SavedArt | null;
      if (a?.url && Date.now() - a.ts < 7 * 864e5) setLastArt(a);
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The decal editor takes over the stage during the placement step; 3D is the
  // hero on every other step. (No user-facing 2D/3D toggle for model SKUs.)
  const placing3d = use3dPlacement && step === "placement";
  useEffect(() => {
    if (has3d) setStageMode("3d");
  }, [has3d]);
  useEffect(() => {
    if (artworkUrl && presets.length && !preset && !place3d.some((p) => p.id !== "current")) applyPreset3d(presets[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artworkUrl, presets.length]);
  useEffect(() => {
    if (!artworkUrl || artworkUrl.startsWith("blob:")) return;
    try {
      const a = JSON.parse(localStorage.getItem("moa:last-artwork") || "null");
      if (a?.url === artworkUrl) localStorage.setItem("moa:last-artwork", JSON.stringify({ ...a, decorationIds, pantones, presetId: preset?.id ?? a.presetId }));
    } catch { /* storage unavailable */ }
  }, [artworkUrl, decorationIds, pantones, preset?.id]);
  const supportsNeckLabel = ["tee", "hoodie", "knitwear", "outerwear"].includes(product.category);
  const [wovenLabel, setWovenLabel] = useState<WovenLabel | null>(null);
  const [fabricOptionId, setFabricOptionId] = useState<string>(product.fabricOptions?.[0]?.id ?? "");
  const fabricOption = product.fabricOptions?.find((o) => o.id === fabricOptionId);
  const fabricAdder = fabricOption?.upchargeUsd ?? 0;
  const [wovenOpen, setWovenOpen] = useState(false);
  // Additional placements beyond the one being edited in the live stage. The
  // editor below always edits the "current" placement; saving it pushes a
  // finalised copy here and clears the editor for the next location.
  const [savedPlacements, setSavedPlacements] = useState<ExtraPlacement[]>(seed0?.extraPlacements ?? []);
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const { byQuote, addItem, updateItem, items: cartItems, hydrated: cartHydrated } = useCart();
  const { toast } = useToast();

  // Fire product_viewed once per SKU (Shopify-style funnel entry).
  useEffect(() => {
    const from = Math.min(...product.priceTiers.map((t) => t.perUnitUsd));
    analytics.productViewed({ slug: product.slug, name: product.displayName, category: product.category, from_price: from });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.slug]);

  const qty = useMemo(() => Object.values(sizeQty).reduce((s, n) => s + (n || 0), 0), [sizeQty]);
  const belowMoq = qty < product.moq;

  const variant = product.variants.find((v) => v.id === variantId) ?? product.variants[0];
  const hasBack = Boolean(product.greyBack) || product.variants.some((v) => v.backImage);

  const tier = useMemo(() => {
    const sorted = [...product.priceTiers].sort((a, b) => a.minQty - b.minQty);
    return sorted.find((t) => qty >= t.minQty && (t.maxQty == null || qty <= t.maxQty)) ?? sorted[0];
  }, [product.priceTiers, qty]);

  const decoSelected = product.decorations.filter((d) => decorationIds.includes(d.id));

  // ---- Plate mode: the photoreal composite is the stage; placements in inches ----
  const wantSlug = colourSlug(variant?.colorLabel);
  const plateOn = Boolean(plate && !bundle && Object.keys(plate.manifest.colours ?? {}).length);
  const lumOf = (hex: string) => { const c = [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const exactPlate = Boolean(plate?.manifest.colours?.[wantSlug]);
  // Which plate to build a colour from: the light plate (natural fold contrast) for
  // everything except near-black targets, which come from the dark plate.
  const plateColour = exactPlate || !plate
    ? wantSlug
    : (() => {
        const entries = Object.entries(plate.manifest.colours).sort((a, b) => lumOf(b[1]) - lumOf(a[1]));
        const target = lumOf(variant?.colorHex ?? "#808080");
        return (target < 0.023 ? entries[entries.length - 1] : entries[0])[0];
      })();
  // Always correct to the colour's target value (even an exact plate's photo can sit off-target).
  const plateTint = variant?.colorHex ?? null;
  const [plateView, setPlateView] = useState<PlateView>(initialView);
  // Studio styles share the same calibrated print grid as checkout.
  const studio = plateOn ? studioStyle(product.slug) : null;
  const [studioFailed, setStudioFailed] = useState(false);
  const [studioReady, setStudioReady] = useState(false);
  const studioRef = useRef<StageHandle>(null);
  const viewer = useRef<HTMLDivElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const [inspection, setInspection] = useState<PlateView | null>(null);
  const [detail, setDetail] = useState(false);
  const expanded = inspection !== null;
  const shownSide = inspection ?? plateView;
  useEffect(() => {
    if (!expanded || !viewer.current) return;
    const el = viewer.current, trigger = expandButton.current;
    const hidden: HTMLElement[] = [];
    for (let node: HTMLElement = el; node.parentElement && node !== document.body; node = node.parentElement) {
      for (const sibling of node.parentElement.children) {
        if (sibling instanceof HTMLElement && sibling !== node && !sibling.inert) {
          sibling.inert = true; hidden.push(sibling);
        }
      }
    }
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    el.querySelector<HTMLButtonElement>(".studio-close")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); setInspection(null); }
      if (e.key === "+" || e.key === "=" || e.key === "-") {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault(); studioRef.current?.zoom(e.key === "-" ? 1.4 : .72);
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      document.documentElement.style.overflow = overflow;
      hidden.forEach(node => { node.inert = false; });
      trigger?.focus({ preventScroll: true });
    };
  }, [expanded]);
  const [plateP, setPlateP] = useState<PlatePlacement[]>([]);
  const frontHandle = useRef<PlateHandle>(null), backHandle = useRef<PlateHandle>(null);
  const [plateStatuses, setPlateStatuses] = useState<Record<string, { key: string; status: PlateStatus }>>({});
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [plateActive, setPlateActive] = useState<string | null>(null);
  const [legacyChecks, setPlateChecks] = useState<Record<string, PrintCheck>>({});
  const plateMethod = (decorationIds[0] as DecorationMethod | undefined) ?? "screen_print";
  const artAspect = artMeta ? artMeta.width / artMeta.height : 1;
  const clearance = ["headwear", "bag", "accessory"].includes(product.category) ? .4 : .75;
  const areas = useMemo(() => studioAreas(printAreas && printAreas.version === plate?.manifest.v
    && printAreas.clearance === clearance ? printAreas : undefined), [printAreas, plate?.manifest.v, clearance]);
  const studioChecks = useMemo(() => Object.fromEntries(plateP.map(q =>
    [q.id, checkStudioPlacement(product.slug, areas, clearance, q, placementAspect(q, artAspect))]
  )), [areas, plateP, artAspect, clearance, product.slug]);
  const plateChecks = studio ? studioChecks : legacyChecks;
  const addPlatePreset = (pr: PlacementPreset) => {
    const piece = pr.view === "front" ? 1 : 2;
    const previous = plateP.find((q) => q.piece === piece);
    if (!previous && !artworkUrl) return;
    setPlateP((list) => [...list.filter((q) => q.piece !== piece), {
      artUrl: previous?.artUrl ?? artworkUrl!, fileUrl: previous?.fileUrl ?? artworkSourceUrl ?? artworkUrl!,
      pantones: previous?.pantones, aspect: previous?.aspect,
      fileName: previous?.fileName ?? artworkName ?? "Artwork", pixelWidth: previous?.pixelWidth ?? artMeta?.width,
      pixelHeight: previous?.pixelHeight ?? artMeta?.height, isVector: previous?.isVector ?? artIsVector,
      id: pr.id, piece, widthIn: pr.widthIn, belowHpsIn: pr.belowHpsIn, fromCfIn: pr.fromCfIn,
    }]);
    setPlateActive(pr.id); setPlateView(pr.view);
  };
  const plateList = plateP.map((q) => ({ ...q, method: plateMethod }));
  // A close-up can turn the jacket over. Keep the artwork shortcut
  // in place and return to the printed side for a one-sided design.
  const artworkSide = plateList.some(p => p.piece === (shownSide === "front" ? 1 : 2))
    ? shownSide : plateList[0]?.piece === 1 ? "front" : "back";
  const matched = plate?.manifest.studioBlanks?.[variant?.colorHex.toUpperCase()];
  const poster = matched?.[plateView] ?? (plate?.manifest.lead === variant?.colorLabel
    ? plateView === "front" ? plate?.manifest.card : plate?.manifest.cardBack : undefined);
  const availableViews = (["front", "back"] as const).filter((v) => plate?.manifest.kind === "2d" ? plate.manifest.views?.[v] : plate?.manifest.hpsUv?.[v]);
  const renderKey = JSON.stringify([variantId, plateList, plate?.manifest.v]);
  const studioOn = Boolean(studio) && !studioFailed;
  const textureKey = JSON.stringify(plateP.map(q => q.artUrl));
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const previewReady = !plateOn || (studio ? studioOn && studioReady && loadedKey === textureKey : availableViews.every((v) => plateStatuses[v]?.key === renderKey && plateStatuses[v]?.status === "ready"));
  const failedView = availableViews.find((v) => plateStatuses[v]?.key === renderKey && plateStatuses[v]?.status === "error");
  const invalidArt = plateP.find(q=>plateChecks[q.id] && !plateChecks[q.id].ok);
  const plateBlocked = plateOn && Boolean(invalidArt);
  const fitWidth = invalidArt && plateChecks[invalidArt.id]?.fitWidth;
  const fitTop = invalidArt && plateChecks[invalidArt.id]?.fitBelowHpsIn;
  const fitLabel = product.slug === "work-jacket" ? "Fit below chest zip" : "Fit below seam";
  const lowestMethod = product.decorations.filter(d=>d.isAvailable!==false).sort((a,b)=>a.perUnitAdderUsd-b.perUnitAdderUsd)[0];
  const activeP = plateP.find((q) => q.id === plateActive && (q.piece === 1) === (plateView === "front")) ?? plateP.find((q) => (q.piece === 1) === (plateView === "front"));
  const design: DesignDraft = { version: 1, slug: product.slug, savedAt: Date.now(), variantId, decorationIds: decorationIds.slice(0, 1), sizeQty, placements: plateP, wovenLabel, fabricOptionId };
  const designKey = JSON.stringify([variantId, decorationIds, sizeQty, plateP, wovenLabel, fabricOptionId]);
  useEffect(() => {
    if (!plateOn || draftLoaded || !cartHydrated || seed0 || bundle) return;
    try {
      const candidate = cartLineId ? cartItems.find((item) => item.lineId === cartLineId)?.design : JSON.parse(localStorage.getItem(draftKey(product.slug)) ?? "null");
      const saved = readDesignDraft(candidate, product.slug, cartLineId && typeof candidate?.savedAt === "number" ? candidate.savedAt : Date.now());
      if (saved && product.variants.some((v) => v.id === saved.variantId)) {
        setVariantId(requested?.id ?? saved.variantId);
        setWovenLabel(supportsNeckLabel ? saved.wovenLabel ?? null : null);
        if (saved.fabricOptionId && product.fabricOptions?.some((f) => f.id === saved.fabricOptionId)) setFabricOptionId(saved.fabricOptionId);
        setDecorationIds(saved.decorationIds.filter((id) => product.decorations.some((d) => d.id === id && d.isAvailable !== false)));
        const restored = Object.fromEntries(product.sizes.map(size => [size, saved.sizeQty[size] ?? 0]));
        const mix = savedMix(product.sizes, restored);
        customRun.current = restored;
        setSizeMix(mix);
        setSizeQty(initialQuantity && initialQuantity !== Object.values(restored).reduce((a,b) => a+b,0)
          ? sizeRun(product.sizes, initialQuantity, mix, restored) : restored);
        const accepted = saved.placements.filter((p) => presets.some((pr) => pr.id === p.id && (pr.view === "front" ? 1 : 2) === p.piece));
        setPlateP(accepted);
        const art = accepted[0];
        if (cartLineId && art) setPlateView(art.piece === 1 ? "front" : "back");
        if (art) { setArtworkUrl(art.artUrl); setArtworkSourceUrl(art.fileUrl ?? art.artUrl); setArtworkName(art.fileName ?? "Artwork"); setArtMeta(art.pixelWidth && art.pixelHeight ? { width: art.pixelWidth, height: art.pixelHeight } : null); setArtIsVector(Boolean(art.isVector)); setPlateActive(art.id); }
        setDraftMessage(cartLineId ? "Editing the item in your order" : requested && requested.id !== saved.variantId ? `Your saved design in ${requested.colorLabel}` : "Your saved design is restored");
      }
    } catch { /* a missing or invalid local draft never blocks browsing */ }
    setDraftLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plateOn, cartHydrated, cartItems, draftLoaded]);

  const decorationAdder = decoSelected.reduce((s, d) => s + d.perUnitAdderUsd, 0);
  // Ink-color cap = the most restrictive selected method's max (default 8 for
  // methods without a max, e.g. embroidery thread colors). Clamp the pick to it.
  const colorCap = decoSelected.length ? Math.min(...decoSelected.map((d) => d.maxColors ?? 8)) : 1;
  // Trim the spot-color selection if the method changes to a tighter cap.
  useEffect(() => {
    setPantones((p) => p.slice(0, colorCap));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decorationIds]);
  const wovenAdder = wovenLabel ? WOVEN_LABEL_ADDER : 0;

  // Only offer placements we can spec to ~95% (calibrated + supported reference
  // frame). Uncalibrated SKUs and unsupported zones (sleeves/hats/etc.) are
  // hidden until their reference is built — so we never quote a placement we
  // can't put exact numbers on.
  const placements = (view === "back" ? zones.back : zones.front).filter((p) =>
    isPackaging ? true : isZoneSpecable(p.id, view, product.category, calibration)
  );
  const placement = placements.find((p) => p.id === placementId) ?? null;

  // The live editor counts as a placement once it has both art and a zone.
  // First placement is included in the decoration price; each additional one
  // (saved below, or the editor on top of saved ones) adds the flat fee.
  const editorComplete = Boolean(artworkUrl && placement);
  const placementCount = plateOn
    ? plateP.length
    : use3dPlacement
    ? artworkUrl && place3d.length ? place3d.length : 0
    : savedPlacements.length + (editorComplete ? 1 : 0);
  const extraPlacementCount = Math.max(0, placementCount - 1);
  const extraPlacementAdder = extraPlacementCount * EXTRA_PLACEMENT_ADDER;
  const baseUnit = product.volumePricing ? volumeUnit(product.priceTiers, qty) : tier.perUnitUsd;
  const perUnit = round2(baseUnit + decorationAdder + wovenAdder + extraPlacementAdder + fabricAdder);
  const subtotal = round2(perUnit * qty);
  const starting = !decoSelected.length && lowestMethod;
  const displayUnit = perUnit + (starting ? starting.perUnitAdderUsd : 0);
  const displayTotal = (starting && starting.perUnitAdderUsd ? "From " : "") + currency(round2(displayUnit * qty));

  // Snapshot the live editor into the saved list and clear it for the next
  // location. Requires art + a chosen zone (editorComplete).
  const saveCurrentPlacement = () => {
    if (!editorComplete || !placement || !artworkUrl) return;
    setSavedPlacements((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        view,
        zoneId: placement.id,
        zoneLabel: placement.label,
        box: placement.box,
        art: artTransform,
        artworkUrl,
        artworkName,
        artMeta,
      },
    ]);
    // Clear the editor (keep the current view) so the next placement starts fresh.
    setPlacementId(null);
    setArtworkUrl(null);
    setArtworkName(null);
    setArtMeta(null);
    setArtTransform({ ox: 0, oy: 0, sx: 1, sy: 1 });
    if (fileRef.current) fileRef.current.value = "";
    analytics.track("placement_added", { slug: product.slug });
  };

  const removeSavedPlacement = (id: string) =>
    setSavedPlacements((prev) => prev.filter((p) => p.id !== id));

  // All placements as structured ArtworkPlacement records, in creation order:
  // saved (banked first) lead, the live editor placement (most recent) trails.
  // out[0] is the primary — what the proof renders + downstream singular
  // consumers read.
  const allPlacements = useMemo(() => {
    const method = decoSelected.map((d) => d.label).join(" + ") || undefined;
    const colors = pantones.length || undefined;
    const pms = pantones.length ? pantones : undefined;
    const maxColors = decoSelected[0]?.maxColors;
    // 3D SKUs: a single placement carrying the captured UV. Zone label is a rough
    // wearer-relative read of uv.x; the BOX is nominal (proof fallback) — the real
    // inch spec is derived from placement3d.uv via the pattern (Phase 2).
    // 3D Studio: emits a STANDARD placement (zone box + art transform), so the
    // existing derivePlacement → real-inch dims / DPI / proof / tech-pack all
    // work natively — the 3D garment is just the editing surface.
    if (plateOn) {
      if (!plateP.length) return [];
      return plateP.map((q) => {
        const view: "front" | "back" = q.piece === 1 ? "front" : "back";
        const aspect = placementAspect(q, artAspect);
        const heightIn = Math.round((q.widthIn / aspect) * 1000) / 1000;
        const cal = plate?.manifest.views?.[view];
        const width = cal ? q.widthIn * cal.pxPerIn / cal.w : 0.4;
        const height = cal ? heightIn * cal.pxPerIn / cal.h : 0.4;
        const box = cal ? { x: (cal.cfX + (view === "front" ? 1 : -1) * q.fromCfIn * cal.pxPerIn) / cal.w - width / 2, y: (cal.hpsY + q.belowHpsIn * cal.pxPerIn) / cal.h, w: width, h: height, r: 0 } : { x: 0.3, y: 0.3, w: width, h: height, r: 0 };
        const fromCenterIn = view === "front" ? q.fromCfIn : -q.fromCfIn; // spec convention: + = screen right
        return {
          view, zoneId: q.id, zoneLabel: presets.find((pr) => pr.id === q.id)?.label ?? q.id,
          box, art: { ox: 0, oy: 0, sx: 1, sy: 1, r: q.rotDeg ?? 0 },
          // Each side prints in its own file colours. A palette inferred from
          // another side must never override the production original.
          method, maxColors, pantones: q.pantones, colors: q.pantones?.length || undefined, widthIn: q.widthIn, heightIn,
          artworkFileUrl: q.fileUrl ?? q.artUrl, artworkPreviewUrl: q.artUrl, artworkFileName: q.fileName ?? artworkName ?? undefined,
          spec3d: { widthIn: q.widthIn, heightIn, belowHpsIn: q.belowHpsIn, fromCenterIn, horizontal: horizontalLabel(fromCenterIn, view) },
        };
      });
    }
    if (use3dPlacement) {
      if (!place3d.length || !artworkUrl) return [];
      return place3d.map((p) => ({
        view: p.view,
        zoneId: p.zoneId,
        zoneLabel: p.zoneLabel,
        box: p.box,
        art: p.art,
        method,
        colors,
        pantones: pms,
        maxColors,
        artworkFileUrl: artworkUrl ?? undefined,
        artworkFileName: artworkName ?? undefined,
        // exact 3D-anchored spec (off the mesh surface) — production truth
        spec3d: p.spec3d ?? undefined,
      }));
    }
    const out: import("@/lib/types").ArtworkPlacement[] = savedPlacements.map((s) => ({
      view: s.view,
      zoneId: s.zoneId,
      zoneLabel: s.zoneLabel,
      box: s.box,
      art: s.art,
      method,
      colors,
      pantones: pms,
      maxColors,
      artworkFileUrl: s.artworkUrl,
      artworkFileName: s.artworkName ?? undefined,
    }));
    if (editorComplete && placement) {
      out.push({
        view,
        zoneId: placement.id,
        zoneLabel: placement.label,
        box: placement.box,
        art: artTransform,
        method,
        colors,
        pantones: pms,
        maxColors,
        artworkFileUrl: artworkUrl ?? undefined,
        artworkFileName: artworkName ?? undefined,
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorComplete, placement, view, artTransform, decoSelected, pantones, artworkUrl, artworkName, savedPlacements, use3dPlacement, place3d, zones, plateOn, plateP, artAspect, presets]);

  // Print-resolution QA: native art pixels spread across the REAL printed width
  // (derived from this SKU's calibration). Vectors skip it (scalable). <150 DPI
  // warns; <100 DPI blocks — it would print visibly blurry at that size.
  const printDpi = useMemo(() => {
    if (!artMeta || !placement) return null;
    const cal = calibration?.[view];
    if (!cal) return null;
    const d = derivePlacement(cal, placement.box, artTransform, view);
    if (!d.widthIn || d.widthIn <= 0) return null;
    return Math.round(artMeta.width / d.widthIn);
  }, [artMeta, placement, calibration, view, artTransform]);
  const dpi3d = use3dPlacement ? place3d.reduce<number | null>((m, p) => (p.dpi == null ? m : m == null ? p.dpi : Math.min(m, p.dpi)), null) : null;
  const dpiPlate = plateOn ? plateP.reduce<number | null>((m, q) => { if (q.isVector || !q.pixelWidth) return m; const d = Math.round(q.pixelWidth / q.widthIn); return m == null ? d : Math.min(m, d); }, null) : null;
  const effDpi = plateOn ? dpiPlate : use3dPlacement ? dpi3d : printDpi;
  const lowRes = effDpi != null && effDpi < 150;
  const blockRes = effDpi != null && effDpi < 100;

  function stepValue(s: Step) {
    if (s === "color") return variant?.colorLabel ?? "Choose colour";
    if (s === "fabric") return fabricOption?.label;
    if (s === "decoration") return decoSelected.map(d => d.label).join(", ") || (isPackaging ? "Choose finish" : "Choose method");
    if (s === "placement") {
      if (uploading) return "Uploading…";
      if (uploadError) return "Check file";
      if (plateBlocked) return "Adjust placement";
      if (blockRes) return "Replace file";
      if (placementCount > 1) return `${placementCount} placements`;
      if (plateOn && plateP.length) {
        return presets.find(p => p.id === plateP[0].id)?.label ?? (plateP[0].piece === 1 ? "Front" : "Back");
      }
      if (use3dPlacement && place3d.length) return place3d[0].zoneLabel;
      if (savedPlacements.length) return savedPlacements[0].zoneLabel;
      return artworkUrl && !plateOn ? placement?.label ?? "Choose position" : "Upload file";
    }
    if (s === "size") return belowMoq
      ? `Add ${(product.moq - qty).toLocaleString("en-US")} more`
      : `${qty.toLocaleString("en-US")} pieces`;
  }

  const [uploading, setUploading] = useState(false);
  const uploadController = useRef<AbortController | null>(null);
  useEffect(() => () => uploadController.current?.abort(), []);
  useEffect(() => {
    if (!plateOn || !draftLoaded || uploading || cartLineId || seed0 || bundle) return;
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(draftKey(product.slug), JSON.stringify(design)); } catch { /* local storage unavailable */ }
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [designKey, draftLoaded, uploading, cartLineId]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);

  // --- Configurator-stage motion: cursor parallax + ambient idle breathe ---
  const stageRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const [idle, setIdle] = useState(false);
  const idleTimer = useRef<number | null>(null);
  const resetIdle = useCallback(() => {
    setIdle(false);
    if (idleTimer.current) window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), 8000);
  }, []);
  useEffect(() => {
    resetIdle();
    return () => {
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
    };
  }, [resetIdle]);
  const onStagePointerMove = (e: React.PointerEvent) => {
    resetIdle();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2; // -1..1
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setTilt({ x: nx * 2, y: ny * -2 }); // ±2deg
  };
  const onStagePointerLeave = () => setTilt({ x: 0, y: 0 });

  const removeArtwork = () => {
    uploadController.current?.abort();
    setUploading(false);
    if (plateOn) {
      const kept = plateP.filter((q) => (q.piece === 1) !== (plateView === "front"));
      setPlateP(kept); setPlateActive(null); setUploadError(null);
      if (!kept.length) { setArtworkUrl(null); setArtworkSourceUrl(null); setArtworkName(null); setArtMeta(null); }
    } else { setArtworkUrl(null); setArtworkSourceUrl(null); setArtworkName(null); setArtMeta(null); }
    setUploadWarning(null);
    if (fileRef.current) fileRef.current.value = "";
  };

  const mirrorToBack = () => {
    if (!hasBack || !artworkUrl) return;
    setView("back");
    const backZone = zones.back.find((z) => z.id === "center-back") ?? zones.back[0];
    if (backZone) setPlacementId(backZone.id);
    setArtTransform({ ox: 0, oy: 0, sx: 1, sy: 1 });
  };

  // Suggest a method + Pantone inks from the artwork itself (only if the buyer
  // hasn't chosen yet). Few flat colours -> screen print; more -> embroidery;
  // photographic art -> left for our team to advise in the proof.
  const [artNote, setArtNote] = useState<string | null>(null);
  const suggestedFromArt = useRef(false); // the method/inks came from the file, not the buyer
  const suggestFromArt = async (url: string) => {
    const read = await readArtColours(url);
    if (!read) { setArtNote(null); return; }
    if (read.photo) { setArtNote("This artwork has photographic detail. Our team confirms the best method in your proof."); return; }
    if (decorationIds.length) return;
    const has = (id: string) => product.decorations.some((d) => d.id === id && d.isAvailable !== false);
    const method = read.colours.length <= 4 && has("screen_print") ? "screen_print" : has("embroidery") ? "embroidery" : null;
    if (!method) return;
    const cap = product.decorations.find((d) => d.id === method)?.maxColors ?? 8;
    const inks = [...new Map(read.colours.map((h) => nearestPms(h)).map((p) => [p.code, p])).values()].slice(0, cap);
    setDecorationIds([method]);
    setPantones(inks); // recorded on the order for production; the client doesn't pick inks
    suggestedFromArt.current = true;
    const label = product.decorations.find((d) => d.id === method)?.label ?? method;
    setArtNote(`${label} is selected. Change it under Decoration. Confirm colours on your proof.`);
  };

  const handleFile = async (file: File | undefined | null) => {
    if (!file || uploading) return;
    setUploadError(null); setUploadWarning(null); setSaveError(null);
    if (!["image/png", "image/jpeg", "image/webp", "application/pdf"].includes(file.type)) {
      setUploadError("Use PNG, JPG, WEBP or a single-page PDF."); return;
    }
    if (file.size > 4 * 1024 * 1024) { setUploadError("Use a file under 4 MB."); return; }
    const targetView = plateView;
    const controller = new AbortController(); uploadController.current = controller;
    setUploading(true);
    const timeout = window.setTimeout(() => controller.abort(), 60000);
    try {
      const fd = new FormData(); fd.append("file", file);
      const res = await fetch("/api/upload-artwork", { method: "POST", body: fd, signal: controller.signal });
      const data = await res.json().catch(() => ({})) as { url?: string; previewUrl?: string; error?: string; warning?: string; kind?: string; meta?: { width?: number; height?: number } };
      if (!res.ok || !data.url || !data.previewUrl) throw new Error(data.error ?? "Upload failed. Please try again.");
      // A replacement commits only once it has a usable image. The previous
      // artwork and placement survive a rejected, cancelled or failed upload.
      const image = new window.Image(); image.crossOrigin = "anonymous"; image.src = data.previewUrl; await image.decode();
      if (controller.signal.aborted) return;
      const meta = data.meta?.width && data.meta.height ? { width: data.meta.width, height: data.meta.height } : { width: image.naturalWidth, height: image.naturalHeight };
      setArtworkUrl(data.previewUrl); setArtworkSourceUrl(data.url); setArtworkName(file.name); setArtIsVector(data.kind === "vector"); setArtMeta(meta);
      setUploadWarning(data.warning ?? null);
      if (plateOn) {
        const piece = targetView === "front" ? 1 : 2;
        const current = plateP.find((p) => p.piece === piece);
        const pr = presets.find((p) => p.id === current?.id) ?? presets.find((p) => p.view === targetView);
        if (!pr) throw new Error("This view does not support artwork.");
        const next: PlatePlacement = { id: pr.id, piece, widthIn: current?.widthIn ?? pr.widthIn, belowHpsIn: current?.belowHpsIn ?? pr.belowHpsIn, fromCfIn: current?.fromCfIn ?? pr.fromCfIn,
          artUrl: data.previewUrl, fileUrl: data.url, fileName: file.name, pixelWidth: meta.width, pixelHeight: meta.height, isVector: data.kind === "vector" };
        setPlateP((all) => [...all.filter((p) => p.piece !== piece), next]);
        setPlateActive(pr.id); setPlateView(targetView);
      } else if (!placementId) setPlacementId(placements[0]?.id ?? null);
      rememberArt({ url: data.previewUrl, sourceUrl: data.url, name: file.name, meta, isVector: data.kind === "vector" });
      void suggestFromArt(data.previewUrl);
      analytics.artworkUploaded({ slug: product.slug, file: file.name, kind: data.kind ?? "unknown", low_res: Boolean(data.warning) });
    } catch (error) {
      setUploadError(controller.signal.aborted ? "Upload interrupted. Please try again." : error instanceof Error ? error.message : "Upload failed. Please try again.");
    } finally {
      clearTimeout(timeout); setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  function chooseRun(total: number) {
    setSizeQty(sizeRun(product.sizes, total, sizeMix, customRun.current));
  }

  function changeMix(mix: SizeMix) {
    if (mix === sizeMix) return;
    if (mix === "custom") customRun.current = sizeQty;
    else setSizeQty(sizeRun(product.sizes, Math.max(product.moq, qty), mix));
    setSizeMix(mix);
  }

  function setSize(size: string, n: number) {
    const next = { ...sizeQty, [size]: Math.max(0, n) };
    customRun.current = next;
    setSizeMix("custom");
    setSizeQty(next);
  }

  // Download the live preview as a PNG mockup. Flatten the 3D tilt first for a
  // clean capture; lazy-load html-to-image so it's off the main bundle.
  const handleDownload = async () => {
    if (!stageRef.current) return;
    setDownloading(true);
    setTilt({ x: 0, y: 0 });
    try {
      await new Promise((r) => setTimeout(r, 60));
      let dataUrl: string;
      if (plateOn) {
        const handle = studio ? studioRef.current : plateView === "front" ? frontHandle.current : backHandle.current;
        if (!handle) throw new Error("Preview is still loading.");
        const blob = await handle.exportPng();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a"); link.href = url;
        link.download = `${product.slug}-${variant?.colorLabel ?? "mockup"}-${shownSide}.png`.replace(/\s+/g, "-").toLowerCase();
        link.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
        return;
      } else if (is3d) {
        // WebGL: read the rendered frame straight off the canvas. Works because
        // the 3D Canvas is created with preserveDrawingBuffer (see Garment3D).
        const canvas = stageRef.current.querySelector("canvas");
        if (!canvas) throw new Error("no 3d canvas");
        dataUrl = canvas.toDataURL("image/png");
      } else {
        const { toPng } = await import("html-to-image");
        dataUrl = await toPng(stageRef.current, { pixelRatio: 2, cacheBust: true, backgroundColor: "#EEEAE3" });
      }
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `${product.slug}-${variant?.colorLabel ?? "mockup"}${is3d ? "-3d" : ""}.png`.replace(/\s+/g, "-").toLowerCase();
      a.click();
      analytics.track("mockup_downloaded", { slug: product.slug, mode: is3d ? "3d" : "2d" });
    } catch {
      toast("Could not download the mockup. Please wait for the preview and try again.");
    } finally {
      setDownloading(false);
    }
  };

  const savingOrder = useRef(false);
  const reviewFiles = useRef<Partial<Record<PlateView,Blob>>>({});
  const [views3d, setViews3d] = useState<Partial<Record<PlateView,string>>>({});
  const [rendering, setRendering] = useState(false);
  const reviewDesign = async () => {
    if (!studio) { setReviewOpen(true); return; }
    if (rendering || !studioRef.current) return;
    setRendering(true); setSaveError(null);
    try {
      const files: typeof reviewFiles.current = {};
      for (const q of plateP) {
        const v = q.piece === 1 ? "front" : "back";
        files[v] = await studioRef.current.snapshot(v);
      }
      setReviewZoom(false);
      setCloseUps({});
      reviewFiles.current = files;
      setViews3d(Object.fromEntries(Object.entries(files).map(([key, blob]) => [key, URL.createObjectURL(blob)])));
      setReviewOpen(true);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Could not render your proof. Try again.");
    } finally { setRendering(false); }
  };
  useEffect(() => () => { Object.values(views3d).forEach(url => URL.revokeObjectURL(url)); }, [views3d]);
  const snapshots = useRef<{ key: string; urls: Partial<Record<PlateView, string>> }>({ key: "", urls: {} });
  const handleAddToCart = async () => {
    if (cartLineId && !cartItems.some((item) => item.lineId === cartLineId)) { setSaveError("This item is no longer in your cart. Open the style from the shop to start a new order."); return; }
    if (belowMoq || !variant || submitting || savingOrder.current || blockRes || plateBlocked || uploading || !previewReady || (plateOn && (!plateP.length || !decoSelected.length))) return;
    savingOrder.current = true; setSubmitting(true); setSaveError(null);
    try {
      if (snapshots.current.key !== designKey) snapshots.current = { key: designKey, urls: {} };
      const mockupUrls: Partial<Record<PlateView, string>> = snapshots.current.urls;
      if (plateOn) {
        const views = availableViews.filter((v) => plateP.some((p) => (p.piece === 1) === (v === "front")));
        for (const v of views) {
          if (mockupUrls[v]) continue;
          const handle = v === "front" ? frontHandle.current : backHandle.current;
          const image = studio ? reviewFiles.current[v] : await handle?.exportWebp(1600);
          if (!image) throw new Error("Review this side again before saving.");
          const form = new FormData(); form.append("view", v); form.append("file", image, `${v}.webp`);
          const response = await fetch("/api/upload-mockup", { method: "POST", body: form, signal: AbortSignal.timeout(30000) });
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data.url) throw new Error(data.error ?? "Your mockup could not be saved. Please try again.");
          mockupUrls[v] = data.url;
        }
      }
    const decorationLabel = (decoSelected.length
      ? decoSelected.map((d) => d.label).join(" + ")
      : "Undecorated") + (wovenLabel ? " + Woven label" : "");
    const decorationLabelFull = decorationLabel + (placementCount > 1 ? ` · ${placementCount} placements` : "");
    analytics.addToCart({
      slug: product.slug, name: product.displayName, category: product.category,
      color: variant.colorLabel, decoration: decorationLabelFull, quantity: qty,
      unit_price: perUnit, value: subtotal,
    });
    const primary = allPlacements[0];
    const placementNotes = allPlacements.map((p, i) => {
      const head = `Placement ${i + 1}: ${p.zoneLabel}${p.view === "back" ? " (back)" : " (front)"}${i === 0 ? " · included" : ` · +${currency(EXTRA_PLACEMENT_ADDER)}/unit`}`;
      const box = `  Box: x=${p.box.x.toFixed(3)} y=${p.box.y.toFixed(3)} w=${p.box.w.toFixed(3)} h=${p.box.h.toFixed(3)}${p.box.r ? ` r=${Math.round(p.box.r)}°` : ""}`;
      const art = `  Art-in-box: ox=${p.art.ox.toFixed(3)} oy=${p.art.oy.toFixed(3)} sx=${p.art.sx.toFixed(3)} sy=${p.art.sy.toFixed(3)}${p.art.r ? ` r=${Math.round(p.art.r)}°` : ""}`;
      const file = p.artworkFileUrl ? `  Art file: ${p.artworkFileName ?? "uploaded"} (${p.artworkFileUrl})` : "";
      return [head, box, art, file].filter(Boolean).join("\n");
    });
    const saveItem = cartLineId ? (item: Omit<import("./CartProvider").CartItem, "lineId">) => updateItem(cartLineId, item) : addItem;
    saveItem({
      ...(plateOn ? { mockupUrls: { ...mockupUrls }, design } : {}),
      productId: product.id,
      slug: product.slug,
      displayName: product.displayName,
      skuCode: product.skuCode,
      variantId: variant.id,
      colorLabel: variant.colorLabel,
      colorHex: variant.colorHex,
      image: product.greyFront ?? variant.frontImage,
      decorationIds,
      decorationLabel: decorationLabelFull,
      sizeQty,
      quantity: qty,
      perUnitUsd: baseUnit,
      decorationAdderUsd: decorationAdder + wovenAdder + extraPlacementAdder + fabricAdder,
      subtotalUsd: round2(baseUnit * qty),
      totalUsd: subtotal,
      artworkFileName: primary?.artworkFileName ?? artworkName ?? "Artwork file pending",
      artworkFileUrl: primary?.artworkFileUrl ?? artworkUrl ?? undefined,
      artworkNotes: [
        ...(plateOn ? [] : placementNotes),
        ...(wovenLabel ? [`Woven label: ${wovenLabel.logoUrl ? `logo ${wovenLabel.logoName} (${wovenLabel.logoFileUrl ?? wovenLabel.logoUrl})` : `"${wovenLabel.text}"`} · label fabric ${wovenLabel.labelColor} · thread ${wovenLabel.thread} · inside neck${wovenLabel.logoTransform ? ` · logo box ox=${wovenLabel.logoTransform.ox.toFixed(2)} oy=${wovenLabel.logoTransform.oy.toFixed(2)} w=${wovenLabel.logoTransform.sx.toFixed(2)} h=${wovenLabel.logoTransform.sy.toFixed(2)}` : ""}`] : []),
      ].join("\n"),
      // Structured placement — primary threads to the tech pack/proof; the full
      // set rides along for multi-placement orders.
      artworkPlacement: primary,
      artworkPlacements: allPlacements.length ? allPlacements : undefined,
      wovenLabel: Boolean(wovenLabel),
      fabricOptionId: product.fabricOptions?.length ? fabricOptionId : undefined,
      fabricLabel: fabricOption?.label,
      fabricUpchargeUsd: fabricAdder,
    });
    setReviewOpen(false);
    toast(cartLineId ? "Your order is updated" : "Added to your order", { href: "/cart", cta: "View cart" });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save your design. Please try again.");
    } finally { savingOrder.current = false; setSubmitting(false); }
  };

  // BUNDLE MODE — same full payload as add-to-cart, but handed to the box (no
  // standalone cart line). Carries every feature + the seed to re-open for edit.
  const handleAddToBox = () => {
    if (!bundle || belowMoq || !variant || blockRes) return;
    const decorationLabel =
      (decoSelected.length ? decoSelected.map((d) => d.label).join(" + ") : "Undecorated") +
      (wovenLabel ? " + Woven label" : "");
    const decorationLabelFull = decorationLabel + (placementCount > 1 ? ` · ${placementCount} placements` : "");
    const primary = allPlacements[0];
    bundle.onUse({
      productId: product.id,
      slug: product.slug,
      displayName: product.displayName,
      skuCode: product.skuCode,
      variantId: variant.id,
      colorLabel: variant.colorLabel,
      colorHex: variant.colorHex,
      image: product.greyFront ?? variant.frontImage,
      decorationIds,
      decorationLabel: decorationLabelFull,
      sizeQty,
      quantity: qty,
      perUnitUsd: baseUnit,
      decorationAdderUsd: decorationAdder + wovenAdder + extraPlacementAdder + fabricAdder,
      subtotalUsd: round2(baseUnit * qty),
      totalUsd: subtotal,
      artworkFileName: primary?.artworkFileName ?? artworkName ?? "Artwork file pending",
      artworkFileUrl: primary?.artworkFileUrl ?? artworkUrl ?? undefined,
      artworkNotes:
        allPlacements
          .map((p, i) => `Placement ${i + 1}: ${p.zoneLabel}${p.view === "back" ? " (back)" : " (front)"}${i === 0 ? " · included" : " · +placement"}`)
          .join("\n") + (wovenLabel ? "\nWoven label: yes" : ""),
      artworkPlacement: primary,
      artworkPlacements: allPlacements.length ? allPlacements : undefined,
      wovenLabel: Boolean(wovenLabel),
      seed: {
        variantId: variant.id,
        decorationIds,
        pantones,
        view,
        zoneId: placementId ?? undefined,
        art: artTransform,
        artworkFileUrl: artworkUrl ?? undefined,
        artworkFileName: artworkName ?? undefined,
        sizeQty,
        extraPlacements: savedPlacements.length ? savedPlacements : undefined
      }
    });
  };

  // EDIT MODE — regenerate the existing order's proof from the adjusted config.
  const [done, setDone] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const handleUpdate = async () => {
    if (!editOrder || belowMoq || !variant || submitting || blockRes) return;
    setSubmitting(true);
    setUpdateError(null);
    const decorationLabel = decoSelected.length ? decoSelected.map((d) => d.label).join(" + ") : "Undecorated";
    const primary = allPlacements[0];
    try {
      const res = await fetch(`/api/orders/${editOrder.orderId}/update`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variantId: variant.id,
          colorLabel: variant.colorLabel,
          colorHex: variant.colorHex,
          decorationIds,
          decorationLabel,
          artworkFileUrl: primary?.artworkFileUrl ?? artworkUrl ?? undefined,
          artworkFileName: primary?.artworkFileName ?? artworkName ?? undefined,
          sizeBreakdown: sizeQty,
          quantity: qty,
          artworkPlacement: primary,
          artworkPlacements: allPlacements.length ? allPlacements : undefined,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        setUpdateError(d?.error || "Couldn't update. Try again.");
        setSubmitting(false);
        return;
      }
      setDone(true);
    } catch {
      setUpdateError("Couldn't update. Try again.");
      setSubmitting(false);
    }
  };

  // New orders go through a review first: the spec in plain words is what we produce.
  const [reviewOpen, setReviewOpen] = useState(false);
  // The pinned bar renders straight into <body>, outside every page wrapper, so no
  // later section (the footer) can ever paint over it.
  const [portalReady, setPortalReady] = useState(false);
  useEffect(() => setPortalReady(true), []);
  const [reviewZoom, setReviewZoom] = useState(false);
  const [closeUps, setCloseUps] = useState<Partial<Record<PlateView, string>>>({});
  const [loadingDetail, setLoadingDetail] = useState(false);
  const reviewRef = useRef<HTMLDivElement>(null);
  const detailRun = useRef(0);
  useEffect(() => () => { Object.values(closeUps).forEach(url => URL.revokeObjectURL(url)); }, [closeUps]);
  useEffect(() => {
    if (!reviewOpen) { detailRun.current++; setCloseUps({}); setLoadingDetail(false); }
  }, [reviewOpen]);
  const showCloseUp = async () => {
    if (!studio || Object.keys(closeUps).length) { setReviewZoom(true); return; }
    if (!studioRef.current || loadingDetail) return;
    const run = ++detailRun.current;
    setLoadingDetail(true);
    try {
      const images: [PlateView, Blob][] = [];
      for (const view of Object.keys(reviewFiles.current) as PlateView[]) {
        images.push([view, await studioRef.current.snapshot(view, true)]);
        if (run !== detailRun.current) return;
      }
      setCloseUps(Object.fromEntries(images.map(([v, blob]) => [v, URL.createObjectURL(blob)])));
      setReviewZoom(true);
    } catch {
      if (run === detailRun.current) toast("Could not render the detail. Try Close-up again.");
    } finally {
      if (run === detailRun.current) setLoadingDetail(false);
    }
  };
  const submittingRef = useRef(submitting); submittingRef.current = submitting;
  useEffect(() => {
    if (!reviewOpen) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    reviewRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submittingRef.current) { event.preventDefault(); setReviewOpen(false); }
      if (event.key !== "Tab") return;
      const controls = [...(reviewRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), [tabindex="0"]') ?? [])].filter((el) => el.getClientRects().length);
      if (!controls.length) { event.preventDefault(); return; }
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === reviewRef.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === reviewRef.current)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", onKey); trigger?.focus({ preventScroll: true }); };
  }, [reviewOpen]);

  const railId = useId();
  const reduceMotion = useReducedMotion();
  const [navigation, navigate] = useState<{ key: Step; top?: number } | null>(null);

  function showStep(key: Step, trigger?: HTMLButtonElement) {
    const collapse = trigger && step === key;
    navigate(collapse ? null : { key, top: trigger?.getBoundingClientRect().top });
    setStep(collapse ? null : key);
  }

  // Stabilise the heading as the previous section disappears. Start the
  // native scroll after the tap has finished so touch browsers honour it.
  useLayoutEffect(() => {
    if (!navigation) return;
    const el = document.getElementById(railId + navigation.key);
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    if (!bundle && navigation.top !== undefined && top < navigation.top - 1) {
      window.scrollBy({ top: top - navigation.top, behavior: "instant" });
    }
    const frame = requestAnimationFrame(() => {
      el.focus({ preventScroll: true });
      const behavior = reduceMotion ? "instant" : "smooth";
      if (bundle) {
        el.scrollIntoView({ block: "nearest", behavior });
        return;
      }
      const stage = viewer.current;
      const pinned = stage && window.matchMedia("(max-width: 900px)").matches && getComputedStyle(stage).position === "sticky";
      const header = document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0;
      const min = header + (pinned ? stage.offsetHeight : 0) + 8;
      const bottom = document.querySelector(".pdpx-bottombar")?.getBoundingClientRect().top ?? window.innerHeight;
      const max = Math.max(min, bottom - el.offsetHeight - 220);
      const here = el.getBoundingClientRect().top;
      const goal = pinned ? min : Math.min(max, Math.max(min, here));
      if (Math.abs(here - goal) > 1) window.scrollBy({ top: here - goal, behavior });
    });
    return () => cancelAnimationFrame(frame);
  }, [navigation, railId, reduceMotion, bundle]);

  if (done) {
    return (
      <section className="pdpx">
        <div className="pdpx-stage" style={{ textAlign: "center", padding: "64px 24px" }}>
          <p className="pdpx-eyebrow" style={{ color: "var(--color-terracotta)" }}>Updated</p>
          <h2 style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 28, textTransform: "uppercase", letterSpacing: "0.5px", margin: "10px 0 12px" }}>Fresh proof on the way</h2>
          <p style={{ fontSize: 16, lineHeight: 1.6, color: "var(--color-neutral)", maxWidth: 460, margin: "0 auto" }}>
            We&apos;ve saved your changes. The MOA team reviews them and prepares your updated proof. Nothing goes to production until you approve the new version.
          </p>
        </div>
      </section>
    );
  }

  // A single decision drives both the button text and its destination.
  const next: { key: Step; label: string } | null =
    plateOn && !plateP.length ? { key: "placement", label: "Add artwork" }
    : plateBlocked ? { key: "placement", label: fitTop ? fitLabel : fitWidth ? "Fit to " + fitWidth + " in" : "Adjust placement" }
    : blockRes ? { key: "placement", label: "Replace low-res art" }
    : plateOn && !decoSelected.length && product.decorations.length ? { key: "decoration", label: "Choose decoration" }
    : belowMoq && !bundle && !isPackaging ? { key: "size", label: "Adjust quantity" }
    : null;

  function onCta() {
    if (next) {
      if (next.key === "placement" && plateBlocked && invalidArt) {
        setPlateView(invalidArt.piece === 1 ? "front" : "back");
        setPlateActive(invalidArt.id);
        if (fitWidth) setPlateP(all => all.map(q => q.id === invalidArt.id
          ? { ...q, widthIn: fitWidth, belowHpsIn: fitTop ?? q.belowHpsIn } : q));
      } else if (next.key === "placement" && step === "placement" && fileRef.current) {
        fileRef.current.click();
        return;
      }
      showStep(next.key);
      return;
    }
    if (!previewReady || rendering || submitting || uploading) return;
    if (bundle) handleAddToBox();
    else if (editOrder) void handleUpdate();
    else void reviewDesign();
  }

  function reviewEdit(key: Step, label: string) {
    return <button type="button" className="rv-edit" aria-label={label} disabled={submitting}
      onClick={() => { setReviewOpen(false); showStep(key); }}>
      Edit
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.35">
        <path d="M1 11 2 8l7-7 2 2-7 7-3 1ZM7.5 2.5l2 2"/>
      </svg>
    </button>;
  }

  const buttonText = rendering ? "Rendering your design…"
    : uploading ? "Uploading artwork…"
    : submitting ? (editOrder ? "Updating proof…" : "Adding to order…")
    : next ? next.label
    : failedView ? "Reload preview to continue"
    : !previewReady ? "Preparing preview…"
    : bundle ? (bundle.editing ? "Save changes" : "Add to box")
    : editOrder ? "Update proof"
    : "Review order";

  const ctaButton = (className: string) => (
    <button type="button" className={className} onClick={onCta}
      disabled={rendering || submitting || uploading || (!previewReady && !next)}>
      <span key={buttonText}>{buttonText}</span>
      {!rendering && !submitting && !uploading && (previewReady || next) && (
        <svg width="17" height="14" viewBox="0 0 17 14" fill="none" aria-hidden="true">
          <path d="M0 7h15M9 1l6 6-6 6" stroke="currentColor" strokeWidth="1.65"/>
        </svg>
      )}
    </button>
  );

  return (
    <section className="pdpx">
      <div className={`pdpx-stage${expanded ? " is-expanded" : ""}`} ref={viewer}
        role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined} aria-label={expanded ? product.displayName + " in 3D" : undefined}>
        {studioOn ? <>
          <button type="button" ref={expandButton} className="studio-expand" hidden={expanded} disabled={!studioReady}
            aria-label="Expand 3D view" title="Expand 3D view" onClick={() => setInspection(plateView)}>
            <span>Details</span>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="M2 7V2h5m4 0h5v5m0 4v5h-5m-4 0H2v-5"/></svg>
          </button>
          {expanded ? <div className="studio-top">
            <div><strong>{product.displayName}</strong><span>{variant?.colorLabel}</span></div>
            <button type="button" onClick={() => studioRef.current?.fit(shownSide)}>Reset view</button>
            <button type="button" className="studio-close" aria-label="Close 3D view" title="Close" onClick={() => setInspection(null)}>
              <svg width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.6" aria-hidden><path d="m2 2 14 14M2 16 16 2"/></svg>
            </button>
          </div> : null}
        </> : null}
        <div className="pdpx-stage-toolbar">
          {plateOn && availableViews.length < 2 && !expanded ? <span aria-hidden /> : plateOn ? (
            <div className="pdpx-view-pills" role="tablist" aria-label="Garment view">
              {(expanded ? ["front", "back"] as const : availableViews).map((v) => (
                <button key={v} type="button" role="tab" aria-selected={shownSide === v} className={`pdpx-pill${shownSide === v ? " is-on" : ""}`}
                  onClick={() => {
                    studioRef.current?.fit(v);
                    if (expanded) setInspection(v); else setPlateView(v);
                  }}>
                  {v === "front" ? "Front" : "Back"}
                </button>
              ))}
            </div>
          ) : is3d ? (
            <span className="pdpx-eyebrow pdpx-eyebrow--muted">Drag to rotate</span>
          ) : hasBack ? (
            <div className="pdpx-view-pills" role="tablist" aria-label="Garment view">
              <button
                type="button"
                role="tab"
                aria-selected={view === "front"}
                className={`pdpx-pill${view === "front" ? " is-on" : ""}`}
                onClick={() => setView("front")}
              >
                Front
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "back"}
                className={`pdpx-pill${view === "back" ? " is-on" : ""}`}
                onClick={() => setView("back")}
              >
                Back
              </button>
            </div>
          ) : (
            <span className="pdpx-eyebrow pdpx-eyebrow--muted">{view} view</span>
          )}
          <button type="button" className="pdpx-download pdpx-download--icon" onClick={handleDownload} disabled={downloading || !previewReady || uploading} aria-label="Download image" title="Download image">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden><path d="M8 2v8M4.5 6.5L8 10l3.5-3.5M2.5 13.5h11" stroke="currentColor" strokeWidth="1.6" /></svg>
          </button>
        </div>

        <div
          ref={stageRef}
          className={`pdpx-canvas${downloading ? " is-capturing" : ""}${is3d ? " is-3d" : ""}`}
          onPointerMove={is3d || plateOn ? undefined : onStagePointerMove}
          onPointerLeave={is3d || plateOn ? undefined : onStagePointerLeave}
        >
          {plateOn ? (
            <>
            {studioOn && !studioReady ? (
              <div className="studio-loading" role="status" data-style={product.slug}>
                {poster && !plateList.length ? <div style={{ backgroundImage: `url(${plate!.base}/${poster})` }} /> : null}
                <span>Loading 3D</span>
              </div>
            ) : null}
            {studioOn ? (
              <div className={`pdpx-studio${studioReady ? " is-ready" : ""}`}>
                <GarmentStage
                  config={studio!} hex={variant?.colorHex || "#C9C4B8"} heather={/heather/i.test(variant?.colorLabel ?? "")}
                  placements={plateList} view={shownSide} expanded={expanded} onDetail={setDetail} editable={!expanded && step === "placement"} selectedId={activeP?.id}
                  badIds={expanded ? [] : plateList.filter((q) => plateChecks[q.id] && !plateChecks[q.id].ok).map((q) => q.id)}
                  onChange={(next) => setPlateP((all) => all.map((q) => next.find((n) => n.id === q.id) ?? q))}
                  onSelect={setPlateActive} onFacing={(v) => { if (expanded) setInspection(v); else if (availableViews.includes(v)) setPlateView(v); }}
                  onReady={() => { setStudioReady(true); setLoadedKey(textureKey); }}
                  onError={() => { setInspection(null); setStudioFailed(true); setStudioReady(false); setLoadedKey(null); }}
                  handleRef={studioRef} label={`${product.displayName}, ${variant?.colorLabel}`}
                />
                <div className="pdpx-zoom" role="group" aria-label="Zoom">
                  <button type="button" onClick={() => studioRef.current?.zoom(0.72)} aria-label="Zoom in"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M7 2v10M2 7h10" stroke="currentColor" strokeWidth="1.5" /></svg></button>
                  <button type="button" onClick={() => studioRef.current?.zoom(1.4)} aria-label="Zoom out"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M2 7h10" stroke="currentColor" strokeWidth="1.5" /></svg></button>
                </div>
              </div>
            ) : null}
            {studio && !studioOn ? <div role="alert" className="studio-retry">3D preview interrupted. Your design is saved in this browser. <button type="button" onClick={() => setStudioFailed(false)}>Reload 3D</button></div> : null}
            {!studio ? <div className="pdpx-canvas-plate">
              {availableViews.map((v) => (
                <div key={v} className={`pdpx-plate-view${plateView === v ? " is-visible" : ""}`} aria-hidden={plateView !== v} inert={plateView !== v}>
                  <PlateComposite
                    base={plate!.base} colour={plateColour} tint={plateTint} heather={/heather/i.test(variant?.colorLabel ?? "")} clearanceIn={["headwear", "bag", "accessory"].includes(product.category) ? 0.4 : 0.75} view={v} manifest={plate!.manifest}
                    placements={plateList.filter((q) => (q.piece === 1) === (v === "front"))}
                    onChange={(next) => setPlateP((all) => all.map((q) => next.find((n) => n.id === q.id) ?? q))}
                    onCheck={(checks) => setPlateChecks((prev) => ({ ...prev, ...checks }))}
                    onSelect={setPlateActive} selectedId={activeP?.id}
                    onStatus={(status) => setPlateStatuses((prev) => prev[v]?.key === renderKey && prev[v]?.status === status ? prev : { ...prev, [v]: { key: renderKey, status } })}
                    renderKey={renderKey} exportRef={v === "front" ? frontHandle : backHandle} label={`${product.displayName}, ${variant?.colorLabel}`}
                    guides={step === "placement" && plateView === v}
                  />
                </div>
              ))}
            </div> : null}
            </>
          ) : placing3d && artworkUrl && modelUrl && !plateOn ? (
            <div className="pdpx-canvas-3d">
              <Garment3DDecoratorClient url={modelUrl} artUrl={artworkUrl} hex={variant?.colorHex || "#C9C4B8"} zones={zones.front} backZones={zones.back} artPxWidth={artMeta?.width} model3d={calibration?.model3d} method={decoSelected.map((d) => d.label).join(" + ") || undefined} initialPlacements={place3d} preset={preset} hideZoneChips={presets.length > 0} onChange={setPlace3d} />
            </div>
          ) : is3d && modelUrl ? (
            <div className="pdpx-canvas-3d">
              {place3d.length && artworkUrl ? (
                /* Keep the placed artwork on the garment across all other steps. */
                <Garment3DPreviewClient url={modelUrl} hex={variant?.colorHex || "#C9C4B8"} artUrl={artworkUrl} placements={place3d} />
              ) : (
                <Garment3DClient url={modelUrl} hex={variant?.colorHex} showSwatches={false} />
              )}
            </div>
          ) : (
          <div
            className="pdpx-canvas-tilt"
            style={{ transform: `perspective(1400px) rotateY(${tilt.x}deg) rotateX(${tilt.y}deg)` }}
          >
            <div className={`pdpx-canvas-breathe${idle ? " is-breathing" : ""}`}>
              <span className="pdpx-ground-shadow" aria-hidden />
              <span className={`pdpx-view-layer${view === "front" ? " is-on" : ""}`}>
                {/* The PDP's LCP — the initial front stage shot loads eagerly. */}
                <ProductShot product={product} variant={variant} view="front" priority sizes="(max-width: 900px) 92vw, 700px" />
              </span>
              {hasBack ? (
                <span className={`pdpx-view-layer${view === "back" ? " is-on" : ""}`}>
                  <ProductShot product={product} variant={variant} view="back" sizes="(max-width: 900px) 92vw, 700px" />
                </span>
              ) : null}
              {/* Saved placements on this view — static (the editor above is the
                  one you're actively positioning). */}
              {savedPlacements
                .filter((s) => s.view === view)
                .map((s) => (
                  <span
                    key={s.id}
                    className="pdpx-place-box pdpx-place-box--saved"
                    style={{
                      left: `${s.box.x * 100}%`,
                      top: `${s.box.y * 100}%`,
                      width: `${s.box.w * 100}%`,
                      height: `${s.box.h * 100}%`,
                      transform: `rotate(${s.box.r ?? 0}deg)`,
                      transformOrigin: "center center"
                    }}
                  >
                    <span
                      className="pdpx-art-static"
                      style={{
                        left: `${s.art.ox * 100}%`,
                        top: `${s.art.oy * 100}%`,
                        width: `${s.art.sx * 100}%`,
                        height: `${s.art.sy * 100}%`,
                        transform: `rotate(${s.art.r ?? 0}deg)`,
                        transformOrigin: "center center",
                        backgroundImage: `url("${s.artworkUrl}")`
                      }}
                    />
                  </span>
                ))}
              {artworkUrl && placement ? (
                <span
                  className="pdpx-place-box"
                  style={{
                    left: `${placement.box.x * 100}%`,
                    top: `${placement.box.y * 100}%`,
                    width: `${placement.box.w * 100}%`,
                    height: `${placement.box.h * 100}%`,
                    transform: `rotate(${placement.box.r ?? 0}deg)`,
                    transformOrigin: "center center"
                  }}
                >
                  <DraggableArt url={artworkUrl} transform={artTransform} onChange={setArtTransform} />
                </span>
              ) : null}
            </div>
          </div>
          )}
        </div>

        {!reviewOpen && saveError ? <p role="alert" className="pdpx-save-error">{saveError}</p> : null}
        {failedView ? <p className="pdpx-save-error" role="alert">The {failedView} preview needs to reload. <button type="button" className="pdpx-active-remove" onClick={() => setPlateView(failedView)}>Open {failedView}</button></p> : null}
        {expanded && studio?.details.length ? (
          <div className="studio-inspect" role="group" aria-label={product.displayName + " close-ups"}>
            {previewReady && plateList.length > 0 &&
              <button className="inspect-art" type="button" onClick={() => studioRef.current?.inspectArt(artworkSide)}>Artwork</button>}
            {studio.details.map((shot) =>
              <button key={shot.label} type="button" onClick={() => studioRef.current?.inspect(shot)}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" aria-hidden>
                  <circle cx="6.5" cy="6.5" r="5.35"/><path d="m10.4 10.4 4.55 4.55M4 6.5h5M6.5 4v5"/>
                </svg>
                {shot.label}
              </button>
            )}
          </div>
        ) : null}
        <p className="pdpx-shotnote">
          {expanded ? (detail ? "Drag to move · reset to turn" : "Drag to turn · zoom for detail") : studioOn
            ? `${variant?.colorLabel} · ${step === "placement" && plateList.length ? "drag the artwork to move it, drag the garment to turn it" : "drag to turn"}`
            : is3d
            ? `3D preview, ${variant?.colorLabel} · drag to rotate, scroll to zoom`
            : `Live preview, ${variant?.colorLabel}${placement ? ` · ${placement.label}` : ""}`}
        </p>
      </div>

      <aside className="pdpx-rail">
        <div className="pdpx-rail-head">
          <p className="pdpx-style">Style {product.skuCode}</p>
          <h1 className="pdpx-title">{product.displayName}</h1>
          {product.volumePricing && !bundle && !editOrder && (
            <RunPrice tiers={product.priceTiers} unit={displayUnit} quantity={qty} today={today} leadTimeDays={product.leadTimeDays} included={lowestMethod?.label} onChange={chooseRun} />
          )}
          <p className="pdpx-lede">{product.headline}</p>
          {draftLoaded && plateOn && (draftMessage || plateP.length > 0) ? <p className="pdpx-draft" role="status">{draftMessage ?? "Your design saves in this browser"}</p> : null}
        </div>

        <div className="pdpx-steps">
          {visibleSteps.map(s => {
            const open = step === s.key;
            const id = railId + s.key;
            const attention = (s.key === "size" && belowMoq) || (s.key === "placement" && (uploadError || blockRes || plateBlocked));
            return (
              <div key={s.key} className={`pdpx-step${open ? " is-open" : ""}`}>
                <button
                  type="button" id={id} className="pdpx-step-head"
                  aria-expanded={open} aria-controls={id + "-panel"}
                  aria-labelledby={id + "-name"} aria-describedby={id + "-value"}
                  onClick={event => showStep(s.key, event.currentTarget)}
                >
                  <span className="pdpx-step-copy">
                    <span className="pdpx-step-label" id={id + "-name"}>{s.label}</span>
                    <span className="pdpx-step-summary" data-attention={!!attention} id={id + "-value"}>
                      {s.key === "color" && variant && <i aria-hidden style={{ background: variant.colorHex }} />}
                      {stepValue(s.key)}
                    </span>
                  </span>
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.75">
                    <path d="M1 9h16"/><path d="M9 1v16"/>
                  </svg>
                </button>

                <div id={id + "-panel"} role="region" aria-labelledby={id + "-name"} inert={!open}
                  hidden={!open && step !== null}>
                <AnimatePresence initial={false}>
                {open && (
                  <motion.div
                    style={{ overflow: "hidden" }}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: reduceMotion ? 0 : 0.32, ease: [0.22, 1, 0.36, 1] }}
                  >
                  <div className="pdpx-step-body">
                    {s.key === "color" ? (
                      <div className="pdpx-colors">
                        {product.variants.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            className={`pdpx-colourcard${variantId === v.id ? " is-on" : ""}`}
                            aria-label={v.colorLabel}
                            aria-pressed={variantId === v.id}
                            onClick={() => { setVariantId(v.id); analytics.variantSelected({ slug: product.slug, color: v.colorLabel }); }}
                          >
                            <span className={`pdpx-colourcard-chip${/heather/i.test(v.colorLabel) ? " is-heather" : ""}`} style={{ backgroundColor: v.colorHex }} />
                            <span className="pdpx-colourcard-name">{v.colorLabel}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}

                    {s.key === "fabric" ? (
                      <div className="pdpx-fabrics">
                        {product.fabricOptions?.map((o) => {
                          const on = o.id === fabricOptionId;
                          return (
                            <button
                              key={o.id}
                              type="button"
                              className={`pdpx-fabric${on ? " is-on" : ""}`}
                              onClick={() => setFabricOptionId(o.id)}
                            >
                              <span className="pdpx-fabric-tier">{o.tier}</span>
                              <span className="pdpx-fabric-name">{o.label}</span>
                              <span className="pdpx-fabric-comp">
                                {o.composition}
                                {o.weight ? ` · ${o.weight}` : ""}
                                {o.liner ? ` · ${o.liner}` : ""}
                              </span>
                              <span className="pdpx-fabric-price">
                                {o.upchargeUsd > 0 ? `+${currency(o.upchargeUsd)}/unit` : "Included"}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {s.key === "decoration" ? (
                      <div className="pdpx-decos">
                        {product.decorations.filter(d => d.isAvailable !== false).map((d) => {
                          const on = decorationIds.includes(d.id);
                          return (
                            <button
                              key={d.id}
                              type="button"
                              className={`pdpx-deco${on ? " is-on" : ""}`}
                              aria-pressed={on}
                              onClick={() => {
                                if (!on) analytics.decorationSelected({ slug: product.slug, method: d.label });
                                // One decoration method per order line: picking one replaces the other.
                                setDecorationIds(on ? [] : [d.id]);
                              }}
                            >
                              {METHOD_MEDIA[d.id] ? (
                                <span className="pdpx-deco-shot">
                                  <Image src={METHOD_MEDIA[d.id]!.image} alt="" width={800} height={800} sizes="96px" />
                                </span>
                              ) : null}
                              <span className="pdpx-deco-text">
                                <strong>{d.label}</strong>
                                <em>{d.description}</em>
                              </span>
                              <span className="pdpx-deco-adder">{d.perUnitAdderUsd ? "+" + currency(d.perUnitAdderUsd) + "/unit" : "Included"}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}

                    {s.key === "placement" ? (
                      <div className="pdpx-place">
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp,application/pdf"
                          aria-label="Artwork file"
                          tabIndex={-1}
                          className="pdpx-file"
                          onChange={(e) => handleFile(e.target.files?.[0])}
                        />
                        {lastArt && !artworkUrl ? (
                          <div className="pdpx-reuse">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img className="pdpx-reuse-thumb" src={lastArt.url} alt="" />
                            <span className="pdpx-reuse-text">
                              <strong>Use the same artwork</strong>
                              <span>{lastArt.name}, with the same method, inks and placement.</span>
                            </span>
                            <button type="button" className="pdpx-reuse-btn" onClick={() => applyLastArt(lastArt)}>Use it</button>
                          </div>
                        ) : null}
                        <button
                          type="button"
                          className={`pdpx-drop${dragOver ? " is-dragover" : ""}`}
                          onClick={() => fileRef.current?.click()}
                          disabled={uploading}
                          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                          onDragEnter={(e) => { e.preventDefault(); setDragOver(true); }}
                          onDragLeave={() => setDragOver(false)}
                          onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files?.[0]); }}
                        >
                          <svg className="pdpx-upload-icon" width="21" height="21" viewBox="0 0 21 21" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
                            <path d="M10.5 14V2m-5 5 5-5 5 5M2 13v6h17v-6"/>
                          </svg>
                          <span className="pdpx-drop-eyebrow">{plateOn ? `${plateView} artwork` : "Your artwork"}</span>
                          <span className="pdpx-drop-cta">
                            {uploading ? "Preparing artwork..." : plateOn ? activeP?.fileName ?? "Upload artwork" : artworkName ?? "Upload artwork"}
                          </span>
                          <span className={`pdpx-drop-hint${uploadError ? " is-error" : uploadWarning && artworkUrl && !uploading ? " is-warn" : artworkUrl && !uploading ? " is-ok" : ""}`}>
                            {uploadError
                              ? uploadError
                              : uploadWarning && artworkUrl && !uploading
                              ? uploadWarning
                              : artworkUrl && !uploading
                              ? "Artwork uploaded"
                              : "PNG, JPG, WebP or single-page PDF up to 4 MB."}
                          </span>
                        </button>
                        {plateOn && activeP ? <div className="pdpx-art-actions"><button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}>Replace {plateView} artwork</button><button type="button" onClick={removeArtwork} disabled={uploading}>Remove</button></div> : null}
                        {plateOn && !activeP && plateP.length ? <button type="button" className="pdpx-reuse-btn" onClick={() => { const pr = presets.find((p) => p.view === plateView); if (pr) addPlatePreset(pr); }}>Use the same artwork on the {plateView}</button> : null}

                        {use3dPlacement || plateOn ? (
                          artworkUrl && presets.length ? (
                            <div className="pdpx-presets">
                              <p className="pdpx-place-label">{plateOn ? "Where it prints" : "Placement"}</p>
                              {plateOn ? (
                                <div className="pdpx-areas">
                                  {(["front", "back"] as const).filter((ar) => presets.some((p) => p.view === ar)).map((area) => {
                                    const opts = presets.filter((p) => p.view === area);
                                    const chosenIds = plateP.filter((q) => opts.some((o) => o.id === q.id)).map((q) => q.id);

                                    // Back row choices: each print on its own, plus back neck with a back print.
                                    const choices: { key: string; label: string; ids: string[] }[] = [
                                      ...opts.map((o) => ({ key: o.id, label: o.label, ids: [o.id] })),
                                    ];
                                    const isOn = (ids: string[]) => ids.length === chosenIds.length && ids.every((i) => chosenIds.includes(i));
                                    const choose = (ids: string[]) => {
                                      setPlateP((l) => l.filter((q) => !opts.some((o) => o.id === q.id)));
                                      ids.forEach((id) => { const pr = opts.find((o) => o.id === id); if (pr) addPlatePreset(pr); });
                                      setPlateView(area);
                                      if (ids.length) setPlateActive(ids[ids.length - 1]);
                                    };
                                    const cal = (matched && plate!.manifest.studioViews?.[area]) ?? plate!.manifest.views?.[area];
                                    const areaArt = plateP.find((q) => (q.piece === 1) === (area === "front"));
                                    const areaAspect = areaArt?.pixelWidth && areaArt.pixelHeight ? areaArt.pixelWidth / areaArt.pixelHeight : areaArt?.aspect ?? artAspect;
                                    const card = matched?.[area] ?? (area === "front" ? plate!.manifest.card : plate!.manifest.cardBack);
                                    const source = card ?? `${area}.webp${plate!.manifest.v ? `?v=${plate!.manifest.v}` : ""}`;
                                    const thumb = (ids: string[]) => (
                                      <span className="pdpx-area-thumb" style={cal ? { backgroundImage: `url(${plate!.base}/${source})` } : undefined}>
                                        {cal ? ids.map((id) => {
                                          const p = opts.find((o) => o.id === id)!;
                                          const ppi = cal.pxPerIn, w = p.widthIn * ppi, h = w / areaAspect;
                                          const cx = cal.cfX + (area === "front" ? 1 : -1) * p.fromCfIn * ppi, top = cal.hpsY + p.belowHpsIn * ppi;
                                          return <i key={id} style={{ left: `${((cx - w / 2) / cal.w) * 100}%`, top: `${(top / cal.h) * 100}%`, width: `${(w / cal.w) * 100}%`, height: `${(h / cal.h) * 100}%` }} />;
                                        }) : null}
                                      </span>
                                    );
                                    return (
                                      <div key={area} className="pdpx-area" role="radiogroup" aria-label={AREA_LABEL[area]}>
                                        <p className="pdpx-area-name">{AREA_LABEL[area]}</p>
                                        <div className="pdpx-area-opts">
                                          <button type="button" role="radio" aria-checked={!chosenIds.length} className={`pdpx-area-opt${!chosenIds.length ? " is-on" : ""}`} onClick={() => choose([])}>
                                            <span className="pdpx-area-thumb pdpx-area-thumb--none" />
                                            <span className="pdpx-area-label">None</span>
                                          </button>
                                          {choices.map((c) => (
                                            <button key={c.key} type="button" role="radio" aria-checked={isOn(c.ids)} className={`pdpx-area-opt${isOn(c.ids) ? " is-on" : ""}`} onClick={() => choose(c.ids)}>
                                              {thumb(c.ids)}
                                              <span className="pdpx-area-label">{c.label}</span>
                                            </button>
                                          ))}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : (
                              <div className="pdpx-preset-list" role="group" aria-label="Placement">
                                {presets.map((p) => (
                                  <button key={p.id} type="button" className={`pdpx-preset${preset?.id === p.id ? " is-on" : ""}`} onClick={() => applyPreset3d(p)}>
                                    <span className="pdpx-preset-name">{p.label}</span>
                                    <span className="pdpx-preset-spec">{presetSpec(p)}</span>
                                  </button>
                                ))}
                              </div>
                              )}
                              {plateOn && activeP ? (
                                <div className="pdpx-active">
                                  <div className="pdpx-active-head">
                                    <strong>{presets.find((pr) => pr.id === activeP.id)?.label ?? "Placement"}</strong>
                                    <button type="button" className="pdpx-active-remove" onClick={() => { setPlateP((l) => l.filter((q) => q.id !== activeP.id)); setPlateChecks(({ [activeP.id]: _drop, ...rest }) => rest); setPlateActive(null); }}>Remove</button>
                                  </div>
                                  <label className="pdpx-width">
                                    <span>Width</span>
                                    <input type="range" min={0.5} max={14} step={0.125} value={activeP.widthIn} onChange={(e) => setPlateP((l) => l.map((q) => (q.id === activeP.id ? { ...q, widthIn: +e.target.value } : q)))} />
                                    <em>{activeP.widthIn} in</em>
                                  </label>
                                  <label className="pdpx-width">
                                    <span>Position</span>
                                    <input type="range" min={0.5} max={20} step={0.125} value={activeP.belowHpsIn} aria-label={["headwear", "bag", "accessory"].includes(product.category) ? "Distance below the top" : "Distance below the shoulder"} onChange={(e) => setPlateP((l) => l.map((q) => (q.id === activeP.id ? { ...q, belowHpsIn: +e.target.value } : q)))} />
                                    <em>{activeP.belowHpsIn} in</em>
                                  </label>
                                  <details className="pdpx-pms">
                                    <summary>{activeP.pantones?.length ? activeP.pantones.map(c=>c.code).join(", ") : "Specify Pantone colours"}</summary>
                                    <p className="pdpx-slider-hint">Choose the colours in this file or leave them for proof review. The preview keeps your original colours.</p>
                                    <div>
                                      {PMS_PALETTE.map(color => {
                                        const selected = activeP.pantones ?? [];
                                        const on = selected.some(c => c.code === color.code);
                                        return <button key={color.code} type="button" aria-pressed={on} disabled={!on && selected.length >= (decoSelected[0]?.maxColors ?? 12)}
                                          onClick={() => setPlateP(all => all.map(q => q.id !== activeP.id ? q : { ...q, pantones: on ? selected.filter(c => c.code !== color.code) : [...selected, color] }))}>
                                          <i style={{background:color.hex}} />{color.code.replace("PANTONE ", "")}{on ? " ✓" : ""}
                                        </button>;
                                      })}
                                    </div>
                                  </details>
                                  <div className="pdpx-art-actions">{!(product.slug.endsWith("-jacket") && activeP.piece === 1) && <button type="button" onClick={() => setPlateP((all) => all.map((q) => q.id === activeP.id ? { ...q, fromCfIn: 0 } : q))}>Centre artwork</button>}<button type="button" onClick={() => { const pr = presets.find((p) => p.id === activeP.id); if (pr) addPlatePreset(pr); }}>Reset placement</button></div>
                                  <p className="pdpx-slider-hint">{["headwear", "bag", "accessory"].includes(product.category) ? "Position is measured down from the top of the product body." : "Position is measured down from the top of the shoulder."}</p>
                                  <p className={`pdpx-printable${plateChecks[activeP.id] && !plateChecks[activeP.id].ok ? " is-bad" : ""}`}>
                                    {plateChecks[activeP.id] && !plateChecks[activeP.id].ok ? [plateChecks[activeP.id].reason, activeP.id === invalidArt?.id && fitTop ? `${fitLabel} sets the top edge ${fitTop} in below the ${product.slug === "work-jacket" ? "shoulder" : "top"}${fitWidth !== activeP.widthIn ? ` and changes the width to ${fitWidth} in` : ""}.` : ""].join(" ") : `Fits the preview. ${activeP.widthIn} in wide, ${activeP.belowHpsIn} in below the ${["headwear","bag","accessory"].includes(product.category) ? "top" : "shoulder"}, ${activeP.fromCfIn === 0 ? "centred" : `${Math.abs(activeP.fromCfIn)} in wearer's ${activeP.fromCfIn > 0 ? "left" : "right"}`}.`}
                                  </p>
                                </div>
                              ) : null}
                              <p className="pdpx-place-hint">{plateOn ? "One print per area. Drag the artwork on the garment to fine tune it." : "Drag the artwork on the garment to fine tune it. Save a placement to add another one."}</p>
                              {artNote ? <p className="pdpx-art-note">{artNote}</p> : null}
                            </div>
                          ) : (
                            <p className="pdpx-place-hint">
                              {artworkUrl ? "Drag the artwork on the garment to place it." : "Upload a file to preview its size and position."}
                            </p>
                          )
                        ) : (
                          <>
                        <p className="pdpx-place-label">Step 02, Location</p>
                        {placements.length === 0 ? (
                          <p className="pdpx-place-hint">
                            Placement options for this {view} are being finalised. We only show locations we can spec to the inch. More open up as each style is calibrated.
                          </p>
                        ) : (
                          <div className="pdpx-locs">
                            {placements.map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                className={`pdpx-loc${placementId === p.id ? " is-on" : ""}`}
                                onClick={() => setPlacementId(p.id)}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        )}
                        {artworkUrl ? (
                          <>
                            <p className="pdpx-place-hint">
                              Drag to reposition, corners to resize, top circle to rotate. The dashed outline is the
                              maximum print area. MOA finalises the spec during artwork QA.
                            </p>
                            <div className="pdpx-place-actions">
                              {hasBack && view === "front" ? (
                                <button type="button" className="pdpx-link" onClick={mirrorToBack}>
                                  Mirror to back
                                </button>
                              ) : null}
                              <button type="button" className="pdpx-link pdpx-link--danger" onClick={removeArtwork}>
                                Remove artwork
                              </button>
                            </div>
                          </>
                        ) : (
                          <p className="pdpx-place-hint">Drop a file above to see it on the garment.</p>
                        )}

                        {/* Multi-placement — bank the current location, build more.
                            First placement is included; each extra is a flat add-on. */}
                        <div className="pdpx-places-multi">
                          {savedPlacements.length > 0 ? (
                            <ul className="pdpx-saved-list">
                              {savedPlacements.map((s) => (
                                <li key={s.id} className="pdpx-saved-chip">
                                  <span
                                    className="pdpx-saved-thumb"
                                    style={{ backgroundImage: `url("${s.artworkUrl}")` }}
                                    aria-hidden
                                  />
                                  <span className="pdpx-saved-meta">
                                    <strong>{s.zoneLabel}</strong>
                                    <em>{s.view === "back" ? "Back" : "Front"}</em>
                                  </span>
                                  <button
                                    type="button"
                                    className="pdpx-saved-x"
                                    onClick={() => removeSavedPlacement(s.id)}
                                    aria-label={`Remove ${s.zoneLabel}`}
                                  >
                                    ✕
                                  </button>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                          <button
                            type="button"
                            className="pdpx-add-placement"
                            disabled={!editorComplete}
                            onClick={saveCurrentPlacement}
                          >
                            <span className="pdpx-add-placement-label">+ Save &amp; add another placement</span>
                            <span className="pdpx-add-placement-price">+{currency(EXTRA_PLACEMENT_ADDER)}/unit each</span>
                          </button>
                          <p className="pdpx-place-hint">
                            {editorComplete
                              ? `Bank this location, then put a different graphic on the back, a sleeve, or anywhere we can spec. First placement included; each extra +${currency(EXTRA_PLACEMENT_ADDER)}/unit.`
                              : `Want it in more than one spot? Add artwork + a location above, then save it to start another. First placement included; each extra +${currency(EXTRA_PLACEMENT_ADDER)}/unit.`}
                          </p>
                        </div>
                          </>
                        )}
                      </div>
                    ) : null}

                    {s.key === "size" ? (() => {
                      const tiers = [...product.priceTiers].sort((x, y) => x.minQty - y.minQty);
                      const next = tiers.find((t) => t.minQty > qty);
                      const bump = (n: number) => chooseRun(Math.max(product.moq, qty + n));
                      return (
                      <div className="pdpx-size pdpx-size2">
                        <div className="pdpx-ladder" role="group" aria-label="Price per unit by quantity">
                          {tiers.map((t) => {
                            const active = product.volumePricing ? qty === t.minQty : qty >= t.minQty && (t.maxQty == null || qty <= t.maxQty);
                            return (
                              <button type="button" key={t.minQty} className={`pdpx-rung${active ? " is-on" : ""}`} onClick={() => chooseRun(t.minQty)} aria-pressed={active}>
                                <strong>{currency(round2(t.perUnitUsd + displayUnit - baseUnit))}</strong>
                                <span>{t.minQty}{product.volumePricing ? "" : t.maxQty ? `-${t.maxQty}` : "+"}</span>
                              </button>
                            );
                          })}
                        </div>
                        {next ? (
                          <p className="pdpx-nudge">Add {(next.minQty - qty).toLocaleString()} more for {currency(round2(next.perUnitUsd + displayUnit - baseUnit))} per unit.</p>
                        ) : null}

                        {product.sizes.length > 1 ? (
                          <div className="pdpx-sizerow-wrap">
                            <div className="pdpx-sizerow-head">
                              <span className="pdpx-place-label">Size mix</span>
                              <span className="pdpx-mix" role="group" aria-label="Size mix">
                                {([["curve", "Popular"], ["even", "Equal"], ["custom", "Custom"]] as const).map(([k, label]) => (
                                  <button key={k} type="button" aria-pressed={sizeMix === k} className={sizeMix === k ? "is-on" : undefined} onClick={() => changeMix(k)}>{label}</button>
                                ))}
                              </span>
                            </div>
                            <p className="pdpx-mix-note">{sizeMix === "curve" ? "More pieces in M and L." : sizeMix === "even" ? "Split as evenly as possible across sizes." : "Edit each size below. Changing the total keeps your proportions."}</p>
                            <div className="pdpx-sizerow" style={{ gridTemplateColumns: `repeat(${product.sizes.length}, minmax(0, 1fr))` }}>
                              {product.sizes.map((size) => (
                                <label key={size} className="pdpx-sizebox">
                                  <span>{size}</span>
                                  <input type="number" inputMode="numeric" min={0} step={1} value={sizeQty[size] ?? 0} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setSize(size, parseInt(e.target.value || "0", 10) || 0)} aria-label={`${size} units`} />
                                </label>
                              ))}
                            </div>
                          </div>
                        ) : null}
                        <div className="pdpx-total-row">
                          <span className="pdpx-total-label">
                            <strong>{qty.toLocaleString()} units</strong>
                            <em className={belowMoq ? "is-warn" : undefined}>{belowMoq ? `${(product.moq - qty).toLocaleString()} more to reach the ${product.moq} minimum` : `${product.moq} piece minimum met`}</em>
                          </span>
                          <div className="pdpx-stepper pdpx-stepper--lg">
                            <button type="button" aria-label="Fewer" onClick={() => bump(-10)} disabled={qty <= product.moq}>
                              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 7h8" stroke="currentColor" strokeWidth="1.8" /></svg>
                            </button>
                            <input type="number" min={product.moq} step={1} value={qty || ""} onChange={(e) => chooseRun(parseInt(e.target.value || "0", 10) || 0)} aria-label="Total units" />
                            <button type="button" aria-label="More" onClick={() => bump(10)}>
                              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 7h8M7 3v8" stroke="currentColor" strokeWidth="1.8" /></svg>
                            </button>
                          </div>
                        </div>
                      </div>
                      );
                    })() : null}
                  </div>
                  </motion.div>
                )}
                </AnimatePresence>
                </div>
              </div>
            );
          })}
        </div>

        <div className="pdpx-extras">
          {(!product.volumePricing || bundle || editOrder) && <div className="pdpx-eta">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden><rect x="1.5" y="3" width="13" height="11.5" rx="2" stroke="currentColor" strokeWidth="1.4" /><path d="M1.5 6.5h13M5 1.5v3M11 1.5v3" stroke="currentColor" strokeWidth="1.4" /></svg>
            <span><strong>Estimated delivery in {deliveryTime}</strong><em>From proof approval{delivery.pauseDays ? ", including the Chinese New Year break" : ""}</em></span>
          </div>}

          {/* Woven-label add-on: garments only (boxes/packaging don't take labels) */}
          {supportsNeckLabel ? (
            <div className={`pdpx-addon${wovenLabel ? " is-on" : ""}`}>
              <span className="pdpx-addon-swatch" style={{ background: wovenLabel?.labelColor ?? "#1E1E1E" }} aria-hidden>
                {wovenLabel?.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={wovenLabel.logoUrl} alt="" />
                ) : (
                  <i style={{ color: wovenLabel?.thread ?? "#EEEAE3" }}>{(wovenLabel?.text || "MOA").slice(0, 10)}</i>
                )}
              </span>
              <span className="pdpx-addon-text">
                <strong>Woven label</strong>
                <em>{wovenLabel ? (wovenLabel.text ? `Added: ${wovenLabel.text}` : "Added with your logo") : "Your brand, sewn in at the neck"}</em>
              </span>
              <span className="pdpx-addon-price">+{currency(WOVEN_LABEL_ADDER)}</span>
              <button type="button" className="pdpx-addon-btn" onClick={() => setWovenOpen(true)}>{wovenLabel ? "Edit" : "Add"}</button>
            </div>
          ) : null}
        </div>

        <div className="pdpx-foot">
          <div className="pdpx-breakdown">
            {decoSelected.length > 0 || wovenLabel || fabricAdder > 0 || extraPlacementCount > 0 || starting ? (
              <>
                <div className="pdpx-breakdown-row">
                  <span>Base unit</span>
                  <span>{currency(baseUnit)}</span>
                </div>
                {fabricAdder ? <div className="pdpx-breakdown-row pdpx-breakdown-row--adder"><span>+ {fabricOption?.label}</span><span>+{currency(fabricAdder)}</span></div> : null}
                {starting ? <div className="pdpx-breakdown-row pdpx-breakdown-row--adder"><span>{starting.perUnitAdderUsd ? "+ Decoration from" : "Standard decoration"}</span><span>{starting.perUnitAdderUsd ? "+" + currency(starting.perUnitAdderUsd) : "Included"}</span></div> : null}
                {decoSelected.map((d) => (
                  <div key={d.id} className="pdpx-breakdown-row pdpx-breakdown-row--adder">
                    <span>{d.perUnitAdderUsd ? "+ " : ""}{d.label}</span>
                    <span>{d.perUnitAdderUsd ? "+" + currency(d.perUnitAdderUsd) : "Included"}</span>
                  </div>
                ))}
                {extraPlacementCount > 0 ? (
                  <div className="pdpx-breakdown-row pdpx-breakdown-row--adder">
                    <span>+ {extraPlacementCount} extra placement{extraPlacementCount > 1 ? "s" : ""}</span>
                    <span>+{currency(extraPlacementAdder)}</span>
                  </div>
                ) : null}
                {wovenLabel ? (
                  <div className="pdpx-breakdown-row pdpx-breakdown-row--adder">
                    <span>+ Woven label</span>
                    <span>+{currency(WOVEN_LABEL_ADDER)}</span>
                  </div>
                ) : null}
                <div className="pdpx-breakdown-row pdpx-breakdown-row--sum">
                  <span>Per unit · {qty.toLocaleString()} units</span>
                  <span>{currency(displayUnit)}</span>
                </div>
              </>
            ) : (
              <div className="pdpx-breakdown-row pdpx-breakdown-row--sum">
                <span>Per unit · {qty.toLocaleString()} units</span>
                <span>{currency(displayUnit)}</span>
              </div>
            )}
          </div>
          <div className="pdpx-price">
            <span className="pdpx-from">Subtotal</span>
            <strong className="pdpx-total">{displayTotal}</strong>
          </div>

          {effDpi != null && (lowRes || blockRes) ? (
            <p className="pdpx-foot-note" style={{ color: blockRes ? "var(--color-terracotta)" : "var(--color-warning)", fontWeight: 700 }}>
              {blockRes
                ? `Artwork is too low-resolution for this print size (~${effDpi} DPI). Make the print smaller, or upload a higher-res image or a vector PDF.`
                : `Low resolution at this size (~${effDpi} DPI). It may look soft. A higher-res image or vector prints sharper.`}
            </p>
          ) : null}
          {bundle || editOrder ? ctaButton("pdpx-cta") : null}
          {updateError ? <p className="pdpx-foot-note" style={{ color: "var(--color-terracotta)" }}>{updateError}</p> : null}

        </div>
      </aside>

      {/* The one pinned bar on every screen size: what you picked, price, and the CTA. */}
{portalReady ? createPortal(
      <div className="pdpx-bottombar" aria-hidden={false}>
        <div className="pdpx-bottombar-inner">
          <div className="pdpx-bb-cell">
            <span>Style</span>
            <strong>{product.skuCode}</strong>
          </div>
          <div className="pdpx-bb-cell">
            <span>Colour</span>
            <strong>
              <span className="pdpx-bb-dot" style={{ background: variant?.colorHex }} />
              {variant?.colorLabel}
            </strong>
          </div>
          {plateOn && placementCount > 0 ? (
            <div className="pdpx-bb-cell pdpx-bb-cell--hide-sm">
              <span>Artwork</span>
              <strong>{stepValue("placement")}</strong>
            </div>
          ) : (use3dPlacement ? place3d.length > 0 && artworkUrl : placement) ? (
            <div className="pdpx-bb-cell pdpx-bb-cell--hide-sm">
              <span>Placement</span>
              <strong>{use3dPlacement ? [...new Set(place3d.map((p) => p.zoneLabel))].join(" + ") : placement?.label}</strong>
            </div>
          ) : null}
          {decoSelected.length ? (
            <div className="pdpx-bb-cell pdpx-bb-cell--hide-sm">
              <span>Decoration</span>
              <strong>{decoSelected.map((d) => d.label).join(" + ")}</strong>
            </div>
          ) : null}
          <div className="pdpx-bb-cell pdpx-bb-cell--right">
            <span>{qty.toLocaleString("en-US")} pieces <span className="pdpx-price-each">at {currency(displayUnit)} each</span></span>
            <strong className="pdpx-bb-price" aria-live="polite">{displayTotal}</strong>
          </div>
          {ctaButton("pdpx-bb-cta")}
        </div>
      </div>,
        document.body
      ) : null}


      {reviewOpen ? (() => {
        const views = (["front", "back"] as const).filter((v) => plateP.some((q) => (q.piece === 1) === (v === "front")));
        const shown: ("front" | "back")[] = views.length ? [...views] : ["front"];
        const methodLabel = decoSelected[0]?.label ?? "Our team advises in the proof";
        // Zoom origin for the close-up: centre of the first print on that view.
        // Close-up: render the plate larger (sharp, real pixels) and centre the print.
        const ZOOM = 2.6;
        const zoomStyle = (v: "front" | "back"): React.CSSProperties => {
          if (studio || !reviewZoom) return { width: "100%", left: 0, top: 0 };
          const q = plateP.find((x) => (x.piece === 1) === (v === "front"));
          const cal = plate?.manifest.views?.[v];
          if (!q || !cal) return { width: "100%", left: 0, top: 0 };
          const ppi = cal.pxPerIn;
          const fx = (cal.cfX + (v === "front" ? 1 : -1) * q.fromCfIn * ppi) / cal.w;
          const qAspect = q.pixelWidth && q.pixelHeight ? q.pixelWidth / q.pixelHeight : q.aspect ?? artAspect;
          const fy = (cal.hpsY + (q.belowHpsIn + q.widthIn / qAspect / 2) * ppi) / cal.h;
          const clamp = (f: number) => Math.min(Math.max(f, 0.5 / ZOOM), 1 - 0.5 / ZOOM);
          return { width: `${ZOOM * 100}%`, left: `${50 - clamp(fx) * ZOOM * 100}%`, top: `${50 - clamp(fy) * ZOOM * 100}%` };
        };
        const sideWords = (q: PlatePlacement) => q.fromCfIn === 0 ? "centred"
          : `${Math.abs(q.fromCfIn)} in to the wearer’s ${q.fromCfIn > 0 ? "left" : "right"}`;
        return (
        createPortal(<div ref={reviewRef} tabIndex={-1} className="rv" role="dialog" aria-modal="true" aria-label="Review your order" onClick={() => { if (!submitting) setReviewOpen(false); }}>
          <div className="rv-card" onClick={(e) => e.stopPropagation()}>
            <button className="rv-close" type="button" disabled={submitting} aria-label="Close review" onClick={() => setReviewOpen(false)}>
              <svg aria-hidden width="18" height="18" viewBox="0 0 18 18" stroke="currentColor" strokeWidth="1.6">
                <path d="m2 2 14 14M2 16 16 2" />
              </svg>
            </button>
            <div className={`rv-stage${shown.length > 1 ? " is-two" : ""}${reviewZoom ? " is-zoom" : ""}`}>
              {plateOn ? shown.map((v) => (
                <figure key={v} className="rv-view">
                  <div className="rv-zoom" style={zoomStyle(v)}>
                    {views3d[v] ? <img src={reviewZoom && closeUps[v] ? closeUps[v] : views3d[v]} alt={product.displayName + " " + v + (reviewZoom ? " artwork detail" : "")} style={{ width: "100%", height: "auto", display: "block" }} /> : <PlateComposite base={plate!.base} colour={plateColour} tint={plateTint} heather={/heather/i.test(variant?.colorLabel ?? "")} clearanceIn={["headwear", "bag", "accessory"].includes(product.category) ? 0.4 : 0.75} view={v} manifest={plate!.manifest} placements={plateList.filter((q) => (q.piece === 1) === (v === "front"))} guides={false} />}
                  </div>
                  <figcaption>{v === "front" ? "Front" : "Back"}</figcaption>
                </figure>
              )) : (
                <figure className="rv-view">{modelUrl && artworkUrl && place3d.length ? <Garment3DPreviewClient url={modelUrl} hex={variant?.colorHex || "#C9C4B8"} artUrl={artworkUrl} placements={place3d} /> : <ProductShot product={product} variant={variant} view={view} />}</figure>
              )}
              {plateOn && plateP.length ? (
                <div className="rv-stage-tools" role="tablist" aria-label="View">
                  <button type="button" role="tab" aria-selected={!reviewZoom} className={!reviewZoom ? "is-on" : undefined} onClick={() => { detailRun.current++; setLoadingDetail(false); setReviewZoom(false); }}>Full</button>
                  <button type="button" role="tab" aria-selected={reviewZoom} className={reviewZoom ? "is-on" : undefined} onClick={showCloseUp} disabled={loadingDetail}>{loadingDetail ? "Rendering..." : "Close-up"}</button>
                </div>
              ) : null}
            </div>

            <div className="rv-side">
              <div className="rv-head">
                <p className="rv-eyebrow">Your order</p>
                <h2 className="rv-title">{product.displayName}</h2>
                <div className="rv-row">
                  <p className="rv-colour"><span style={{ background: variant?.colorHex }} aria-hidden />{variant?.colorLabel}</p>
                  {reviewEdit("color", "Edit colour")}
                </div>
              </div>

              <section className="rv-block">
                <div className="rv-row">
                  <p className="rv-label">Decoration</p>
                  {reviewEdit("decoration", "Edit decoration")}
                </div>
                {plateOn && plateP.length ? plateP.map((q) => (
                  <div key={q.id} className="rv-print">
                    <div className="rv-row">
                      <strong>{presets.find((p) => p.id === q.id)?.label ?? (q.piece === 1 ? "Front" : "Back")}</strong>
                      <button type="button" className="rv-edit" disabled={submitting} onClick={() => {
                        setPlateActive(q.id);
                        setPlateView(q.piece === 1 ? "front" : "back");
                        setReviewOpen(false);
                        showStep("placement");
                      }}>Edit artwork</button>
                    </div>
                    <span>{methodLabel} · {q.widthIn} × {Number((q.widthIn / placementAspect(q, artAspect)).toFixed(3))} in</span>
                    <span>{q.belowHpsIn} in below the {["headwear","bag","accessory"].includes(product.category) ? "top" : "shoulder"} · {sideWords(q)}</span>
                    <span>{q.pantones?.length ? q.pantones.map(c=>c.code).join(", ") : "Colours to confirm on proof"}</span>
                  </div>
                )) : allPlacements.length ? allPlacements.map((pl, i) => (
                  <div key={i} className="rv-print"><strong>{pl.zoneLabel}</strong><span>{pl.spec3d ? `${pl.spec3d.widthIn} in wide, ` : ""}{methodLabel.toLowerCase()}</span></div>
                )) : <div className="rv-print"><strong>No artwork yet</strong><span>Add artwork before ordering.</span></div>}
                {wovenLabel ? <div className="rv-print"><strong>Woven label</strong><span>{wovenLabel.text ? `${wovenLabel.text}, ` : ""}sewn in at the neck</span></div> : null}
              </section>

              <section className="rv-block">
                <div className="rv-row">
                  <p className="rv-label">Sizes</p>
                  {reviewEdit("size", "Edit sizes")}
                </div>
                <div className="rv-sizes">
                  {product.sizes.filter((z) => (sizeQty[z] ?? 0) > 0).map((z) => (
                    <span key={z}><em>{z}</em><b>{sizeQty[z]}</b></span>
                  ))}
                </div>
              </section>

              <section className="rv-price">
                <div><span>{qty.toLocaleString()} units at {currency(perUnit)}</span><strong>{currency(subtotal)}</strong></div>
              </section>

              <ol className="rv-steps">
                <li className="is-now"><b>1</b><span>{byQuote ? "Request a quote from your cart" : "Checkout and pay"}</span></li>
                <li><b>2</b><span>{byQuote ? "Confirm pricing and pay" : "Proof in one business day"}</span></li>
                <li><b>3</b><span>Approve the proof</span></li>
                <li><b>4</b><span>Estimated delivery {deliveryTime} after approval</span></li>
              </ol>

              <button type="button" className="rv-cta" onClick={() => void handleAddToCart()} disabled={submitting || !previewReady || plateBlocked || blockRes || uploading}>
                <span>{submitting ? "Saving your design..." : cartLineId ? "Update order" : "Add to order"}</span><span>{currency(subtotal)}</span>
              </button>
              {saveError ? <p className="pdpx-save-error" role="alert">{saveError}</p> : null}
              <button type="button" className="rv-back" disabled={submitting} onClick={() => setReviewOpen(false)}>
                <svg width="14" height="14" viewBox="0 0 14 14" stroke="currentColor" fill="none" strokeWidth="1.5" aria-hidden><path d="M13 7H1m5 5L1 7l5-5"/></svg>
                Back to editing
              </button>
            </div>
          </div>
        </div>, document.body)
        );
      })() : null}

      <WovenLabelModal
        open={wovenOpen}
        initial={wovenLabel}
        adderUsd={WOVEN_LABEL_ADDER}
        onClose={() => setWovenOpen(false)}
        onSave={(label) => { setWovenLabel(label); setWovenOpen(false); analytics.track("woven_label_added", { slug: product.slug }); }}
        onRemove={() => { setWovenLabel(null); setWovenOpen(false); }}
      />
    </section>
  );
}
