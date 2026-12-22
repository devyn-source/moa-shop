import { getSupabase } from "@/lib/supabase";

// Request budgets per address per hour, counted in the shop's own database
// (function take_rate_limit). Generous for real use, tight against abuse.
const HOUR = 3600;
const LIMITS = {
  checkout: 10,
  upload: 200, // design tools iterate: several people on one office network try many files
  approve: 20,
  update: 20,
  samples: 5,
  invoice: 5,
} as const;

export function clientIp(req: Request): string {
  return (req.headers.get("x-forwarded-for") || "").split(",")[0]?.trim() || "anon";
}

// A store that does not answer costs one short wait, then is skipped for a minute.
const WAIT_MS = 800, REST_MS = 60_000;
let restUntil = 0;

// True when the request is allowed. An outage lets requests through and logs it:
// refusing them took down every upload and checkout on 9/30/2026.
export async function rateLimit(name: keyof typeof LIMITS, identifier: string): Promise<boolean> {
  if (Date.now() < restUntil) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const slow = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${WAIT_MS} ms`)), WAIT_MS); });
    const { data, error } = await Promise.race([getSupabase().rpc("take_rate_limit", { p_key: `${name}:${identifier}`, p_limit: LIMITS[name], p_window_seconds: HOUR }), slow]);
    if (error) throw new Error(error.message);
    return data !== false;
  } catch (err) {
    restUntil = Date.now() + REST_MS;
    console.error(`[rate-limit] ${name} limiter unreachable, allowing request`, err instanceof Error ? err.message : err);
    return true;
  } finally { clearTimeout(timer); }
}
