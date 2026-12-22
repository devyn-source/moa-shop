import type { StaffOrder } from "@/app/admin/fulfillment/types";
import { staffService } from "./express-staff";
import type { ShopOrder } from "./types";

// Staff service also requires the isolated sandbox and the no-send switch.
// Publish the reviewed design once. Revisions always need new evidence.
export function initialProof(order: StaffOrder, saved: ShopOrder[]) {
  if (order.mode !== "sandbox" || !order.paid || order.cancelled || order.approved || order.rounds.length ||
    !saved.length || saved.length !== order.lines.length || new Set(order.lines.map(l => l.ref)).size !== saved.length) return null;
  const items = [];
  for (const line of order.lines) {
    const o = saved.find(row => row.id === line.ref);
    if (!o || !o.sizeBreakdown || o.checkoutMode !== "express_sandbox" || o.refundStatus || o.status === "cancelled" || !line.sku_id ||
      line.qty !== o.quantity || !o.proofUrl || !o.artworkPlacements?.length) return null;
    const spec = order.specs[line.sku_id];
    const run = spec?.split("\n").find(s=>s.startsWith("Size run: "))?.slice(10).split(", ") ?? [];
    const sizeEntries = Object.entries(o.sizeBreakdown).filter(([,n])=>n>0);
    if (!spec?.includes(o.orderNumber) || !spec.includes(o.proofUrl) || run.length!==sizeEntries.length ||
        sizeEntries.some(([size, count])=>!run.includes(`${size} ${count}`)) ||
        o.artworkPlacements.some(p => {
          const s = p.spec3d;
          if (!s || ![s.widthIn,s.heightIn,s.belowHpsIn,s.fromCenterIn].every(Number.isFinite)) return true;
          const back = p.view==="back", datum=back ? "CB" : "CF";
          const offset = s.fromCenterIn===0 ? `centred on ${datum}` :
            `${Math.abs(s.fromCenterIn)} in from ${datum}, wearer's ${(s.fromCenterIn>0)!==back?"left":"right"}`;
          const placement = spec.split("\n").find(l=>l.startsWith(`${p.zoneLabel} (${p.view}): ${s.widthIn} in wide x ${s.heightIn} in tall, ${s.belowHpsIn} in below `));
          return !placement?.includes(offset) || !p.method || !placement.includes(p.method) ||
            !p.pantones?.length || p.pantones.some(color=>!placement.includes(color.code));
        }) ||
        o.artworkPlacements.some(p=>!p.artworkFileUrl || !spec.includes(p.artworkFileUrl))) return null;
    const mockups = o.artworkPlacements.map(p => o.mockupUrls?.[p.view]);
    if (mockups.some(url => !url)) return null;
    items.push({ skuId: line.sku_id, mockups, spec });
  }
  return { kind: "proof", number: order.number, expectedRound: 1, specsChecked: true, items };
}

export async function publishSandboxProof(number: string, saved: ShopOrder[]) {
  if (process.env.EXPRESS_SANDBOX !== "1") return;
  const response = await staffService(number);
  if (!response.ok) throw Error("Proof service unavailable");
  const { order } = await response.json();
  if (order?.number !== number) return;
  const command = initialProof(order, saved);
  if (command) {
    const r = await staffService(undefined, command, "automatic@shop.magnumopus.agency");
    if (!r.ok && r.status !== 409) throw Error("Proof needs review");
  }
}
