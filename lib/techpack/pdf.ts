// The MOA tech pack, drawn to the TPK template: letter landscape, eight header
// boxes, rust page tab, measured graphics with red arrows, artwork at 1:1.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb, pushGraphicsState, popGraphicsState, rectangle, clip as clipOp, endPath, type PDFFont, type PDFImage, type PDFEmbeddedPage, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { GarmentPassport } from "../garment-spec";
import type { Mockup } from "./mockup";

export type PackGraphic = {
  name: string; view: "front" | "back"; method: string; colours: string; fileName: string;
  widthIn: number; heightIn: number; belowHpsIn: number; fromCenterIn: number; rotDeg?: number;
  file: { bytes: Buffer; type: "pdf" | "png" | "jpg" } | null;
  light?: boolean; // pale artwork is shown on the garment colour so it can be seen
};
export type PackInput = {
  spec: GarmentPassport; sizeRange: string; date: string; vendor: string; projectNumber: string; brand: string; stage: string;
  colour: { name: string; tcx: string; hex: string }; fabric: { composition?: string; liner?: string; weight?: string } | null;
  mockups: Partial<Record<"front" | "back", Mockup>>; blanks: Partial<Record<"front" | "back", Mockup>>; graphics: PackGraphic[];
};

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const INK = hex("#000000"), RUST = hex("#B04731"), CREAM = hex("#EEEAE3"), RED = hex("#E3202A"), GRID = hex("#CFCFCF"), DIE = hex("#EC008C");
const IN = 72;
// fractions of an inch as a pattern room writes them
export function inches(v: number): string {
  const e = Math.round(v * 8), w = Math.floor(Math.abs(e) / 8), n = Math.abs(e) % 8;
  const fr = ["", "1/8", "1/4", "3/8", "1/2", "5/8", "3/4", "7/8"][n];
  return [w || !fr ? String(w) : "", fr].filter(Boolean).join(" ");
}
// "100% cotton twill" -> "100% COTTON": labels and content cells state fibre only
const fibres = (s: string) => (s.match(/\d+% [a-z]+/gi) ?? [s]).join(", ").toUpperCase();
const dec = (v: number) => String(Math.round(v * 100) / 100);
const upper = (s: string) => s.toUpperCase().replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7E\u00C0-\u00FF]/g, "");

