import { getSupabase } from "./supabase";
import { paidOrderService, stripeAccountCheck, stripeEndpointCheck, stripeTaxCheck } from "./express-stripe-readiness";
import { backendSandbox, liveShop, SHOP_SERVICE, stripeTestMode } from "./express-payment-mode";
import { configurationChecks, type OperationCheck } from "./express-operations-model";

export type OperationIncident = { reference: string; mode: string; issue: string; since: string; action: string };
export type OperationsReport = { checkedAt: string; mode: string; checks: OperationCheck[]; incidents: OperationIncident[]; truncated: boolean };
const unavailable = (id: string, label: string, detail: string): OperationCheck => ({ id, label, state: "unknown", detail });

export async function getExpressOperations(): Promise<OperationsReport> {
  const env = process.env;
  const checks = configurationChecks(env);
  const incidents: OperationIncident[] = [];
  let truncated = false;
  const tasks = await Promise.allSettled([
    (async (): Promise<OperationCheck> => {
      const { error } = await getSupabase().from("rate_limits").select("hits", { head: true })
        .limit(1).abortSignal(AbortSignal.timeout(5000));
      return {
        id: "rate-limit", label: "Shared rate limiter", state: error ? "blocked" : "pass",
        detail: error ? "The database rate limit store could not be read." :
          "The database rate limit store is reachable. This read does not test write enforcement.",
      };
    })(),
    (async (): Promise<OperationCheck> => {
      const base = env.MOAOS_EXPRESS_URL?.replace(/\/$/, "");
      if (!base || !env.EXPRESS_SECRET || (env.VERCEL_ENV === "production" && base !== SHOP_SERVICE)) return { id: "backend-access", label: "Backend connectivity and mode", state: "blocked", detail: "Check the order service address and credentials." };
      const sandbox = backendSandbox();
      const response = await fetch(`${base}/api/express/engine-order?sandbox=${sandbox ? "1" : "0"}`, { headers: { "x-express-secret": env.EXPRESS_SECRET, ...(env.MOAOS_BYPASS ? { "x-vercel-protection-bypass": env.MOAOS_BYPASS } : {}) }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000) });
      const data = await response.json();
      const target = checks.find(check => check.id === "backend-target")!;
      if (target.state === "unknown" && response.ok && data.ok === true && data.serviceOnly === true && data.deploymentEnvironment === "production") {
        target.state = "pass";
        target.detail = "Authenticated restricted Express service confirms production deployment. Rollback and schema evidence are recorded separately.";
      }
      const valid = response.ok && (sandbox ? data.payBeforeProof === true && data.mode === "sandbox" : liveShop() && paidOrderService(data));
      return { id: "backend-access", label: "Backend connectivity and mode", state: valid ? "pass" : "blocked", detail: valid ? "Authenticated readiness probe matches the shop payment mode." : "Backend readiness, authentication, or payment mode does not match." };
    })(),
    stripeEndpointCheck(), stripeAccountCheck(), stripeTaxCheck(),
    (async (): Promise<OperationCheck> => {
      const db = getSupabase();
      const [refunds, handoffs] = await Promise.all([
        db.from("express_checkout_refunds").select("order_number,mode,status,backend_synced_at,last_error,created_at")
          .or("status.neq.succeeded,backend_synced_at.is.null,last_error.not.is.null").order("created_at").limit(101).abortSignal(AbortSignal.timeout(5000)),
        db.from("orders").select("order_number,created_at,checkout_mode:data->>checkoutMode")
          .eq("data->fulfillment->>mode", "express").in("data->>paymentStatus", ["paid", "simulated_paid"])
          .is("data->fulfillment->>catalogOrderId", null).order("created_at").limit(101).abortSignal(AbortSignal.timeout(5000)),
      ]);
      if (refunds.error || handoffs.error) throw new Error("Operational queues unavailable");
      const queuesTruncated = (refunds.data?.length ?? 0) > 100 || (handoffs.data?.length ?? 0) > 100;
      truncated ||= queuesTruncated;
      for (const row of (refunds.data || []).slice(0, 100)) incidents.push({ reference: row.order_number, mode: row.mode, issue: row.last_error ? "Refund recovery needs review" : `Refund ${row.status}${row.backend_synced_at ? "" : "; backend update pending"}`, since: row.created_at, action: "Verify the existing Stripe refund and backend cancellation before retrying. Never create a second refund manually." });
      for (const row of (handoffs.data || []).slice(0, 100)) incidents.push({ reference: row.order_number, mode: row.checkout_mode, issue: "Paid order has no backend handoff", since: row.created_at, action: "Check Stripe event delivery and replay the original paid event after restoring backend access. Do not charge again." });
      const count = (refunds.data?.length || 0) + (handoffs.data?.length || 0);
      return { id: "queues", label: "Payment and refund exception queues", state: count || queuesTruncated ? "blocked" : "pass", detail: queuesTruncated ? "More than 100 records in at least one queue. Resolve oldest items and reload; this view is incomplete." : count ? `${count} records need review; sandbox records are labelled separately.` : "No unresolved refunds or paid orders missing a backend reference at this check." };
    })(),
    (async (): Promise<OperationCheck> => {
      const db = getSupabase();
      const { data, error } = await db.from("express_job_monitors").select("job,enabled,checked_at").abortSignal(AbortSignal.timeout(5000));
      if (error) throw new Error("Job monitoring unavailable");
      const current = ["express-refunds", "fulfillment", "express-operations"].every(job => data?.some(row => row.job === job && row.enabled && row.checked_at && Date.now() - Date.parse(row.checked_at) < 10 * 60_000));
      const open = await db.from("express_operation_incidents").select("source_key,summary,opened_at,acknowledged_at").is("recovered_at", null).order("opened_at").limit(101).abortSignal(AbortSignal.timeout(5000));
      if (open.error) throw new Error("Monitoring incidents unavailable");
      for (const row of (open.data || []).slice(0, 100)) incidents.push({ reference: row.source_key, mode: "Operations", issue: row.summary, since: row.opened_at, action: row.acknowledged_at ? "Acknowledged. Complete the recorded next action and verify recovery." : "Devyn to review; Tyler is backup. Record acknowledgment and a next review time." });
      if ((open.data?.length || 0) > 100) truncated = true;
      return { id: "job-monitor", label: "Independent scheduler watchdog", state: current && !open.data?.length ? "pass" : "blocked", detail: !current ? "Watchdog is disabled or has not checked all jobs in the last 10 minutes." : open.data?.length ? "Open monitoring incidents need operator review." : "Database watchdog checked all three jobs recently. Notification delivery remains a separate gate." };
    })(),
  ]);
  const failures = [
    ["rate-limit", "Shared rate limiter", "The database rate limit probe failed. Check the rate_limits table and take_rate_limit function."],
    ["backend-access", "Backend connectivity and mode", "Readiness probe failed. Verify the Express deployment, credentials, and mode."],
    ["stripe-events", "Stripe lifecycle subscriptions", "Could not inspect Stripe subscriptions. Verify credentials and service availability."],
    ["stripe-account", "Card payments and payouts", "Could not read Stripe account status."],
    ["stripe-tax", "Live Stripe Tax", "Could not read live tax settings."],
    ["queues", "Payment and refund exception queues", "Could not read exception queues. An unavailable queue must not be treated as empty."],
    ["job-monitor", "Independent scheduler watchdog", "Could not read durable monitoring state. Verify the database watchdog."],
  ];
  tasks.forEach((task, i) => {
    const [id, label, detail] = failures[i];
    if (task.status === "fulfilled") checks.push(task.value);
    else if (id.startsWith("stripe-") && task.reason?.statusCode === 401) {
      checks.push({ id, label, state: "blocked", detail: "Stripe rejected the API key. Update the Shop key in Vercel and redeploy." });
    } else checks.push(unavailable(id, label, detail));
  });
  const mode = liveShop() ? (env.EXPRESS_CHECKOUT_PAUSED === "1" ? "Stripe payments paused" : "Live Stripe configuration") :
    stripeTestMode() ? "Test payments" : "Quotes only";
  return { checkedAt: new Date().toISOString(), mode, checks, incidents, truncated };
}
