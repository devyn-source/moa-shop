// Writes the launch styles' garment specs into lib/garment-specs.generated.json.
// Size charts are the graded factory charts and are never touched here. BOM and
// construction follow the live product options and the mockup. A row is
// `_assumed: true` until MOA confirms it, which keeps the pack from a factory.
import fs from "node:fs";
const FILE = new URL("../lib/garment-specs.generated.json", import.meta.url);
const all = JSON.parse(fs.readFileSync(FILE, "utf8"));
const DATE = "2026-12-21";
const TBC = "TBC";
const f = (component, spec, composition, weight = TBC, ok = false, extra = {}) => ({ group: "fabric", component, spec, composition, weight, weightGsm: /gsm$/i.test(weight) ? parseInt(weight) : null, color: "GARMENT COLOUR", pantoneTcx: "", supplier: TBC, _assumed: !ok, ...extra });
const t = (component, spec, size, qty, color, composition = "") => ({ group: "trim", component, spec, composition, weight: "", weightGsm: null, size, qty, color, pantoneTcx: "", supplier: TBC, _assumed: true });
const c = (area, detail, view, xIn, yIn, stitch = "", spi = null, assumed = true) => ({ area, detail, stitch, spi, seamClass: "", at: { view, xIn, yIn }, _assumed: assumed });
const thread = t("SEWING THREAD", "SPUN POLYESTER", TBC, "AS NEEDED", "DTM");
const labels = (mini, place) => ({
  mainLabel: mini ? "" : `Woven damask, 2 x 1 in with 1/4 in end folds, ${place}`,
  careLabel: mini ? "Printed satin, 1 x 2 in folded, 4.5 in flat, inside back seam" : "Printed satin, 3 x 1.5 in centre fold, 6 in flat, wearer's left side seam inside",
  sizeLabel: mini ? "" : "Prints on the care label, one per size",
  hangTag: "2.5 x 5 in, 1.5 mm rigid board", fold: "Flat fold", polybag: "One unit per bag, size sticker on bag", _assumed: true });
const bag = { ...labels(true), careLabel: "Printed satin, 1 x 2 in folded, 4.5 in flat, inside side seam" };
const teeC = (y0, hem, sl) => [
  c("COLLAR", "1 IN RIB COLLAR, BACK NECK TAPE", "front", 0, y0 + .4, "301", 12),
  c("SHOULDER", "DROPPED SHOULDER", "front", 8.6, 2.4, "504", 12),
  c("SLEEVE HEM", "DOUBLE NEEDLE HEM", "front", -sl[0], sl[1], "406", 12),
  c("SIDE SEAM", "SIDE SEAMED BODY", "front", 9.3, 18, "504", 12),
  c("BOTTOM HEM", "DOUBLE NEEDLE HEM", "front", -5, hem, "406", 12)];
