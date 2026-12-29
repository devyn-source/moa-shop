export type ExpressCheckoutMode = "express_sandbox" | "express_stripe" | "express_stripe_test";
export const SHOP_ORIGIN = "https://shop.magnumopus.agency";
export const SHOP_SERVICE = "https://moa-shop-express-service.vercel.app";
export const SHOP_WEBHOOK = SHOP_ORIGIN + "/api/webhooks/stripe";
export function stripeTestMode() { return process.env.EXPRESS_STRIPE_TEST === "1"; }
export function backendSandbox() { return process.env.EXPRESS_SANDBOX === "1" || stripeTestMode(); }
// Pausing intake must leave existing payments, proofs and refunds recoverable.
export function liveShop() {
  return process.env.EXPRESS_CHECKOUT === "1" && process.env.VERCEL_ENV === "production" &&
    process.env.EXPRESS_SANDBOX === "0" && !stripeTestMode() &&
    process.env.MOAOS_EXPRESS_URL?.replace(/\/$/, "") === SHOP_SERVICE;
}
export function matchesStripeSession(session: {id: string; livemode: boolean}, mode: ExpressCheckoutMode) {
  if (mode === "express_sandbox") return false;
  const live = mode === "express_stripe";
  return session.livemode === live && (live ? /^cs_live_[A-Za-z0-9]+$/ : /^cs_test_[A-Za-z0-9]+$/).test(session.id);
}
export function activeCheckoutMode(): ExpressCheckoutMode {
  if (stripeTestMode()) {
    if (process.env.EXPRESS_SANDBOX === "1" || process.env.VERCEL_ENV === "production" || !process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_")) throw new Error("Stripe rehearsal requires a preview deployment and test credentials");
    return "express_stripe_test";
  }
  if (process.env.EXPRESS_SANDBOX === "1") return "express_sandbox";
  if (process.env.EXPRESS_SANDBOX !== "0" || (process.env.EXPRESS_CHECKOUT === "1" && !liveShop())) throw new Error("Live checkout is not configured");
  return "express_stripe";
}
export function assertRehearsalCustomer(email: string) {
  if (!stripeTestMode()) return;
  activeCheckoutMode();
  const allowed = (process.env.EXPRESS_TEST_CUSTOMERS || "devyn@magnumopus.agency,tyler@magnumopus.agency").split(",").map(s => s.trim().toLowerCase());
  if (!allowed.includes(email.toLowerCase())) throw new Error("This rehearsal is restricted to the assigned test accounts");
}
