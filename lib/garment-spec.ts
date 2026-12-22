// Garment Passport (Layer 1) — the per-SKU garment spec, authored once per SKU and
// composed with the per-order decoration sheet (Layer 2) into the vendor tech pack.
// Size chart is ingested verbatim from the real factory grading (product_zones.
// measurements) where we have it (_assumed:false); BOM/construction/labels are
// category-standard drafts flagged `_assumed:true` for the human review gate.
//
// Seeded file-based (mirrors the file-based product catalog). The mutable review
// store (Supabase catalog_product_specs — migration is in supabase/migrations/) +
// the /admin "Generate spec draft" flow are the next layer.
import generated from "./garment-specs.generated.json";

export type BomRow = {
  component: string;
  spec: string;
  composition: string;
  weightGsm: number | null;
  color: string;
  pantoneTcx: string;
  supplier: string;
  group?: "fabric" | "trim";
  weight?: string; // as printed, e.g. "12 OZ"
  size?: string;
  qty?: string;
  _assumed: boolean;
};

export type SizeChartPom = {
  code: string;
  name: string;
  tolerance: number; // ± inches
  bySize: Record<string, number>;
  _assumed: boolean;
};

export type ConstructionRow = {
  area: string;
  detail: string;
  stitch: string;
  spi: number | null;
  seamClass: string;
  at?: { view: "front" | "back"; xIn: number; yIn: number }; // callout point: inches right of centre (as seen), below HPS
  _assumed: boolean;
};

export type LabelsPackaging = {
  mainLabel: string;
  careLabel: string;
  sizeLabel: string;
  hangTag: string;
  fold: string;
  polybag: string;
  _assumed: boolean;
};

export type GarmentPassport = {
  styleNumber: string;
  styleName: string;
  category: string;
  fibreContent?: string[]; // care label lines
  bom: BomRow[];
  sizeChart: { baseSize: string; poms: SizeChartPom[] };
  construction: ConstructionRow[];
  labelsPackaging: LabelsPackaging;
  flatsNeeded: string[];
  openQuestions: string[];
  // provenance
  _generatedAt?: string;
  _status?: "draft" | "reviewed" | "approved";
};

const SPECS = generated as Record<string, GarmentPassport>;

export function getProductSpec(slug: string): GarmentPassport | null {
  return SPECS[slug] ?? null;
}

export function allProductSpecs(): { slug: string; spec: GarmentPassport }[] {
  return Object.entries(SPECS).map(([slug, spec]) => ({ slug, spec }));
}

// How many fields a human still needs to verify (the _assumed flags + open questions).
export function reviewBurden(p: GarmentPassport): { assumed: number; questions: number } {
  const assumed =
    p.bom.filter((r) => r._assumed).length +
    p.sizeChart.poms.filter((r) => r._assumed).length +
    p.construction.filter((r) => r._assumed).length +
    (p.labelsPackaging._assumed ? 1 : 0);
  return { assumed, questions: p.openQuestions.length };
}

// Pre-existing catalog passports may describe the old yoke and omit the
// chest zip. Keep the old construction out of both release paths.
export function workJacketReview(p: GarmentPassport): string[] {
  const issues: string[] = [];
  const chestZip = (description: string) => /chest/i.test(description) && /zip/i.test(description);
  const trim = p.bom.some(r => !r._assumed && chestZip(r.component + " " + r.spec));
  const pocket = p.construction.some(r => !r._assumed && chestZip(r.area + " " + r.detail));
  if (!trim || !pocket) issues.push("Confirm the left chest zip trim, dimensions and placement");
  if (p.construction.some(r => /back yoke/i.test(r.area))) issues.push("Reconcile the back yoke with the continuous back in the proof");
  return issues;
}

// "Set in stone" — a passport may only go to a vendor when EVERY field is a real,
// confirmed value: nothing assumed, no open questions, and explicitly approved.
// The vendor tech pack must never be generated for an unlocked passport.
export function isPassportLocked(p: GarmentPassport): boolean {
  const { assumed, questions } = reviewBurden(p);
  const confirmed = (value: string) => Boolean(value?.trim()) && !/\b(TBC|TBD|pending|unconfirmed)\b/i.test(value);
  if (assumed || questions || p._status !== "approved" || !confirmed(p.styleNumber) || !confirmed(p.styleName)) return false;
  if (!p.bom.length || !p.construction.length || !p.sizeChart.poms.length) return false;
  if (p.styleNumber === "JKT101" && workJacketReview(p).length) return false;
  const labels = p.labelsPackaging;
  return labels._assumed === false && [labels.mainLabel,labels.sizeLabel,labels.careLabel,labels.hangTag,labels.polybag,labels.fold].every(confirmed)
    && p.bom.every(r=>r._assumed===false && [r.component,r.spec,r.color,r.supplier].every(confirmed)
      && (r.group==="trim" ? [r.qty,r.size].every(v=>confirmed(v??"")) : confirmed(r.composition) && (confirmed(r.weight??"") || (r.weightGsm??0)>0)))
    && p.construction.every(r=>r._assumed===false && confirmed(r.area) && confirmed(r.detail))
    && p.sizeChart.poms.every(r=>r._assumed===false && confirmed(r.name) && confirmed(r.code)
      && Number.isFinite(r.tolerance) && r.tolerance>=0 && Number.isFinite(r.bySize[p.sizeChart.baseSize])
      && Object.values(r.bySize).every(Number.isFinite));
}
