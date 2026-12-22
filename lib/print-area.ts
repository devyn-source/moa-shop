import { checkPrintable, MM, type Coverage, type PlatePlacement, type PlateView, type PrintCheck } from "./plates";

type Grid = Omit<Coverage, "piece" | "inside" | "px"> & { runs: number[] };
export type PrintAreas = { version: string; clearance: number; views: Partial<Record<PlateView, Grid>> };
export type StudioAreas = Partial<Record<PlateView, Coverage>>;

// Decode only the selected style. The 3D editor gets its UVs from the mesh and
// has no need for the old pixel lookup or a second WebGL context on either side.
export function studioAreas(source?: PrintAreas): StudioAreas {
  const result: StudioAreas = {};
  for (const view of ["front", "back"] as const) {
    const grid = source?.views[view];
    if (!grid) continue;
    const { runs, ...dimensions } = grid;
    const inside = new Uint8Array(grid.cols * grid.rows);
    for (let i = 0; i < runs.length; i += 2) inside.fill(1, runs[i], runs[i + 1]);
    result[view] = { ...dimensions, piece: view === "front" ? 1 : 2, inside, px: new Float32Array() };
  }
  return result;
}

export function placementAspect(q: PlatePlacement, fallback: number) {
  return q.pixelWidth && q.pixelHeight ? q.pixelWidth / q.pixelHeight : q.aspect ?? fallback;
}

// These are mesh coordinates, not new factory specifications. The calibrated
// cap brim is at v=4.2 in studio3d/prep.py. The tote dimensions follow the
// handle and pocket geometry in studio3d/proc.py and its seam map in detail.py.
const TOTE = { body: 16.5, strapCentre: 4.05, strapHalfWidth: .66, pocketTop: 12.3, pocketStitch: 11.5, base: 2.52 };
const CAP_BRIM = 4.2;

export function checkPrintBounds(slug: string, view: PlateView, grid: Coverage, clearance: number,
  x: number, top: number, width: number, height: number): PrintCheck {
  if (slug.endsWith("-jacket") && view === "front" && Math.abs(x) <= width / 2)
    return { ok: false, reason: "Move the artwork clear of the zipper." };
  if (slug === "dad-hat" && top + height > CAP_BRIM - clearance)
    return { ok: false, reason: "Keep the artwork above the cap brim." };
  if (slug === "standard-tote") {
    const reach = Math.abs(x) + width / 2;
    if (reach > TOTE.strapCentre - TOTE.strapHalfWidth - clearance && Math.abs(x) - width / 2 < TOTE.strapCentre + TOTE.strapHalfWidth + clearance)
      return { ok: false, reason: "Move the artwork clear of the handles." };
    if (view === "front" && reach <= TOTE.strapCentre && top < TOTE.body - TOTE.pocketStitch + clearance && top + height > TOTE.body - TOTE.pocketTop - clearance)
      return { ok: false, reason: "Move the artwork clear of the pocket opening." };
    if (top + height > TOTE.body - TOTE.base - clearance)
      return { ok: false, reason: "Keep the artwork above the base seam." };
  }
  return checkPrintable(grid, {
    u0: (x - width / 2) * MM, vTop: -top * MM, w: width * MM, h: height * MM,
  }, clearance);
}

export function checkStudioPlacement(slug: string, areas: StudioAreas, clearance: number, q: PlatePlacement, aspect: number): PrintCheck {
  const view = q.piece === 1 ? "front" : "back";
  const grid = areas[view];
  if (!grid || q.piece !== grid.piece) return { ok: false, reason: "This side has no verified print area." };
  const x = view === "front" ? q.fromCfIn : -q.fromCfIn;
  const check = (width: number, top: number) => checkPrintBounds(slug, view, grid, clearance, x, top, width,
    Math.round(width / aspect * 1000) / 1000);
  const result = check(q.widthIn, q.belowHpsIn);
  if (!result.ok && Number.isFinite(q.widthIn) && q.widthIn <= 14) {
    const pocket = slug === "standard-tote" && view === "front" && Math.abs(x) < TOTE.strapCentre - TOTE.strapHalfWidth;
    const belowSeam = Math.ceil((TOTE.body - TOTE.pocketStitch + clearance) * 8) / 8;
    // Offer the widest fit. Prefer the current shoulder/top offset if it fits.
    for (let w = Math.floor(q.widthIn * 8) / 8; w >= .5; w -= .125) {
      if (check(w, q.belowHpsIn).ok) { result.fitWidth = w; break; }
      if (pocket && q.belowHpsIn < belowSeam && check(w, belowSeam).ok) {
        result.fitWidth = w; result.fitBelowHpsIn = belowSeam; break;
      }
    }
  }
  return result;
}
