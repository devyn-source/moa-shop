import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Stripe from "stripe";
import type { ShopOrder } from "@/lib/types";
import { REQUIRED_STRIPE_EVENTS, EXPRESS_TAX_CATEGORIES } from "@/lib/express-operations-model";
import { SHOP_WEBHOOK, SHOP_ORIGIN, SHOP_SERVICE, activeCheckoutMode } from "@/lib/express-payment-mode";
import { quoteOrdering } from "@/lib/launch";
import { assertExpressPaymentReady, beginExpressPayment } from "@/lib/express-payment";
import { POST } from "@/app/api/webhooks/stripe/route";

const m = vi.hoisted(() => ({
  orders: vi.fn(), product: vi.fn(), mark: vi.fn(), link: vi.fn(), save: vi.fn(), tax: vi.fn(), cancel: vi.fn(),
  service: vi.fn(), push: vi.fn(), endpoint: vi.fn(), account: vi.fn(), settings: vi.fn(), stripe: vi.fn(),
  customer: vi.fn(), session: vi.fn(), expire: vi.fn(), lines: vi.fn(), refund: vi.fn(),
}));
vi.mock("@/lib/store", () => ({
  getCheckoutOrders: m.orders, getProductById: m.product, markOrderPaid: m.mark, setOrderCheckout: m.link,
  setOrderFulfillment: m.save, setOrderTax: m.tax, updateOrderStatus: m.cancel,
}));
vi.mock("@/lib/express-bridge", () => ({ pushExpressOrder: m.push }));
vi.mock("@/lib/stripe", () => ({ getStripe: m.stripe }));
vi.mock("@/lib/express-refunds", () => ({ handleExpressRefundUpdate: m.refund }));
vi.mock("@/lib/email", () => ({}));
vi.mock("@/lib/analytics-server", () => ({}));
vi.mock("@/lib/proof", () => ({}));
vi.mock("@/lib/catalog-fulfillment", () => ({}));

// The SDK only signs and verifies local fixtures. No payment API is called.
const webhooks = new Stripe("sk_test_offline").webhooks;
const secret = "whsec_offline";
const session = { id: "cs_live_123abc", mode: "payment", livemode: true, payment_status: "paid", currency: "usd",
  metadata: { expressCheckoutId: "abc" }, automatic_tax: { enabled: true, status: "complete" },
  amount_subtotal: 210000, amount_total: 226800, total_details: { amount_tax: 16800 } };
const base = {
  id: "abc", contactEmail: "example@example.com", contactName: "Sample Customer", quantity: 50, totalUsd: 2100, taxUsd: 0,
  orderNumber: "MOA-FIXTURE", shipToName: "Sample Customer", shipToAddress: { country: "US", state: "CA", postalCode: "90012" },
  status: "awaiting_payment", paymentStatus: "unpaid", checkoutId: "abc", checkoutMode: "express_stripe", stripeSessionId: session.id,
} as ShopOrder;
const service = { ok: true, payBeforeProof: true, mode: "live", serviceOnly: true,
  deploymentEnvironment: "production", rehearsalNoSend: true, stripeTest: false };

