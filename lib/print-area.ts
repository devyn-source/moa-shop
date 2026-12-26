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
const TOTE = { body: 16.5, strapCentre: 4.30, strapHalfWidth: .92, pocketTop: 12.32, pocketStitch: 11.91, base: 2.75 };
const CAP_BRIM = 4.2;

// Outward-rounded print UV bounds of the work jacket hardware and welts.
// Units are inches from centre front and down from HPS. These only protect
// artwork on the mesh. Production measurements come from the garment passport.
const CHEST_ZIP = { left: 2.25, right: 8.625, top: 8.875, bottom: 10.25 };
const HAND_WELT = { inner: 3.875, top: 16.25, bottom: 22 };

export function workJacketConflict(x: number, top: number, width: number, height: number, clearance: number) {
  const half = width / 2 + clearance;
  if (Math.abs(x) < half + .625) return "Move the artwork clear of the front zipper.";
  if (x + half > CHEST_ZIP.left && x - half < CHEST_ZIP.right &&
      top < CHEST_ZIP.bottom + clearance && top + height > CHEST_ZIP.top - clearance)
    return "Move the artwork clear of the chest zip.";
  // The pocket lips run diagonally down and out on both panels.
  const outer = Math.abs(x) + half;
  const inner = Math.abs(x) - half;
  if (outer > HAND_WELT.inner && top < HAND_WELT.bottom + clearance &&
      top + height > HAND_WELT.top + Math.max(0, inner - 5.125) * .69 - clearance)
    return "Move the artwork clear of the hand pocket.";
}

export function trackJacketConflict(view: PlateView, x: number, top: number, width: number, height: number, clearance: number) {
  // Bounds of the torso and welts in the draped mesh's print UVs.
  // The alpha mask also covers the sleeves, stand and hardware.
  const outer = Math.abs(x) + width / 2 + clearance;
  const inner = Math.abs(x) - width / 2 - clearance;
  const bottom = top + height + clearance;
  if (view === "front" && inner < .4)
    return "Move the artwork clear of the zipper.";
  if (top < (view === "front" ? 4 : 1) + clearance && inner < 3.75)
    return "Move the artwork clear of the collar.";
  if (outer > (top < 8 ? 8 : 8.5))
    return "Move the artwork away from the armhole or side seam.";
  if (view === "front" && bottom > 15.125 && top < 22 + clearance && outer > 6.45)
    return "Move the artwork clear of the hand pocket.";
  if (bottom > 22.75)
    return "Keep the artwork above the gathered hem.";
}

export function checkPrintBounds(slug: string, view: PlateView, grid: Coverage, clearance: number,
  x: number, top: number, width: number, height: number): PrintCheck {
  const vintage = slug === "vintage-cut-tee";
  if (slug === "heavyweight-tee" || vintage) {
    // The capture includes the collar and the outstretched sleeves.
    // These bounds follow the printable body panels in box-tee.py.
    if (Math.abs(x) + width / 2 + clearance > (vintage ? 7.5 : 9.875))
      return { ok: false, reason: "Move the artwork away from the armhole or side seam." };
    if (top < (view === "front" ? (vintage ? 4.125 : 4.5) : 1.75) + clearance && Math.abs(x) - width / 2 < 4.125 + clearance)
      return { ok: false, reason: "Move the artwork clear of the collar." };
    if (top + height + clearance > (vintage ? 26 : 28))
      return { ok: false, reason: "Keep the artwork above the hem." };
  }
  if (slug === "track-jacket") {
    const reason = trackJacketConflict(view,x,top,width,height,clearance);
    if (reason) return { ok: false, reason };
  }
  if (slug === "work-jacket") {
    // The silhouette includes sleeves and the collar. Only torso panels
    // have printable UVs. Limit the box to the narrower upper body.
    const edge = top < 12.25 ? (view === "front" ? 8.5 : 9) : 9.75;
    if (Math.abs(x) + width / 2 + clearance > edge)
      return { ok: false, reason: "Move the artwork away from the armhole or side seam." };
    if (top + height + clearance > 27.25 - 2.25)
      return { ok: false, reason: "Keep the artwork above the waistband." };
    if (top < (view === "front" ? 5.75 : 1) + clearance && Math.abs(x) - width / 2 < 4.25 + clearance)
      return { ok: false, reason: "Move the artwork clear of the collar." };
  }
  if (slug === "work-jacket" && view === "front") {
    const reason = workJacketConflict(x, top, width, height, clearance);
    if (reason) return { ok: false, reason };
  }
  if (slug.endsWith("-jacket") && view === "front" && Math.abs(x) <= width / 2)
    return { ok: false, reason: "Move the artwork clear of the zipper." };
  if (slug === "dad-hat" && top + height > CAP_BRIM - clearance)
    return { ok: false, reason: "Keep the artwork above the cap brim." };
  if (slug === "standard-tote") {
    const reach = Math.abs(x) + width / 2;
    if (reach > TOTE.strapCentre - TOTE.strapHalfWidth - clearance && Math.abs(x) - width / 2 < TOTE.strapCentre + TOTE.strapHalfWidth + clearance)
      return { ok: false, reason: "Move the artwork clear of the handles." };
    if (top < 1.2 + clearance || reach > 7.5 - clearance)
      return { ok: false, reason: "Move the artwork away from the top or side seam." };
    if (reach <= TOTE.strapCentre && top < TOTE.body - TOTE.pocketStitch + clearance && top + height > TOTE.body - TOTE.pocketTop - clearance)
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
    const pocket = slug === "standard-tote" && Math.abs(x) < TOTE.strapCentre - TOTE.strapHalfWidth;
    const chestZip = slug === "work-jacket" && view === "front" && x > 0 &&
      q.belowHpsIn + q.widthIn / aspect > CHEST_ZIP.top - clearance;
    const seam = chestZip ? CHEST_ZIP.bottom : TOTE.body - TOTE.pocketStitch;
    const belowSeam = Math.ceil((seam + clearance) * 8) / 8;
    // Offer the widest fit. Prefer the current shoulder/top offset if it fits.
    for (let w = Math.floor(q.widthIn * 8) / 8; w >= .5; w -= .125) {
      if (check(w, q.belowHpsIn).ok) { result.fitWidth = w; break; }
      if ((pocket || chestZip) && q.belowHpsIn < belowSeam && check(w, belowSeam).ok) {
        result.fitWidth = w; result.fitBelowHpsIn = belowSeam; break;
      }
    }
  }
  return result;
}