export async function drawTechPack(d: PackInput): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const dir = path.join(process.cwd(), "public/brand/fonts");
  const [R, B] = await Promise.all(["Regular", "SemiBold"].map(async (w) => pdf.embedFont(await readFile(path.join(dir, `Archivo_Expanded-${w}.ttf`)), { subset: true, features: { liga: false } })));
  const logo = await pdf.embedPng(await readFile(path.join(process.cwd(), "public/brand/logos/moa-logo.png")));
  const styleName = upper(d.spec.styleName);
  pdf.setTitle(`${d.spec.styleNumber} ${d.spec.styleName}`); pdf.setAuthor("MOA");

  // ---- drawing helpers, measured from the top left like the template ----
  const make = (p: PDFPage) => {
    const H = p.getHeight();
    const lines = (s: string, f: PDFFont, size: number, w: number) => {
      const out: string[] = [];
      for (const para of s.split("\n")) {
        let cur = "";
        for (const word of para.split(" ")) { const next = cur ? `${cur} ${word}` : word; if (cur && f.widthOfTextAtSize(next, size) > w) { out.push(cur); cur = word; } else cur = next; }
        out.push(cur);
      }
      return out;
    };
    const text = (s: string, x: number, y: number, size: number, o: { f?: PDFFont; c?: typeof INK; w?: number; al?: "c" | "r"; one?: boolean; lh?: number } = {}) => {
      const f = o.f ?? R, w = o.w ?? 9999;
      if (o.one) while (size > 4.5 && f.widthOfTextAtSize(s, size) > w) size -= 0.25; // one-line fields shrink to fit
      const ls = o.one ? [s] : lines(s, f, size, w), lh = o.lh ?? size * 1.25;
      ls.forEach((l, i) => { const tw = f.widthOfTextAtSize(l, size); p.drawText(l, { x: o.al === "c" ? x + (w - tw) / 2 : o.al === "r" ? x + w - tw : x, y: H - y - size * 0.82 - i * lh, size, font: f, color: o.c ?? INK }); });
      return ls.length * lh;
    };
    const line = (x1: number, y1: number, x2: number, y2: number, c = GRID, t = 0.6, dash?: number[]) => p.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, color: c, thickness: t, dashArray: dash });
    const box = (x: number, y: number, w: number, h: number, o: { fill?: typeof INK; stroke?: typeof INK; t?: number; dash?: number[] } = {}) => p.drawRectangle({ x, y: H - y - h, width: w, height: h, ...(o.fill ? { color: o.fill } : { borderColor: o.stroke ?? INK, borderWidth: o.t ?? 1, borderDashArray: o.dash }) });
    const arrow = (x1: number, y1: number, x2: number, y2: number) => {
      line(x1, y1, x2, y2, RED, 0.9);
      const a = Math.atan2(y2 - y1, x2 - x1), s = Math.min(4, Math.hypot(x2 - x1, y2 - y1) / 3);
      for (const [x, y, q] of [[x1, y1, a], [x2, y2, a + Math.PI]] as const) for (const z of [0.45, -0.45]) line(x, y, x + s * Math.cos(q + z), y + s * Math.sin(q + z), RED, 0.9);
    };
    const image = (im: PDFImage, x: number, y: number, w: number, h: number) => p.drawImage(im, { x, y: H - y - h, width: w, height: h });
    return { p, H, W: p.getWidth(), text, line, box, arrow, image };
  };
  type Pen = ReturnType<typeof make>;

  const page = (type: string, W = 792, H = 612): Pen => {
    const g = make(pdf.addPage([W, H])), portrait = W < 700;
    const head = [["STYLE ID:", d.spec.styleNumber], ["SIZE RANGE:", d.sizeRange], ["DATE CREATED:", d.date], ["VENDOR:", d.vendor], ["PROJECT NUMBER:", d.projectNumber], ["BRAND:", d.brand], ["STAGE:", d.stage], ["SAMPLE SIZE:", d.spec.sizeChart.baseSize === "ONE" ? "ONE SIZE" : d.spec.sizeChart.baseSize]];
    const gap = portrait ? 150 : 198, bw = portrait ? 140 : 184;
    head.forEach(([l, v], i) => { const x = 8 + (i % 4) * gap, y = 8 + Math.floor(i / 4) * 49; g.box(x, y, bw, 45); g.text(l, x + 8, y + 8, portrait ? 7.5 : 9, { w: bw - 14, one: true }); g.text(upper(v), x + 8, y + 26, portrait ? 7.5 : 9, { f: B, w: bw - 14, one: true }); });
    g.box(0, H - 37, W, 37); g.box(0, H - 37, 187, 37, { fill: RUST });
    g.text(type, 0, H - 23, 10, { c: CREAM, w: 187, al: "c" });
    g.text(`STYLE NAME: ${styleName}`, 197, H - (portrait ? 25 : 27), portrait ? 11 : 17, { w: W - 197 - 100, one: true });
    const lh = 26, lw = (lh * logo.width) / logo.height; g.image(logo, W - lw - 10, H - 31.5, lw, lh);
    return g;
  };
  const jpgs: Partial<Record<"front" | "back", PDFImage>> = {};
  for (const v of ["front", "back"] as const) if (d.mockups[v]) jpgs[v] = await pdf.embedJpg(d.mockups[v]!.jpg);
  const blanks: typeof jpgs = {};
  for (const v of ["front", "back"] as const) if (d.blanks[v]) blanks[v] = await pdf.embedJpg(d.blanks[v]!.jpg);
  const views = (["front", "back"] as const).filter((v) => d.mockups[v]);

  // Place a mockup so its garment fills a frame. Returns inches -> page points.
  const place = (g: Pen, v: "front" | "back", x: number, y: number, w: number, h: number, im = jpgs[v]!) => {
    const m = d.mockups[v]!, [x0, y0, x1, y1] = m.bbox, k = Math.min(w / (x1 - x0), h / (y1 - y0));
    const ox = x + (w - (x1 - x0) * k) / 2 - x0 * k, oy = y + (h - (y1 - y0) * k) / 2 - y0 * k;
    // The photo's white margin would cover its neighbours: clip to the garment box.
    const pad = 4, H = g.H;
    g.p.pushOperators(...clip(ox + x0 * k - pad, H - (oy + y1 * k + pad), (x1 - x0) * k + pad * 2, (y1 - y0) * k + pad * 2));
    g.image(im, ox, oy, m.w * k, m.h * k);
    g.p.pushOperators(popGraphicsState());
    return { X: (inX: number) => ox + (m.cfX + inX * m.pxPerIn) * k, Y: (inY: number) => oy + (m.hpsY + inY * m.pxPerIn) * k, left: ox + x0 * k, right: ox + x1 * k, top: oy + y0 * k, bottom: oy + y1 * k };
  };
  const datum = d.spec.category === "headwear" || d.spec.category === "bag" ? "TOP EDGE" : "HPS";
  const colourLine = `${d.colour.name}${d.colour.tcx ? ` ${d.colour.tcx}` : ""}`;
  const across = (q: PackGraphic) => { const o = Math.abs(q.fromCenterIn) < 0.06, c = q.view === "back" ? "CB" : "CF"; const left = (q.view === "front") === q.fromCenterIn > 0; return o ? `CENTRED ON ${c}` : `CENTRE OF ART ${dec(Math.abs(q.fromCenterIn))} IN FROM ${c}, WEARER'S ${left ? "LEFT" : "RIGHT"}`; };

  // 1. COVER
  {
    const g = page("COVER PAGE"), w = views.length === 1 ? 460 : 372;
    views.forEach((v, i) => { const x = views.length === 1 ? 166 : 12 + i * 396; place(g, v, x + 8, 122, w - 16, 408); g.text(v.toUpperCase(), x, 546, 9, { f: B, w, al: "c" }); });
    g.text(`COLOUR: ${upper(colourLine)}`, 8, 560, 8);
  }

  // 2. GRAPHIC DETAILS, one page per printed side
  for (const v of views) {
    const list = d.graphics.filter((q) => q.view === v); if (!list.length) continue;
    const g = page("GRAPHIC DETAILS");
    g.text("GRAPHIC", 8, 120, 8); g.text("COLOUR", 92, 120, 8); g.text("TECHNIQUE / SIZE / PLACEMENT", 176, 120, 8, { w: 142, one: true });
    let y = 138; g.line(8, 133, 318, 133);
    for (const q of list) {
      const h = Math.max(g.text(upper(q.name), 8, y, 7.5, { f: B, w: 78 }), g.text(upper(q.colours), 92, y, 7, { w: 78 }),
        g.text([upper(q.method), `${dec(q.widthIn)} IN W X ${dec(q.heightIn)} IN H`, `TOP OF ART ${dec(q.belowHpsIn)} IN BELOW ${datum}`, across(q), ...(q.rotDeg ? [`ROTATED ${Math.round(q.rotDeg)} DEGREES CLOCKWISE`] : [])].join("\n"), 176, y, 7, { w: 142, lh: 9.6 }));
      y += h + 8; g.line(8, y - 5, 318, y - 5);
    }
    g.line(87, 116, 87, y - 5); g.line(171, 116, 171, y - 5);
    const m = place(g, v, 372, 126, 372, 420);
    g.text(v.toUpperCase(), 372, 556, 8, { f: B, w: 372, al: "c" });
    for (const q of list) {
      const x0 = m.X(q.fromCenterIn - q.widthIn / 2), x1 = m.X(q.fromCenterIn + q.widthIn / 2), y0 = m.Y(q.belowHpsIn), y1 = m.Y(q.belowHpsIn + q.heightIn), hps = m.Y(0), cf = m.X(0);
      const label = (s: string, x: number, yy: number, al?: "c" | "r") => { const w = B.widthOfTextAtSize(s, 7); const xx = al === "c" ? x - w / 2 : al === "r" ? x - w : x; g.p.drawRectangle({ x: xx - 1.5, y: g.H - yy - 8, width: w + 3, height: 9, color: rgb(1, 1, 1), opacity: 0.86 }); g.text(s, xx, yy, 7, { f: B, c: RED }); };
      g.box(x0, y0, x1 - x0, y1 - y0, { stroke: RED, t: 0.6, dash: [3, 2] });
      g.arrow(x0, y1 + 8, x1, y1 + 8); label(`${dec(q.widthIn)} IN`, (x0 + x1) / 2, y1 + 12, "c");
      g.arrow(x1 + 8, y0, x1 + 8, y1); label(`${dec(q.heightIn)} IN`, x1 + 13, (y0 + y1) / 2 - 4);
      const px = x0 + (x1 - x0) * 0.25;
      g.line(px - 26, hps, px + 26, hps, RED, 0.6); label(datum, px - 29, hps - 4, "r"); g.arrow(px, hps, px, y0); label(`${dec(q.belowHpsIn)} IN`, px - 4, (hps + y0) / 2 - 4, "r");
      if (Math.abs(q.fromCenterIn) >= 0.06) {
        const ay = Math.min(y1 + 34, m.bottom - 12), ax = (x0 + x1) / 2;
        g.line(cf, ay - 7, cf, ay + 7, RED, 0.6); g.line(ax, y1 + 22, ax, ay + 4, RED, 0.5, [2, 2]); g.arrow(cf, ay, ax, ay); label(`${dec(Math.abs(q.fromCenterIn))} IN FROM ${v === "back" ? "CB" : "CF"}`, (cf + ax) / 2, ay + 5, "c");
      }
    }
  }

  // 3. ARTWORK at 1:1. The sheet grows when the print is larger than letter.
  for (const q of d.graphics) {
    const w = q.widthIn * IN, h = q.heightIn * IN, W = Math.max(792, Math.ceil(w + 160)), H = Math.max(612, Math.ceil(h + 270));
    const g = page("ARTWORK", W, H), x = (W - w) / 2, y = 150 + (H - 37 - 60 - 150 - h) / 2;
    g.text(`${upper(q.name)}${upper(q.name).includes(upper(q.view)) ? "" : `, ${upper(q.view)}`}. SCALE 1:1. PRINT THIS PAGE AT 100%.`, 8, 118, 8, { f: B });
    let vector = false;
    if (q.light) { const n = d.colour.hex.replace("#", ""), ch = (i: number) => parseInt(n.slice(i, i + 2), 16) / 255; g.p.drawRectangle({ x: x - 14, y: H - y - h - 14, width: w + 28, height: h + 28, color: rgb(ch(0), ch(2), ch(4)) }); }
    if (q.file?.type === "pdf") {
      const src = await PDFDocument.load(q.file.bytes), first = src.getPage(0), [em]: PDFEmbeddedPage[] = [await pdf.embedPage(first, cropOf(first))];
      g.p.drawPage(em, { x, y: H - y - h, width: w, height: h }); vector = true;
    } else if (q.file) {
      const im = q.file.type === "png" ? await pdf.embedPng(q.file.bytes) : await pdf.embedJpg(q.file.bytes); g.image(im, x, y, w, h);
    } else g.text("ARTWORK FILE NOT AVAILABLE", x, y + h / 2 - 5, 10, { f: B, w, al: "c" });
    for (const [cx, cy, sx, sy] of [[x, y, -1, -1], [x + w, y, 1, -1], [x, y + h, -1, 1], [x + w, y + h, 1, 1]]) { const o = q.light ? 15 : 4; g.line(cx + sx * o, cy, cx + sx * (o + 9), cy, DIE, 0.5); g.line(cx, cy + sy * o, cx, cy + sy * (o + 9), DIE, 0.5); }
    g.arrow(x, y + h + 28, x + w, y + h + 28); g.text(`${dec(q.widthIn)} IN`, x, y + h + 33, 8, { f: B, c: RED, w, al: "c" });
    g.arrow(x + w + 28, y, x + w + 28, y + h); g.text(`${dec(q.heightIn)} IN`, x + w + 34, y + h / 2 - 4, 8, { f: B, c: RED });
    g.text(`TECHNIQUE: ${upper(q.method)}     COLOUR: ${upper(q.colours)}     FILE: ${upper(q.fileName).slice(0, 60)}, ${vector ? "VECTOR" : "RASTER"}`, 8, H - 54, 7.5, { w: W - 16, one: true });
  }

  // 4. CONSTRUCTION, called out on the mockup
  const seams = d.spec.construction;
  if (seams.length) {
    views.forEach((v) => {
      if (!seams.some((s) => (s.at?.view ?? "front") === v)) return;
      const g = page("DETAILS PAGE"), x = 0, w = 792, col = 170, m = place(g, v, x + col + 10, 130, w - col * 2 - 20, 400, blanks[v]);
      g.text(v.toUpperCase(), x, 546, 8, { f: B, w, al: "c" });
      const items = seams.filter((s) => (s.at?.view ?? "front") === v).map((s) => ({ s, px: m.X(s.at?.xIn ?? 0), py: m.Y(s.at?.yIn ?? 0) }));
      for (const side of [-1, 1]) {
        // each callout goes to its nearer margin, kept clear of the one above
        let next = 124;
        for (const it of items.filter((q) => (q.px < x + w / 2 - 1 ? -1 : 1) === side).sort((a, b) => a.py - b.py)) {
          const tx = side < 0 ? x + 8 : x + w - col - 2, ty = Math.max(next, it.py - 12);
          const h = g.text(it.s.area, tx, ty, 7, { f: B, c: RED, w: col }) + g.text([it.s.detail, it.s.stitch && `STITCH ${it.s.stitch}`, it.s.spi && `${it.s.spi} SPI`].filter(Boolean).join("\n"), tx, ty + 9.5, 6.5, { c: RED, w: col, lh: 8.4 });
          next = ty + h + 12;
          g.line(side < 0 ? tx + B.widthOfTextAtSize(it.s.area, 7) + 4 : tx - 3, ty + 4, it.px, it.py, RED, 0.6); g.p.drawCircle({ x: it.px, y: g.H - it.py, size: 1.6, color: RED });
        }
      }
    });
  }

  // 5. SIZE CHART, numbers only
  const poms = d.spec.sizeChart.poms;
  if (poms.length) {
    const g = page("SIZE CHART"), order = ["XS", "S", "M", "L", "XL", "XXL", "3XL", "ONE"], sizes = order.filter((s) => poms.some((q) => q.bySize[s] !== undefined));
    const x = 30, nameW = 270, tolW = 66, cw = (732 - 34 - nameW - tolW) / sizes.length, rh = Math.min(20, 410 / (poms.length + 1)), y0 = 120;
    g.box(x, y0, 732, rh, { fill: RUST });
    const put = (vals: string[], y: number, c = INK, f = R) => { let cx = x; const ws = [34, nameW, tolW, ...sizes.map(() => cw)]; vals.forEach((s, i) => { g.text(s, cx + 6, y + rh / 2 - 4, 8, { f, c, w: ws[i] - 10, al: i > 1 ? "c" : undefined, one: true }); cx += ws[i]; }); };
    put(["", "MEASUREMENT, INCHES", "TOL. +/-", ...sizes.map((s) => (s === "ONE" ? "ONE SIZE" : s))], y0, CREAM, B);
    poms.forEach((q, i) => { const y = y0 + rh * (i + 1); put([q.code, upper(q.name), inches(q.tolerance), ...sizes.map((s) => inches(q.bySize[s]))], y); g.line(x, y + rh, x + 732, y + rh); });
    let cx = x; for (const w of [34, nameW, tolW, ...sizes.map(() => cw)]) { g.line(cx, y0, cx, y0 + rh * (poms.length + 1)); cx += w; } g.line(cx, y0, cx, y0 + rh * (poms.length + 1));
  }

  // 6. BOM, portrait
  {
    const g = page("BOM", 612, 792); let y = 122;
    const v = (s?: string | null) => (s && s.trim() ? upper(s) : "TBC");
    const table = (title: string, cols: string[], rows: string[][]) => {
      if (!rows.length) return;
      g.box(8, y, 128, 24, { fill: RUST }); g.text(title, 18, y + 8, 9, { c: CREAM }); cols.forEach((c, i) => g.text(c, 148 + i * 92, y + 8, 6.8, { w: 88, al: "c", one: true, f: B }));
      const top = y + 24; y = top + 7;
      for (const r of rows) { const h = Math.max(g.text(r[0], 8, y, 7, { w: 132, f: B, lh: 9 }), ...r.slice(1).map((c, i) => g.text(c, 148 + i * 92, y, 6.6, { w: 88, al: "c", lh: 8.6 }))); y += h + 7; g.line(8, y - 3, 604, y - 3); y += 3; }
      for (let i = 0; i < 5; i++) g.line(144 + i * 92, top, 144 + i * 92, y - 6); y += 14;
    };
    const shell = d.spec.bom.find((r) => r.group === "fabric");
    const colour = (c: string) => (c === "GARMENT COLOUR" ? upper(colourLine) : v(c));
    table("FABRIC", ["FABRIC NAME", "SUPPLIER", "WEIGHT", "CONTENT", "COLOUR"], d.spec.bom.filter((r) => r.group === "fabric").map((r) => {
      const lining = /LINING/.test(r.component);
      // the fabric tier the customer bought overrides the base cloth
      const comp = r === shell ? d.fabric?.composition : null;
      return [r.component, lining && d.fabric?.liner ? v(d.fabric.liner.replace(/ liner$/i, "")) : v(r.spec), v(r.supplier), r === shell && /\d/.test(d.fabric?.weight ?? "") ? v(d.fabric!.weight!.replace(/(\d)\s*(oz|gsm)/i, "$1 $2")) : v(r.weight), comp ? fibres(comp) : lining && d.fabric?.liner && !d.fabric.liner.toUpperCase().includes(r.composition.split(" ").pop()!.slice(0, 4)) && !/mesh/i.test(d.fabric.liner) ? "TBC" : v(r.composition), colour(r.color)];
    }));
    table("TRIMS", ["DESCRIPTION", "SUPPLIER", "SIZE", "QTY", "COLOUR"], d.spec.bom.filter((r) => r.group === "trim").map((r) => [r.component, v(r.spec), v(r.supplier), v(r.size), v(r.qty), v(r.color)]));
    const L = d.spec.labelsPackaging, cut = (s: string) => { const [a, ...b] = s.split(","); return [a, b.join(",").trim()]; };
    const row = (n: string, s: string, how: string) => { const [a, b] = cut(s); const m = b.match(/^(.*?(?:in|folds|flat|board)(?:, [\d.]+ in flat)?)(?:, (.*))?$/i); return [n, v(a), "TBC", v(m?.[1] ?? b), v(m?.[2] ?? (n === "HANGTAG" ? "ATTACHED TO GARMENT" : "ONE PER UNIT")), how]; };
    table("LABELS + PACKING", ["DESCRIPTION", "SUPPLIER", "SIZE", "PLACEMENT", "APPLICATION"], [
      ...(L.mainLabel ? [row("MAIN LABEL", L.mainLabel, "SEWN")] : []), row("CARE LABEL", L.careLabel, "SEWN"),
      ["HANGTAG", "RIGID BOARD, 1.5 MM", "TBC", "2.5 X 5 IN", "ONE PER UNIT", "TBC"], ["POLYBAG", v(L.polybag.split(",")[0]), "TBC", "TBC", "ONE PER UNIT", v(L.polybag.split(",")[1])]]);
  }

  // 7. LABELS at 1:1
  {
    const g = page("LABELS"), mini = !d.spec.labelsPackaging.mainLabel, fibre = (d.spec.fibreContent ?? []).map(upper);
    const content = d.fabric?.composition && fibre.length === 1 ? [fibres(d.fabric.composition)] : fibre;
    const flat = (mini ? 4.5 : 6) * IN, tall = (mini ? 1 : 1.5) * IN, sa = 0.25 * IN, x = (792 - flat) / 2, y = mini ? 240 : 340; // drawn flat, on its side
    g.text("ALL LABELS AT 1:1", 8, 118, 8, { f: B });
    if (!mini) {
      const mx = (792 - 2.5 * IN) / 2, my = 160; g.box(mx, my, 2.5 * IN, IN, { stroke: DIE, t: 0.6 }); for (const q of [0.25, 2.25]) g.line(mx + q * IN, my, mx + q * IN, my + IN, DIE, 0.5, [3, 2]);
      g.text(upper(d.brand), mx + 0.35 * IN, my + 28, 14, { f: B, w: 1.8 * IN, al: "c", one: true });
      g.arrow(mx + 0.25 * IN, my + IN + 14, mx + 2.25 * IN, my + IN + 14); g.text("2 IN FINISHED, 1/4 IN END FOLDS", mx, my + IN + 19, 7, { f: B, c: RED, w: 2.5 * IN, al: "c" });
      g.arrow(mx - 12, my, mx - 12, my + IN); g.text("1 IN", mx - 40, my + 32, 7, { f: B, c: RED });
      g.text("MAIN LABEL", mx, my - 22, 8, { f: B });
    }
    g.box(x, y, flat, tall, { stroke: DIE, t: 0.6 }); g.line(x + flat / 2, y, x + flat / 2, y + tall, DIE, 0.5, [3, 2]);
    for (const q of [sa, flat - sa]) g.line(x + q, y, x + q, y + tall, DIE, 0.5, [3, 2]);
    g.text("CARE LABEL", x, y - 18, 8, { f: B });
    const fs = mini ? 6 : 8, half = flat / 2 - sa - 14;
    g.text([d.spec.sizeChart.baseSize === "ONE" ? "ONE SIZE" : `SIZE ${d.spec.sizeChart.baseSize}`, ...content, "MADE IN CHINA"].join("\n"), x + sa + 8, y + 12, fs, { f: B, w: half, lh: fs * 1.7 });
    g.text("CARE INSTRUCTIONS: TBC", x + flat / 2 + 8, y + 12, fs, { w: half, lh: fs * 1.6 });
    g.arrow(x, y + tall + 14, x + flat, y + tall + 14); g.text(`${dec(flat / IN)} IN FLAT, CENTRE FOLD, 1/4 IN SEAM ALLOWANCE EACH END`, x, y + tall + 19, 7, { f: B, c: RED, w: flat, al: "c" });
    g.arrow(x - 12, y, x - 12, y + tall); g.text(`${dec(tall / IN)} IN`, x - 52, y + tall / 2 - 4, 7, { f: B, c: RED });
    if (d.spec.sizeChart.baseSize !== "ONE") g.text("SIZE LINE PRINTS PER SIZE", x, y + tall + 34, 7);
  }
  return pdf.save();
}

const clip = (x: number, y: number, w: number, h: number) => [pushGraphicsState(), rectangle(x, y, w, h), clipOp(), endPath()];
function cropOf(p: PDFPage) { const b = p.getCropBox(); return { left: b.x, bottom: b.y, right: b.x + b.width, top: b.y + b.height }; }
