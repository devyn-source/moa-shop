// Server-side transport for the existing isolated Express service.
import { liveShop, SHOP_SERVICE } from "./express-payment-mode";

export async function staffService(number?: string, command?: unknown, actor?: string) {
  const base = (process.env.MOAOS_EXPRESS_URL || "").replace(/\/$/, "");
  const live = liveShop();
  if ((!live && process.env.EXPRESS_SANDBOX !== "1") || base !== SHOP_SERVICE || !process.env.EXPRESS_SECRET) {
    return Response.json({ error: "Staff service is not configured" }, { status: 503 });
  }
  if (live && command && (!actor || typeof command !== "object" || !("kind" in command) || command.kind !== "proof")) {
    return Response.json({ error: "Only customer proof review is enabled for paid orders." }, { status: 403 });
  }
  try {
    const response = await fetch(`${base}/api/express/staff${number ? `?number=${encodeURIComponent(number)}` : ""}`, {
      method: command ? "POST" : "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json", "x-express-secret": process.env.EXPRESS_SECRET, ...(actor ? { "x-express-operator": actor } : {}) },
      ...(command ? { body: JSON.stringify(command) } : {}),
    });
    const data = await response.json();
    const mode = data.order ? data.order.mode : data.mode;
    if (response.ok && (live ? mode !== "live" : mode != null && mode !== "sandbox")) {
      return Response.json({ error: "Order service mode mismatch." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
    }
    return Response.json(data, { status: response.status, headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Connection interrupted. Reload the order to check whether the update saved before trying again." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}