const S = {
  "heavyweight-tee": { fibre: ["100% COTTON"],
    bom: [f("BODY + SLEEVES", "COMPACT COTTON JERSEY, PRE-SHRUNK", "100% COTTON", "260 GSM", true), f("COLLAR", "1 X 1 RIB, SELF COLOUR", "100% COTTON"), t("NECK TAPE", "BACK NECK TAPE", "3/8 IN", "1", "DTM"), thread],
    construction: teeC(3.6, 28.4, [14.6, 11.5]), labels: labels(false, "centre back neck inside") },
  "vintage-cut-tee": { fibre: ["100% COTTON"],
    bom: [f("BODY + SLEEVES", "COMPACT COTTON JERSEY", "100% COTTON", "260 GSM", true), f("COLLAR", "1 X 1 RIB, SELF COLOUR", "100% COTTON"), t("NECK TAPE", "BACK NECK TAPE", "3/8 IN", "1", "DTM"), thread],
    construction: teeC(3.6, 26.2, [13.6, 10.6]), labels: labels(false, "centre back neck inside") },
  "heavyweight-hoodie": { fibre: ["100% COTTON"],
    bom: [f("BODY, SLEEVES, HOOD, POCKET", "COTTON FLEECE", "100% COTTON", "480 GSM", true), f("CUFFS + HEM", "RIB, SELF COLOUR", TBC), t("NECK TAPE", "BACK NECK TAPE", "3/8 IN", "1", "DTM"), thread],
    construction: [
      c("HOOD", "CROSSOVER FRONT, SELF LINED, NO DRAWCORD, NO EYELETS", "front", 1.5, -2, "301", 10),
      c("SHOULDER", "DROPPED SHOULDER", "front", -10, 4, "504 + 406", 12),
      c("POCKET", "KANGAROO POCKET, DOUBLE NEEDLE TOPSTITCH, BARTACKED OPENINGS", "front", 6.2, 17, "301 + BARTACK", 10),
      c("CUFF", "RIB CUFF, 2 1/4 IN", "front", -15.6, 25.6, "504 + 406", 12, false),
      c("HEM", "RIB HEM, 2 1/4 IN", "front", 5, 24.2, "504 + 406", 12, false)], labels: labels(false, "centre back neck inside") },
  "work-jacket": { fibre: ["SHELL: 100% COTTON", "LINING: 100% ACETATE"],
    date: "2026-12-22",
    open: ["Confirm the left chest zip dimensions, placement, tape, teeth and pull against the sample.",
      "Verify the covered front zip, shoulder stitching, continuous back and waist tabs.",
      "Reconcile hand pocket positions and sleeve dimensions with the graded chart before cutting."],
    bom: [f("SHELL", "COTTON CANVAS", "100% COTTON", "12 OZ", true), f("LINING", "ACETATE LINING", "100% ACETATE", TBC, true, { color: TBC }), f("COLLAR", "8 WALE CORDUROY, ONE SHADE FROM SHELL", "100% COTTON", TBC, false, { color: "TONAL" }), t("FRONT ZIPPER", "TWO WAY METAL ZIPPER", TBC, "1", "ANTIQUE BRASS"), t("LEFT CHEST ZIPPER", "WELT POCKET ZIPPER", TBC, "1", TBC), t("CUFF BUTTON", "METAL SHANK BUTTON", TBC, "2", "ANTIQUE BRASS"), thread],
    construction: [
      c("COLLAR", "CORDUROY COLLAR, TOPSTITCHED EDGE", "front", 3, 2.6, "301", 10),
      c("FRONT", "COVERED FRONT ZIPPER", "front", 0, 14),
      // Arrows locate the features in the 3D view. They are not cut dimensions.
      c("LEFT CHEST", "HORIZONTAL ZIP WELT POCKET. CONFIRM FINISHED SIZE AND PLACEMENT.", "front", 5.25, 9.57),
      c("POCKETS", "SLANTED WELT HAND POCKETS, BARTACKED", "front", -5, 18, "301 + BARTACK", 8),
      c("BACK", "CONTINUOUS BACK PANEL", "back", 5, 5.4),
      c("WAIST", "SIDE ADJUSTMENT TABS. CONFIRM TRIMS.", "back", -9.3, 26.1),
      c("CUFF", "3 IN CUFF WITH ONE BUTTON", "back", 14.4, 26.6, "301", 8, false),
      c("HEM", "2 1/4 IN HEM BAND", "back", -4, 25.4, "301", 8, false)], labels: labels(false, "centre back neck inside, on lining") },
  "track-jacket": { fibre: ["SHELL: 100% NYLON", "LINING: 100% POLYESTER"],
    bom: [f("SHELL", "NYLON TASLAN, 4 PLY", "100% NYLON", TBC, true), f("LINING", "POLY MESH", "100% POLYESTER", TBC, true, { color: "DTM" }), t("FRONT ZIPPER", "FULL LENGTH ZIPPER, METAL PULL", TBC, "1", "SILVER"), t("HEM + CUFF ELASTIC", "WOVEN ELASTIC", "1 IN CUFF, 1 1/4 IN HEM", "3", "WHITE"), t("HEM DRAWCORD", "ELASTIC CORD WITH TOGGLE", TBC, "2", "DTM"), thread],
    construction: [
      c("COLLAR", "3 IN STAND COLLAR", "front", 2.4, -1, "301", 10, false),
      c("FRONT", "FULL LENGTH ZIPPER TO TOP OF COLLAR", "front", 0, 13, "301", 10),
      c("HEM DRAWCORD", "ELASTIC CORD AND TOGGLE AT EACH SIDE", "front", -7.4, 26.4),
      c("BACK YOKE", "BACK YOKE SEAM", "back", 5, 5, "301", 10),
      c("SLEEVE", "ONE SEAM DOWN BACK OF SLEEVE", "back", -10.6, 15, "504 + 301", 10),
      c("CUFF", "1 IN ELASTIC CUFF", "back", 12.2, 28, "301", 10, false),
      c("HEM", "1 1/4 IN ELASTIC HEM", "back", -4, 24, "301", 10, false)], labels: labels(false, "centre back neck inside") },
  "dad-hat": { code: "CAP101", name: "Twill Dad Hat", category: "headwear", fibre: ["100% COTTON"],
    bom: [f("CROWN + BRIM", "COTTON TWILL", "100% COTTON", TBC, true), t("SWEATBAND", "COTTON TWILL", TBC, "1", "DTM"), t("EYELETS", "EMBROIDERED EYELET", TBC, "6", "DTM"), t("TOP BUTTON", "SELF FABRIC COVERED", TBC, "1", "DTM"), t("BACK STRAP", "SELF FABRIC, METAL SLIDE BUCKLE", TBC, "1", "DTM"), t("BRIM INSERT", "PE BOARD, CURVED", TBC, "1", "NATURAL"), thread],
    construction: [
      c("CROWN", "SIX PANELS, UNSTRUCTURED", "front", 1.4, 1.4, "", null, false),
      c("EYELETS", "SIX EMBROIDERED EYELETS", "front", -1.25, .84),
      c("BRIM", "PRE-CURVED BRIM, FOUR ROWS OF TOPSTITCH", "front", 1.8, 5.2, "301"),
      c("BACK", "ADJUSTABLE STRAP, ONE SIZE", "front", -3.1, 3.4, "", null, false)], labels: labels(true),
    open: ["Crown height, circumference and strap adjustment range", "Print scale uses a 6.5 in front view height, needs a sample measurement"] },
  "rib-knit-beanie": { code: "BNI101", name: "Rib Knit Beanie", category: "headwear", fibre: ["100% COTTON"],
    bom: [f("BODY + CUFF", "RIB KNIT, COTTON YARN", "100% COTTON", TBC, true)],
    construction: [
      c("CROWN", "GATHERED CROWN SEAM", "front", .1, .6),
      c("BODY", "RIB KNIT BODY", "front", -3, 3.6, "", null, false),
      c("CUFF", "FOLDED RIB CUFF", "front", 3.2, 7.6, "", null, false)], labels: labels(true),
    open: ["Gauge, relaxed width, flat height, cuff height and stretch", "Print scale uses a 9 in flat height, needs a sample measurement"] },
  "standard-tote": { code: "TOT101", name: "Standard Tote", category: "bag", fibre: ["100% COTTON"],
    bom: [f("BODY + BASE", "COTTON CANVAS", "100% COTTON", "14 OZ", true), t("HANDLES", "WEBBING, RUNS TO THE BASE", TBC, "2", "DTM"), thread],
    poms: [["A", "BODY WIDTH", 15], ["B", "BODY HEIGHT", 16.5], ["C", "GUSSET DEPTH", 4.75]],
    construction: [
      c("HANDLES", "WEBBING HANDLES, STITCHED DOWN TO THE BASE", "front", 2.9, -6, "301"),
      c("TOP EDGE", "TURNED AND TOPSTITCHED TOP HEM", "front", -5.6, .3, "301"),
      c("POCKET", "FRONT POCKET BETWEEN THE HANDLES", "front", 0, 4.4, "301"),
      c("BASE", "CANVAS BASE PANEL", "back", 4, 15.6, "301"),
      c("SEAMS", "REINFORCED SIDE SEAMS", "back", -8.6, 8, "301")], labels: bag,
    open: ["Handle width and drop", "Pocket depth", "Mockup body measures wider than the 38 cm spec"] },
};
for (const [slug, s] of Object.entries(S)) {
  const old = all[slug];
  all[slug] = {
    styleNumber: s.code ?? old.styleNumber, styleName: s.name ?? old.styleName, category: s.category ?? old.category,
    fibreContent: s.fibre, bom: s.bom,
    sizeChart: old?.sizeChart?.poms?.length && !s.poms ? { ...old.sizeChart, poms: old.sizeChart.poms.map((p) => ({ ...p, name: fix(p.name) })) }
      : { baseSize: "ONE", poms: (s.poms ?? []).map(([code, name, v]) => ({ code, name, tolerance: 0.5, bySize: { ONE: v }, _assumed: false })) },
    construction: s.construction, labelsPackaging: s.labels, flatsNeeded: ["front", "back"].slice(0, slug === "dad-hat" || slug === "rib-knit-beanie" ? 1 : 2),
    openQuestions: s.open ?? [], _generatedAt: s.date ?? DATE, _status: "draft",
  };
}
function fix(n) { return n.toUpperCase().replace("SHOUDLER", "SHOULDER").replace("AMRHOLE", "ARMHOLE").replace("FOLED", "FOLDED").replace(/FORWAR$/, "FORWARD").replace(/^POCKE /, "POCKET ").replace("HOODIE WIDTH", "HOOD WIDTH").replace(/-1" (FM|FROM|UNDER|DOWN FM) ARMHOLE/, ", 1 IN BELOW ARMHOLE").replace(/-7" DOWN FM ARMHOLE/, ", 7 IN BELOW ARMHOLE").replace(/ ?-7" (DOWN )?FM HPS/, ", 7 IN BELOW HPS").replace(/-FROM CB/, ", FROM CB").replace(/-HPS$/, ", FROM HPS").replace(/-CLOSE$/, ", CLOSED").replace("PKT", "POCKET"); }
fs.writeFileSync(FILE, JSON.stringify(all, null, 2) + "\n");
