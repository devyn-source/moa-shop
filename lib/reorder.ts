import { calculateOrderPrice } from "./pricing";
import type { CartItem } from "@/components/CartProvider";
import type { CatalogProduct, ShopOrder } from "@/lib/types";

// Rebuild a past order's exact config into a reorderable cart item. Carries the
// bundle fields so a whole PR Box can be re-added together (see ReorderBundleButton).
export function reorderFrom(order: ShopOrder, product: CatalogProduct | undefined): Omit<CartItem, "lineId"> | null {
  if (!product) return null;
  const variant = product.variants.find((v) => v.id === order.variantId);
  if (!variant || variant.isAvailable===false) return null;
  const placements = order.artworkPlacements ?? (order.artworkPlacement ? [order.artworkPlacement] : []);
  const express = order.fulfillment?.mode==="express";
  if (express && (!order.mockupUrls || !placements.length || placements.some(p=>!p.spec3d || !p.artworkFileUrl || !p.artworkPreviewUrl) || !order.sizeBreakdown || order.quantity<product.moq ||
      order.decorationIds.some(id=>!product.decorations.some(m=>m.id===id && m.isAvailable!==false)) ||
      (order.fabricOptionId && !product.fabricOptions?.some(f=>f.id===order.fabricOptionId)))) return null;
  const price = calculateOrderPrice(product,order.quantity,order.decorationIds,{placementCount:placements.length,wovenLabel:order.wovenLabel,fabricOptionId:order.fabricOptionId});
  const design: CartItem["design"] = express && !order.wovenLabel ? {
    version:1, savedAt:Date.now(),slug:product.slug,variantId:order.variantId,decorationIds:order.decorationIds,
    sizeQty:order.sizeBreakdown!,fabricOptionId:order.fabricOptionId,
    placements:placements.map(p=>({id:p.zoneId,piece:p.view==="front"?1:2,artUrl:p.artworkPreviewUrl!,fileUrl:p.artworkFileUrl,fileName:p.artworkFileName,
      widthIn:p.spec3d!.widthIn, belowHpsIn:p.spec3d!.belowHpsIn,fromCfIn:(p.view==="front"?1:-1)*p.spec3d!.fromCenterIn,
      aspect:p.spec3d!.widthIn/p.spec3d!.heightIn,pantones:p.pantones,
      isVector:/\.pdf$/i.test(p.artworkFileName??"")})),
  } : undefined;
  return {
    design, mockupUrls:order.mockupUrls, artworkPlacements:placements, wovenLabel:order.wovenLabel,
    fabricOptionId:order.fabricOptionId, fabricLabel:order.fabricLabel, fabricUpchargeUsd:price.fabricAdderUsd,
    productId: order.productId,
    slug: product.slug,
    displayName: product.displayName,
    skuCode: product.skuCode,
    variantId: order.variantId,
    colorLabel: variant?.colorLabel ?? "",
    colorHex: variant?.colorHex,
    image: product.greyFront ?? variant?.frontImage,
    decorationIds: order.decorationIds as string[],
    decorationLabel: product.decorations.filter((d) => order.decorationIds.includes(d.id)).map((d) => d.label).join(" + ") || "Undecorated",
    sizeQty: order.sizeBreakdown ?? {},
    quantity: order.quantity,
    perUnitUsd: order.bundleId ? order.perUnitUsd : price.perUnitUsd,
    decorationAdderUsd: order.bundleId ? order.decorationAdderUsd : price.decorationAdderUsd,
    subtotalUsd: order.bundleId ? order.subtotalUsd : price.subtotalUsd,
    totalUsd: order.bundleId ? order.totalUsd : price.totalUsd,
    artworkFileName: order.artworkFileName,
    artworkFileUrl: order.artworkFileUrl,
    artworkNotes: order.artworkNotes,
    artworkPlacement: order.artworkPlacement,
    ...(order.bundleId
      ? { bundleId: order.bundleId, bundleLabel: order.bundleLabel, bundleRole: order.bundleRole, bundleDiscountUsd: order.bundleDiscountUsd }
      : {})
  };
}
