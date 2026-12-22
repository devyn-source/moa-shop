import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => ({ rpc: m.rpc }) }));
const load = async () => { vi.resetModules(); return import("@/lib/rate-limit"); };
beforeEach(() => { m.rpc.mockReset(); vi.spyOn(console, "error").mockImplementation(() => {}); });
it("enforces the store's answer", async () => {
  const { rateLimit } = await load();
  m.rpc.mockResolvedValue({ data: false, error: null }); expect(await rateLimit("upload", "ip")).toBe(false);
  m.rpc.mockResolvedValue({ data: true, error: null }); expect(await rateLimit("upload", "ip")).toBe(true);
  expect(m.rpc).toHaveBeenLastCalledWith("take_rate_limit", { p_key: "upload:ip", p_limit: 200, p_window_seconds: 3600 });
});
it("lets requests through when the store reports an error", async () => { const { rateLimit } = await load(); m.rpc.mockResolvedValue({ data: null, error: { message: "down" } }); expect(await rateLimit("checkout", "ip")).toBe(true); });
it("lets requests through quickly when the store never answers, then stops asking for a while", async () => {
  const { rateLimit } = await load(); m.rpc.mockReturnValue(new Promise(() => {}));
  const t = Date.now(); expect(await rateLimit("upload", "ip")).toBe(true); expect(Date.now() - t).toBeLessThan(1500);
  expect(await rateLimit("checkout", "ip")).toBe(true); expect(m.rpc).toHaveBeenCalledTimes(1);
});
