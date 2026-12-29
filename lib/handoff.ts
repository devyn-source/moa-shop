// Joins a staff order to the shop's own records: which factory each line routes
// to, and whether its spec is locked. When a customer approves the last proof and
// every spec is locked, the factory handoff prepares itself. Preparing is an
// internal record: nothing is sent to a factory from here.
import { randomUUID } from "node:crypto";
import type { StaffOrder } from "@/app/admin/fulfillment/types";
import { staffService } from "./express-staff";
import { routeFactory } from "./factory-routing";
import { getCatalogSpec } from "./garment-spec-store";
import { isPassportLocked, reviewBurden } from "./garment-spec";
import { getOrderById, getProductById } from "./store";

export const AUTO_ACTOR = "automatic@shop.magnumopus.agency"; // shown in the order history

export async function routingFor(lines: StaffOrder["lines"]): Promise<NonNullable<StaffOrder["routing"]>> {
  const rows = await Promise.all(lines.map(async (line) => {
    try {
      const order = await getOrderById(line.ref), product = order && (await getProductById(order.productId));
      const route = product && routeFactory(product.slug, line.qty), spec = product && (await getCatalogSpec(product.slug));
      if (!route || !spec) return null;
      const { assumed, questions } = reviewBurden(spec);
      return [line.ref, { factory: route.factory.name, why: route.why, artCount: order?.artworkPlacements?.length, ready: isPassportLocked(spec), toConfirm: assumed + questions }] as const;
    } catch { return null; } // routing is a suggestion; the order still opens without it
  }));
  return Object.fromEntries(rows.filter((r) => r !== null));
}

// Adds routing to a staff service reply without touching anything else in it.
export async function withRouting(reply: Response): Promise<Response> {
  if (!reply.ok) return reply;
  const data = (await reply.json()) as { order?: StaffOrder };
  if (data.order?.lines?.length) data.order.routing = await routingFor(data.order.lines);
  return Response.json(data, { status: reply.status, headers: { "Cache-Control": "private, no-store" } });
}

export async function prepareIfReady(number: string): Promise<boolean> {
  const reply = await staffService(number);
  if (!reply.ok) return false;
  const { order } = (await reply.json()) as { order?: StaffOrder };
  if (!order?.approved || order.mode === "live" || !order.paid || order.cancelled || order.fulfillment || !order.lines.length) return false;
  const routing = await routingFor(order.lines), factories: Record<string, string> = {};
  for (const line of order.lines) {
    const r = routing[line.ref];
    if (!line.sku_id || !r?.ready) return false;
    factories[line.sku_id] = r.factory;
  }
  return (await staffService(undefined, { kind: "fulfillment", number, version: 0, operationId: randomUUID(), change: { action: "prepare", factories } }, AUTO_ACTOR)).ok;
}