function notify(object: object = session, type = "checkout.session.completed", live = true, signingSecret = secret) {
  const payload = JSON.stringify({ id: "evt_fixture", object: "event", type, livemode: live, data: { object } });
  const signature = webhooks.generateTestHeaderString({ payload, secret: signingSecret });
  return POST(new Request(SHOP_WEBHOOK, { method: "POST", body: payload, headers: { "stripe-signature": signature } }));
}
beforeEach(() => {
  vi.resetAllMocks();
  for (const [key, value] of Object.entries({
    EXPRESS_CHECKOUT: "1", EXPRESS_SANDBOX: "0", EXPRESS_STRIPE_TEST: "0", EXPRESS_CHECKOUT_PAUSED: "0",
    STRIPE_SECRET_KEY: "sk_live_offline", STRIPE_WEBHOOK_SECRET: secret, STRIPE_WEBHOOK_URL: SHOP_WEBHOOK,
    VERCEL_ENV: "production", MOAOS_EXPRESS_URL: SHOP_SERVICE, STRIPE_TAX_ENABLED: "true",
    NEXT_PUBLIC_SITE_ORIGIN: SHOP_ORIGIN, EXPRESS_SECRET: "offline",
  })) vi.stubEnv(key, value);
  for (const category of EXPRESS_TAX_CATEGORIES) vi.stubEnv("STRIPE_TAX_CODE_" + category.toUpperCase(), "txcd_12345678");
  vi.stubGlobal("fetch", m.service);
  m.service.mockImplementation(async () => Response.json(service));
  m.stripe.mockReturnValue({ webhooks, accounts: { retrieve: m.account }, webhookEndpoints: { list: m.endpoint },
    tax: { settings: { retrieve: m.settings } }, customers: { create: m.customer },
    checkout: { sessions: { create: m.session, expire: m.expire, listLineItems: m.lines } } });
  m.endpoint.mockResolvedValue({ data: [{ livemode: true, url: SHOP_WEBHOOK, status: "enabled", enabled_events: REQUIRED_STRIPE_EVENTS }] });
  m.account.mockResolvedValue({ charges_enabled: true, payouts_enabled: true });
  m.settings.mockResolvedValue({ status: "active", livemode: true });
  m.orders.mockResolvedValue([structuredClone(base)]);
  m.product.mockResolvedValue({ category: "tee", displayName: "Heavyweight Tee", variants: [{ colorLabel: "Bone" }] });
  m.customer.mockResolvedValue({ id: "cus_fixture" });
  m.session.mockResolvedValue({ ...session, url: "https://checkout.stripe.com/offline" });
  m.expire.mockResolvedValue({});
  m.lines.mockResolvedValue({ has_more: false, data: [{ currency: "usd", amount_total: 226800, amount_subtotal: 210000,
    amount_tax: 16800, price: { product: { metadata: { shopOrderId: "abc" } } } }] });
  m.push.mockResolvedValue({ ok: true, orderNumber: "EXP-FIXTURE" });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("requires explicit live mode on the dedicated production deployment", () => {
  expect(quoteOrdering()).toBe(false);
  expect(activeCheckoutMode()).toBe("express_stripe");
  vi.stubEnv("EXPRESS_SANDBOX", undefined);
  expect(quoteOrdering()).toBe(true);
  expect(activeCheckoutMode).toThrow();
  vi.stubEnv("EXPRESS_SANDBOX", "0");
  vi.stubEnv("VERCEL_ENV", "preview");
  expect(quoteOrdering()).toBe(true);
  expect(activeCheckoutMode).toThrow();
});
it("binds the saved US address and reviewed unit price to a hosted card checkout", async () => {
  await assertExpressPaymentReady();
  expect(m.service).toHaveBeenCalledWith(SHOP_SERVICE + "/api/express/engine-order?sandbox=0", expect.objectContaining({ redirect: "error" }));
  expect(await beginExpressPayment([base], SHOP_ORIGIN)).toBe("https://checkout.stripe.com/offline");
  expect(m.customer.mock.calls[0][0].shipping.address).toMatchObject({ country: "US", postal_code: "90012" });
  const [params, options] = m.session.mock.calls[0];
  expect(params.line_items[0].price_data.product_data.name).toBe("Heavyweight Tee / Bone");
  expect(params).toMatchObject({ customer: "cus_fixture", payment_method_types: ["card"], automatic_tax: { enabled: true },
    metadata: session.metadata, line_items: [{ quantity: 50, price_data: { currency: "usd", unit_amount: 4200, tax_behavior: "exclusive" } }],
    success_url: SHOP_ORIGIN + "/checkout/success?checkout=abc&session_id={CHECKOUT_SESSION_ID}", cancel_url: SHOP_ORIGIN + "/cart?payment=cancelled" });
  expect(options.idempotencyKey).toBe("express-checkout-abc");
});
it.each(["expired key", "payouts", "tax", "events", "test key", "wrong domain", "sandbox", "messages"])("blocks new sessions before payment for %s", async problem => {
  if (problem === "expired key") m.account.mockRejectedValueOnce({ statusCode: 401 });
  if (problem === "payouts") m.account.mockResolvedValueOnce({ charges_enabled: true, payouts_enabled: false });
  if (problem === "tax") m.settings.mockResolvedValueOnce({ status: "pending", livemode: true });
  if (problem === "events") m.endpoint.mockResolvedValueOnce({ data: [{ livemode: false, url: SHOP_WEBHOOK, status: "enabled", enabled_events: ["*"] }] });
  if (problem === "test key") vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_offline");
  if (problem === "wrong domain") vi.stubEnv("STRIPE_WEBHOOK_URL", "https://other.invalid/webhook");
  if (problem === "sandbox") m.service.mockResolvedValueOnce(Response.json({ ...service, mode: "sandbox" }));
  if (problem === "messages") m.service.mockResolvedValueOnce(Response.json({ ...service, rehearsalNoSend: false }));
  await expect(assertExpressPaymentReady()).rejects.toBeDefined();
  expect(m.customer).not.toHaveBeenCalled();
  expect(m.session).not.toHaveBeenCalled();
});
it("expires a wrong-mode session instead of giving the buyer a payment link", async () => {
  m.session.mockResolvedValueOnce({ ...session, id: "cs_test_123", livemode: false, url: "https://checkout.stripe.com/test" });
  await expect(beginExpressPayment([base], SHOP_ORIGIN)).rejects.toThrow();
  expect(m.expire).toHaveBeenCalledWith("cs_test_123");
});
it("reconciles a signed payment including tax while intake is paused", async () => {
  vi.stubEnv("EXPRESS_CHECKOUT_PAUSED", "1");
  m.tax.mockImplementation(async () => m.orders.mockResolvedValue([{ ...base, totalUsd: 2268, taxUsd: 168 }]));
  expect((await notify()).status).toBe(200);
  expect(m.tax).toHaveBeenCalledWith(expect.objectContaining({ id: "abc" }), session.id, 210000, 16800);
  expect(m.mark).toHaveBeenCalledWith("abc", session.id, false);
  expect(m.push.mock.calls[0][5]).toMatchObject({ method: "stripe", id: session.id, amountUsd: 2268, taxUsd: 168 });
  expect(m.save).toHaveBeenCalledOnce();
  expect(m.session).not.toHaveBeenCalled();
});
it("rejects bad signatures and mixed modes before reading any orders", async () => {
  const invalid = await notify(session, "checkout.session.completed", true, "whsec_wrong");
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({ error: "Signature verification failed" });
  expect((await notify(session, "checkout.session.completed", false)).status).toBe(400);
  expect((await notify({ ...session, livemode: false })).status).toBe(400);
  expect((await notify({ ...session, id: "cs_test_123" })).status).toBe(400);
  expect((await notify(session, "refund.updated", false)).status).toBe(400);
  expect(m.refund).not.toHaveBeenCalled();
  expect(m.orders).not.toHaveBeenCalled();
});
it("ignores unrelated account events and cancels only the matching unpaid session", async () => {
  expect((await notify({ ...session, metadata: { orderIds: "ignored" } })).status).toBe(200);
  expect(m.orders).not.toHaveBeenCalled();
  expect((await notify({ ...session, id: "cs_live_other" }, "checkout.session.expired")).status).toBe(200);
  expect(m.cancel).not.toHaveBeenCalled();
  expect((await notify({ ...session, payment_status: "unpaid" }, "checkout.session.async_payment_failed")).status).toBe(200);
  expect(m.cancel).toHaveBeenCalledOnce();
  expect(m.mark).not.toHaveBeenCalled();
});
