// Which factory makes which launch style, by order size. Set from MOA's own
// production records (December 2026):
//   Best Cover: jersey, fleece, jackets and headwear, 50 to 1,800+ units a style.
//   Weimi: 50-unit runs of fleece and mesh.
// This only suggests the factory. Releasing an order stays behind the go-live gate.
export type Factory = { id: string; name: string; short: string };
export const FACTORIES = {
  bestCover: { id: "6aad4680-3958-4764-a727-438b2f843ea4", name: "ZhangJiaGang Best Cover Fashion Co.,LTD", short: "Best Cover" },
  weimi: { id: "0b27ee2c-1093-4e9f-9714-305de1459ea8", name: "Zhejiang Weimi Clothing Co.,Ltd", short: "Weimi" },
} as const satisfies Record<string, Factory>;

type Rule = { upTo?: number; factory: Factory; why: string };
const BC = FACTORIES.bestCover, WM = FACTORIES.weimi;
const ROUTES: Record<string, Rule[]> = {
  "heavyweight-tee": [{ factory: BC, why: "Jersey tees on record at $10.40 to $18.80" }],
  "vintage-cut-tee": [{ factory: BC, why: "Jersey tees on record at $10.40 to $18.80" }],
  "heavyweight-hoodie": [
    { upTo: 99, factory: WM, why: "Fleece made in 50-unit runs" },
    { factory: BC, why: "Pullover hoodies on record from 110 to 1,836 units" },
  ],
  "work-jacket": [{ factory: BC, why: "Canvas work jackets on record from 50 to 1,000 units" }],
  "track-jacket": [{ factory: BC, why: "Track jackets on record at $26.80 to $49.65" }],
  "dad-hat": [{ factory: BC, why: "Makes caps; neither factory has a cap cost on record" }],
  "rib-knit-beanie": [{ factory: BC, why: "Makes cotton beanies; neither factory has a beanie cost on record" }],
  "standard-tote": [{ factory: BC, why: "Neither factory has a tote on record" }],
};
export function routeFactory(slug: string, quantity: number): { factory: Factory; why: string } | null {
  const rule = ROUTES[slug]?.find((r) => r.upTo === undefined || quantity <= r.upTo);
  return rule ? { factory: rule.factory, why: rule.why } : null;
}
