import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { seedProducts } from "@/lib/seed";
import { getProductSpec, isPassportLocked } from "@/lib/garment-spec";

const db = vi.hoisted(() => ({ create: vi.fn(), proof: vi.fn(), start: vi.fn(), staff: vi.fn(), status: vi.fn() }));
vi.mock("@/lib/order-access", () => ({ currentCustomerEmail: async () => "buyer@example.test" }));
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => true, clientIp: () => "qa" }));
vi.mock("@/lib/store", () => ({
  createOrder: db.create, setOrderProof: vi.fn(), updateOrderStatus: db.status,
  getProductById: async (id: string) => seedProducts.find(p => p.id === id),
  getOrderById: async (id:string) => id==="o1" ? ({ productId:"prod-heavyweight-tee" }) : null,
  getCheckoutCatalog: async () => seedProducts,
}));
vi.mock("@/lib/stripe", () => ({ getStripe: () => { throw new Error("Unexpected processor access"); } }));
vi.mock("@/lib/express-payment", () => ({ assertExpressPaymentReady: vi.fn(), beginExpressPayment: db.start }));
vi.mock("@/lib/express-bridge", () => ({ expressCheckoutEnabled: () => true }));
vi.mock("@/lib/proof", () => ({ generateProof: db.proof }));
vi.mock("@/lib/express-staff", () => ({ staffService: db.staff }));
vi.mock("@/lib/garment-spec-store", () => ({ getCatalogSpec: async () => getProductSpec("heavyweight-tee") }));
vi.mock("@clerk/nextjs/server", () => ({ auth: async () => ({ userId: "operator" }) }));
vi.mock("@/lib/admin-auth", () => ({ isAdminRequest: async () => true, clerkEmail: async () => "staff@example.test", emailIsAdmin: () => true }));
import { POST as checkout } from "@/app/api/checkout/route";
import { POST as staff } from "@/app/api/admin/express-staff/route";

