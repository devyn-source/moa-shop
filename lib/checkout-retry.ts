import { createHash } from "node:crypto";
import { getOrderById, getCheckoutOrders } from "./store";
import { activeCheckoutMode, matchesStripeSession } from "./express-payment-mode";
import { sandboxToken } from "./express-payment";
import { getStripe } from "./stripe";

// Concurrent requests on different workers contend on the first order's primary
// key. Never create a second payment after a response gets lost.
export function attemptLineId(payload: string, position: number) {
  const hex = createHash("sha256").update(payload).update("/"+position).digest("hex");
  return [hex.slice(0,8),hex.slice(8,12),"4"+hex.slice(13,16),"a"+hex.slice(17,20),hex.slice(20,32)].join("-");
}
const busy = new Set<string>();
export async function oncePerCart(payload: string, email: string, count: number, origin: string, run: (ids:string[])=>Promise<Response>) {
  const ids = Array.from({length:count},(_,i)=>attemptLineId(payload,i)), key = ids[0];
  const pending = () => Response.json({error:"We’re saving this order. Wait a few seconds and try again."},{status:409});
  if (busy.has(key)) return pending();
  busy.add(key);
  try {
    const first = await getOrderById(key);
    if (!first) return await run(ids);
    if (first.contactEmail!==email || first.status==="cancelled") return Response.json({error:"This checkout closed. Review the cart and try again.",resetAttempt:true},{status:409});
    const mode = activeCheckoutMode();
    if (first.checkoutMode!==mode || first.checkoutId!==key) return pending();
    const orders = await getCheckoutOrders(key);
    if (orders.length!==count || !ids.every(id=>orders.some(o=>o.id===id && o.contactEmail===email && o.checkoutMode===mode && o.status!=="cancelled"))) return pending();
    if (orders.every(o=>o.fulfillment?.catalogOrderId)) return Response.json({url:origin+"/orders"});
    if (mode==="express_sandbox") return Response.json({url:origin+"/checkout/payment?checkout="+key+"&token="+sandboxToken(key)});
    if (!first.stripeSessionId || !orders.every(o=>o.stripeSessionId===first.stripeSessionId)) return pending();
    const session = await getStripe().checkout.sessions.retrieve(first.stripeSessionId);
    if (!matchesStripeSession(session, mode) || session.metadata?.expressCheckoutId !== key) return pending();
    if (session.status==="expired") return Response.json({error:"Payment expired. Please try again.",resetAttempt:true},{status:409});
    return Response.json({url:session.url || origin+"/orders"});
  } finally { busy.delete(key); }
}
