import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ staff: vi.fn(), spec: vi.fn() }));
vi.mock("@/lib/express-staff", () => ({ staffService: m.staff }));
vi.mock("@/lib/garment-spec-store", () => ({ getCatalogSpec: m.spec }));
vi.mock("@/lib/store", () => ({ getOrderById: async () => ({ productId: "p" }), getProductById: async () => ({ slug: "heavyweight-hoodie" }) }));
import { AUTO_ACTOR, prepareIfReady, withRouting } from "@/lib/handoff";
import { getProductSpec } from "@/lib/garment-spec";
const draft = getProductSpec("heavyweight-hoodie")!;
// every assumed flag and open question cleared, then approved
const locked = { ...JSON.parse(JSON.stringify(draft).replace(/"_assumed":true/g, '"_assumed":false').replaceAll("TBC","Test fixture")), _status: "approved" };
for (const k of Object.keys(locked)) if (/question/i.test(k)) locked[k] = [];
const order = { number: "EXP-1", paid: true, approved: true, cancelled: false, fulfillment: null, lines: [{ sku_id: "s1", ref: "o1", title: "Hoodie", qty: 50 }] };
beforeEach(() => { m.staff.mockReset().mockImplementation(async () => Response.json({ order })); m.spec.mockReset().mockResolvedValue(locked); });
it("prepares the handoff with the routed factory once every proof is approved and every spec is locked", async () => {
  expect(await prepareIfReady("EXP-1")).toBe(true);
  const [, command, actor] = m.staff.mock.calls[1];
  expect(command).toMatchObject({ kind: "fulfillment", number: "EXP-1", version: 0, change: { action: "prepare", factories: { s1: expect.stringContaining("Weimi") } } });
  expect(actor).toBe(AUTO_ACTOR);
});
it("never prepares from an unconfirmed spec", async () => { m.spec.mockResolvedValue(draft); expect(await prepareIfReady("EXP-1")).toBe(false); expect(m.staff).toHaveBeenCalledTimes(1); });
it.each([{ approved: false }, { paid: false }, { cancelled: true }, { fulfillment: {} }])("waits when the order is not ready: %o", async (change) => { m.staff.mockResolvedValue(Response.json({ order: { ...order, ...change } })); expect(await prepareIfReady("EXP-1")).toBe(false); expect(m.staff).toHaveBeenCalledTimes(1); });
it("shows staff the routed factory and how much is left to confirm", async () => {
  m.spec.mockResolvedValue(draft);
  const { order: o } = await (await withRouting(Response.json({ order }))).json();
  expect(o.routing.o1).toMatchObject({ ready: false }); expect(o.routing.o1.toConfirm).toBeGreaterThan(0);
});