const origin = "https://shop.example.test";
const bucket = "https://files.example.test/storage/v1/object/sign/artwork";
const id = "55555555-5555-4555-b555-555555555555";
const contact = { contactName: "Sample Customer", contactEmail: "buyer@example.test", shipToAddress: {
  line1: "100 Test", city: "Los Angeles", state: "CA", country: "United States", postalCode: "90012",
} };
const p = seedProducts.find(p => p.slug === "heavyweight-tee")!;
const source = `${bucket}/${id}/mark.pdf?token=test`;
const art = {
  view: "front", zoneId: "center-chest", zoneLabel: "Centre chest", method: p.decorations.find(d=>d.id==="screen_print")!.label,
  artworkFileName: "mark.pdf", artworkFileUrl: source, artworkPreviewUrl: `${bucket}/${id}/mockup-preview.png?token=test`,
  box: { x: .4, y: .4, w: .2, h: .1 }, art: { ox: 0, oy: 0, sx: 1, sy: 1 },
  spec3d: { widthIn: 4, heightIn: 2, belowHpsIn: 8, fromCenterIn: 0, horizontal: "centred" },
};
const line = {
  productId: p.id, variantId: p.variants[0].id, quantity: 50, decorationIds: ["screen_print"],
  fabricOptionId: p.fabricOptions?.[0].id, sizeBreakdown: { M: 50 }, displayName: p.displayName,
  artworkFileName: "mark.pdf", artworkFileUrl: source, artworkPlacement: art, artworkPlacements: [art],
  mockupUrls: { front: `${bucket}/mockups/${id}/front.webp?token=test`, back: `${bucket}/mockups/${id}/back.webp?token=test` },
};
function request(path: string, body: unknown) {
  return new Request(origin + path, { method: "POST", headers: { "content-type": "application/json", origin, "idempotency-key": id }, body: JSON.stringify(body) });
}
const submit = (items: unknown[] = [line], ipAttested: unknown = true) => checkout(request("/api/checkout", { contact, items, ipAttested, attemptId: id }));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn());
  vi.stubEnv("EXPRESS_CHECKOUT", "1");
  vi.stubEnv("EXPRESS_SANDBOX", "1");
  vi.stubEnv("SUPABASE_URL", "https://files.example.test");
  db.status.mockResolvedValue(undefined);
  db.create.mockImplementation(async item => ({ ...item, id: crypto.randomUUID() }));
  db.proof.mockResolvedValue("https://files.example.test/proof");
  db.start.mockImplementation(async items => origin + "/checkout/payment?checkout=" + items[0].id);
  db.staff.mockImplementation(async () => Response.json({ order: {
    number: "EXP-1", paid: true, approved: true, cancelled: false, fulfillment: null,
    lines: [{ sku_id: "s1", ref: "o1", title: "Tee", qty: 50 }],
  } }));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it("starts one valid sandbox checkout", async () => {
  expect((await submit()).status).toBe(200);
  expect(db.start).toHaveBeenCalledTimes(1);
});
it("blocks old work jacket art over the chest zip before charging, and accepts it below", async () => {
  const product = seedProducts.find(p => p.slug === "work-jacket")!;
  const method = product.decorations.find(d => d.id === "embroidery")!;
  const jacket = (belowHpsIn: number) => {
    const placement = { ...art, zoneId:"left-chest", method:method.label,
      spec3d:{...art.spec3d, widthIn:3.5, fromCenterIn:5.25, belowHpsIn} };
    return { ...line, productId:product.id, variantId:product.variants[0].id, decorationIds:[method.id],
      displayName:product.displayName, fabricOptionId:product.fabricOptions![0].id,
      artworkPlacement:placement, artworkPlacements:[placement] };
  };
  const blocked = await submit([line,jacket(8)]);
  expect(blocked.status).toBe(400);
  expect(await blocked.text()).toMatch(/chest zip/);
  expect(db.create).not.toHaveBeenCalled();
  expect(db.start).not.toHaveBeenCalled();
  expect((await submit([line,jacket(11.25)])).status).toBe(200);
  expect(db.start).toHaveBeenCalledTimes(1);
});
it("blocks a disputed artwork rights flag", async () => {
  expect((await submit([line], "false")).status).toBe(400);
  expect(db.create).not.toHaveBeenCalled();
});
it.each([
  ["wrong method", { ...line, artworkPlacements: [{ ...art, method: "Embroidery" }] }],
  ["invalid dimensions", { ...line, artworkPlacements: [{ ...art, spec3d: { ...art.spec3d, widthIn: -4 } }] }],
  ["missing source", { ...line, artworkPlacement: undefined, artworkPlacements: [], artworkFileUrl: undefined }],
  ["missing size", { ...line, sizeBreakdown: { M: 49 } }],
  ["wrong variant", { ...line, variantId: "other" }],
])("blocks %s before writing any line of a mixed cart", async (_name, invalid) => {
  expect((await submit([line, invalid])).status).toBe(400);
  expect(db.create).not.toHaveBeenCalled();
  expect(db.start).not.toHaveBeenCalled();
});
it("does not start two checkouts on concurrent double submit", async () => {
  const results = await Promise.all([submit(), submit()]);
  expect(results.some(r => r.ok)).toBe(true);
  expect(db.start).toHaveBeenCalledTimes(1);
});
it("cancels any unpaid lines when the second line fails to persist", async () => {
  db.create.mockResolvedValueOnce({ ...line, id: "first" }).mockRejectedValueOnce(new Error("Lost connection"));
  expect((await submit([line, line])).ok).toBe(false);
  expect(db.start).not.toHaveBeenCalled();
  expect(db.status).toHaveBeenCalledWith("first", "cancelled", expect.any(String));
});
it("cancels every unpaid line on failed payment initialization", async () => {
  db.start.mockRejectedValueOnce(new Error("Cannot start payment"));
  expect((await submit([line, line])).ok).toBe(false);
  expect(db.status).toHaveBeenCalledTimes(2);
});
it("keeps an empty specification locked out", () => {
  const draft = getProductSpec("heavyweight-tee")!;
  expect(isPassportLocked({ ...draft, _status: "approved", bom: [], construction: [], openQuestions: [],
    sizeChart: { ...draft.sizeChart, poms: [] }, labelsPackaging: { ...draft.labelsPackaging, _assumed: false, careLabel: "" },
  })).toBe(false);
});
it("blocks manual prepare against a draft spec", async () => {
  const response = await staff(request("/api/admin/express-staff", { number: "EXP-1", kind: "fulfillment", operationId: id, version: 0, change: { action: "prepare", factories: { s1: "Arbitrary" } } }));
  expect(response.ok).toBe(false);
  expect(db.staff.mock.calls.some(([, command]) => !!command)).toBe(false);
});
