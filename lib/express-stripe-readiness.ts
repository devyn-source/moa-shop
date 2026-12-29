import { getStripe } from "./stripe";
import { liveShop, SHOP_ORIGIN, SHOP_WEBHOOK } from "./express-payment-mode";
import { EXPRESS_TAX_CATEGORIES, webhookCoverage, type OperationCheck } from "./express-operations-model";
import { stripeTaxCode } from "./express-tax";

const options = { timeout: 5000, maxNetworkRetries: 0 };
export async function stripeAccountCheck(): Promise<OperationCheck> {
  const account = await getStripe().accounts.retrieve(null, {}, options);
  const ready = !!account.charges_enabled && !!account.payouts_enabled &&
    (!account.capabilities?.card_payments || account.capabilities.card_payments === "active");
  return { id: "stripe-account", label: "Card payments and payouts", state: ready ? "pass" : "blocked",
    detail: ready ? "Stripe allows charges and payouts." : "Check card payments, payouts and outstanding requirements in Stripe." };
}

export async function stripeTaxCheck(): Promise<OperationCheck> {
  const tax = await getStripe().tax.settings.retrieve({}, options);
  const ready = tax.livemode && tax.status === "active";
  return { id: "stripe-tax", label: "Live Stripe Tax", state: ready ? "pass" : "blocked",
    detail: ready ? "Live tax settings are active. Review registrations in Stripe." : "Finish setting up Stripe Tax in live mode." };
}

export async function stripeEndpointCheck(): Promise<OperationCheck> {
  const endpoints = await getStripe().webhookEndpoints.list({ limit: 100 }, options);
  const target = process.env.STRIPE_WEBHOOK_URL || SHOP_WEBHOOK;
  if (target !== SHOP_WEBHOOK) return { id: "stripe-events", label: "Stripe lifecycle subscriptions", state: "blocked",
    detail: "The webhook URL must match the production shop." };
  return webhookCoverage(endpoints.data.filter(endpoint => endpoint.livemode), target);
}

export function paidOrderService(data: Record<string, unknown> | null) {
  return data?.ok === true && data.mode === "live" && data.serviceOnly === true &&
    data.deploymentEnvironment === "production" && data.payBeforeProof === true &&
    data.rehearsalNoSend === true && data.stripeTest === false;
}

// Only gate new sessions. A temporary readiness failure must never block
// reconciliation of an already-paid order or the ability to issue a refund.
export async function assertLiveStripeReady() {
  if (!liveShop() || !/^[sr]k_live_/.test(process.env.STRIPE_SECRET_KEY || "") ||
      !process.env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_") ||
      process.env.NEXT_PUBLIC_SITE_ORIGIN?.replace(/\/$/, "") !== SHOP_ORIGIN ||
      process.env.STRIPE_TAX_ENABLED !== "true") throw new Error("Missing live Stripe configuration");
  EXPRESS_TAX_CATEGORIES.forEach(stripeTaxCode);
  const checks = await Promise.all([stripeAccountCheck(), stripeTaxCheck(), stripeEndpointCheck()]);
  if (checks.some(check => check.state !== "pass")) throw new Error("Stripe is not ready for checkout");
}
