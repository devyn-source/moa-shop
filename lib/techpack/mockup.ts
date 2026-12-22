// Server-side mockup for the tech pack: the catalogue photo recoloured to the
// ordered colour with the artwork at its real inches. Same maths as PlateComposite.
import path from "node:path";
import sharp from "sharp";
import plates from "../plates.generated.json";
import type { PlateManifest, PlateView } from "../plates";
import { trimShade } from "../trim-shade";

export type MockArt = { image: Buffer; widthIn: number; heightIn: number; belowHpsIn: number; fromCenterIn: number; rotDeg?: number };
export type Mockup = { jpg: Buffer; w: number; h: number; pxPerIn: number; hpsY: number; cfX: number; bbox: [number, number, number, number] };
export const plateFor = (slug: string) => (plates as unknown as Record<string, PlateManifest>)[slug] ?? null;
const lin = (v: number) => Math.pow(v, 2.2);
const hexLin = (hex: string) => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
const W = 1400;

export async function renderMockup(slug: string, view: PlateView, hex: string, heather: boolean, arts: MockArt[]): Promise<Mockup | null> {
  const m = plateFor(slug), cal = m?.views?.[view];
  if (!m || !cal) return null;
  const dir = path.join(process.cwd(), "public/plates", slug), k = W / cal.w, H = Math.round(cal.h * k);
  // A matching 3D capture already includes studio lighting, trim and metal.
  // Only the neutral fallback needs dye applied to it.
  const capture = m.studioBlanks?.[hex.toUpperCase()]?.[view];
  const px = await sharp(path.join(dir, capture ?? `${view}.webp`)).resize(W, H).ensureAlpha().raw().toBuffer();
  const trim = m.trim?.[view] ? await sharp(path.join(dir, m.trim[view]!)).resize(W, H).removeAlpha().extractChannel(0).raw().toBuffer() : null;
  const L = new Float32Array(W * H), seen: number[] = [];
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < W * H; i++) {
    const j = i * 4;
    L[i] = 0.2126 * lin(px[j] / 255) + 0.7152 * lin(px[j + 1] / 255) + 0.0722 * lin(px[j + 2] / 255);
    if (px[j + 3] > 128) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (px[j + 3] > 250 && i % 97 === 0) seen.push(L[i]); }
  }
  seen.sort((a, b) => a - b);
  const base = seen[seen.length >> 1] || 0.2, target = hexLin(hex), trimLin = hexLin(trimShade(hex));
  const tl = 0.2126 * target[0] + 0.7152 * target[1] + 0.0722 * target[2], contrast = base < 0.05 ? 0.55 : tl < 0.1 ? 1.6 : tl < 0.3 ? 1.25 : 1;

  // Artwork layer, rasterised at mockup scale.
  const ppi = cal.pxPerIn * k, cf = cal.cfX * k, hps = cal.hpsY * k;
  const layers = await Promise.all(arts.map(async (a) => {
    const w = Math.max(1, Math.round(a.widthIn * ppi)), h = Math.max(1, Math.round(a.heightIn * ppi));
    let img = sharp(await sharp(a.image).ensureAlpha().resize(w, h, { fit: "fill" }).png().toBuffer());
    if (a.rotDeg) img = img.rotate(a.rotDeg, { background: "#0000" });
    const input = await img.png().toBuffer(), size = await sharp(input).metadata();
    return { input, left: Math.round(cf + a.fromCenterIn * ppi - size.width! / 2), top: Math.round(hps + a.belowHpsIn * ppi + h / 2 - size.height! / 2) };
  }));
  const ink = layers.length ? await sharp({ create: { width: W, height: H, channels: 4, background: "#0000" } }).composite(layers).raw().toBuffer() : null;
  const out = Buffer.alloc(W * H * 3, 255);
  for (let i = 0; i < W * H; i++) {
    const j = i * 4, o = i * 3, al = px[j + 3] / 255;
    if (al < 0.1) continue;
    let rel = Math.pow(L[i] / base, contrast);
    if (heather) { const n = Math.sin((i % W >> 1) * 12.9898 + ((i / W) | 0) * 78.233) * 43758.5453; rel *= 0.9 + 0.2 * (n - Math.floor(n)); }
    const t = trim ? trim[i] / 255 : 0, ia = ink ? ink[j + 3] / 255 : 0, shade = Math.pow(Math.min(1.6, L[i] / base), 1 / 2.2);
    for (let q = 0; q < 3; q++) {
      const cloth = capture ? px[j + q] : 255 * Math.pow(Math.min(1, (target[q] * (1 - t) + trimLin[q] * t) * rel), 1 / 2.2);
      const print = ia ? Math.min(255, ink![j + q] * (0.4 + 0.6 * shade)) : 0;
      out[o + q] = 255 * (1 - al) + (cloth * (1 - ia) + print * ia) * al;
    }
  }
  return { jpg: await sharp(out, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 90, chromaSubsampling: "4:4:4" }).toBuffer(), w: W, h: H, pxPerIn: ppi, hpsY: hps, cfX: cf, bbox: [x0, y0, x1, y1] };
}
