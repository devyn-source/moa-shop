// All views are registered to the orthographic camera in GarmentStage.
// Preserve that camera for arrows, even when the buyer's full-resolution
// proof replaces the blank in the PDF.
import path from "node:path";
import sharp from "sharp";
import plates from "../plates.generated.json";
import type { PlateManifest, PlateView } from "../plates";

export type Mockup = { jpg: Buffer; w: number; h: number; pxPerIn: number; hpsY: number; cfX: number; bbox: [number, number, number, number] };
export const plateFor = (slug: string) => (plates as unknown as Record<string, PlateManifest>)[slug] ?? null;
const W = 1400;

export async function renderMockup(slug: string, view: PlateView, hex: string): Promise<Mockup | null> {
  const m = plateFor(slug), capture = m?.studioBlanks?.[hex.toUpperCase()]?.[view];
  const cal = m?.studioViews?.[view] ?? m?.views?.[view];
  if (!capture || !cal) return null;
  const k = W / cal.w, H = Math.round(cal.h * k);
  const blank = sharp(path.join(process.cwd(), "public/plates", slug, capture)).resize(W, H).ensureAlpha();
  const [alpha, jpg] = await Promise.all([
    blank.clone().extractChannel("alpha").raw().toBuffer(),
    blank.clone().flatten({background:"#fff"}).jpeg({quality:92,chromaSubsampling:"4:4:4"}).toBuffer()
  ]);
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] <= 128) continue;
    const x = i % W, y = Math.floor(i / W);
    x0 = Math.min(x0,x); y0 = Math.min(y0,y);
    x1 = Math.max(x1,x); y1 = Math.max(y1,y);
  }
  if (x1 <= x0 || y1 <= y0) throw Error("The studio reference is empty");
  return { jpg, w: W, h: H, pxPerIn: cal.pxPerIn*k, hpsY: cal.hpsY*k, cfX: cal.cfX*k, bbox:[x0,y0,x1,y1] };
}
