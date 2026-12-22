import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

// App-level rate limiting (the industry-standard serverless pattern: a shared
// Redis store via Upstash's HTTP API — in-memory can't work across functions).
// SAFE NO-OP until UPSTASH_REDIS_REST_URL + _TOKEN are set, so it never breaks
// prod before the account exists; the moment they're configured it enforces.
// Accept both naming schemes: UPSTASH_* (direct Upstash account) and KV_* (the
// Vercel Marketplace integration injects KV_REST_API_URL/_TOKEN — same REST API).
const url = process.env.OPS_KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.OPS_KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const redis = url && token ? new Redis({ url, token, retry: false }) : null;
if (!redis && process.env.NODE_ENV === "production") {
  // Loud, not silent: prod without Upstash means every limiter is a no-op.
  console.warn("[rate-limit] no Upstash REST credentials (UPSTASH_REDIS_REST_* or KV_REST_API_*), rate limiting is DISABLED in production.");
}

type Window = `${number} ${"s" | "m" | "h" | "d"}`;
function make(limit: number, window: Window, prefix: string): Ratelimit | null {
  return redis ? new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(limit, window), prefix, analytics: false }) : null;
}

// Per-IP/hour budgets — generous for real use, tight against abuse.
const limiters = {
  checkout: make(10, "1 h", "rl:checkout"),
  upload: make(200, "1 h", "rl:upload2"), // design tools iterate: several people on one office network try many files
  approve: make(20, "1 h", "rl:approve"),
  update: make(20, "1 h", "rl:update"),
  samples: make(5, "1 h", "rl:samples"),
  invoice: make(5, "1 h", "rl:invoice")
};

export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0]?.trim() || "anon";
}

// An unreachable store costs one short wait, then is skipped for a minute. With
// the client's own retries every upload and checkout waited five seconds on it.
const WAIT_MS = 800, REST_MS = 60_000;
let restUntil = 0;

// Returns true if the request is allowed. Allows (no-op) when Upstash is unset.
export async function rateLimit(name: keyof typeof limiters, identifier: string): Promise<boolean> {
  const l = limiters[name];
  if (!l || Date.now() < restUntil) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const slow = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${WAIT_MS} ms`)), WAIT_MS); });
    const { success } = await Promise.race([l.limit(identifier), slow]);
    return success;
  } catch (err) {
    restUntil = Date.now() + REST_MS;
    // Limiter outage (e.g. the Upstash database was archived): fail OPEN and log
    // loudly. Failing closed refused every upload and checkout on the live shop
    // (9/30/2026) when the store's hostname stopped resolving.
    console.error(`[rate-limit] ${name} limiter unreachable, allowing request`, err instanceof Error ? err.message : err);
    return true;
  } finally { clearTimeout(timer); }
}
