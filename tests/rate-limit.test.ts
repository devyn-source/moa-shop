import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ limit: vi.fn() }));
vi.mock("@upstash/redis", () => ({ Redis: class {} }));
vi.mock("@upstash/ratelimit", () => ({ Ratelimit: class { static slidingWindow() {} limit = m.limit; } }));
const load = async () => { vi.resetModules(); vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://x.example"); vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t"); return import("@/lib/rate-limit"); };
beforeEach(() => { m.limit.mockReset(); vi.spyOn(console, "error").mockImplementation(() => {}); });
it("enforces the store's answer", async () => { const { rateLimit } = await load(); m.limit.mockResolvedValue({ success: false }); expect(await rateLimit("upload", "ip")).toBe(false); });
it("lets requests through quickly when the store never answers, then stops asking for a while", async () => {
  const { rateLimit } = await load(); m.limit.mockReturnValue(new Promise(() => {}));
  const t = Date.now(); expect(await rateLimit("upload", "ip")).toBe(true); expect(Date.now() - t).toBeLessThan(1500);
  expect(await rateLimit("checkout", "ip")).toBe(true); expect(m.limit).toHaveBeenCalledTimes(1);
});
