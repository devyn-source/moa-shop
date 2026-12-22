import { PDFDict, PDFDocument, PDFName, PDFRawStream } from "pdf-lib";

// Keep paths as paths. Reject rotated, mismatched or raster source files for
// production. A draft can still show the preview for the buyer to replace.
export async function scaleVector(original: Uint8Array, widthIn: number, heightIn: number) {
  if (![widthIn,heightIn].every(n => Number.isFinite(n) && n > 0)) throw Error("Missing artwork dimensions");
  const src = await PDFDocument.load(original, { updateMetadata: false });
  if (src.getPageCount() !== 1) throw Error("Supply a single page");
  const page = src.getPage(0), box = page.getCropBox();
  if (!page.node.Contents() || page.getRotation().angle || Math.abs(widthIn * box.height / box.width - heightIn) > 0.01)
    throw Error("Match the artwork crop to the approved proportions");
  for (const [, obj] of src.context.enumerateIndirectObjects()) {
    const d = obj instanceof PDFRawStream ? obj.dict : obj instanceof PDFDict ? obj : null;
    if (d?.get(PDFName.of("Subtype"))?.toString() === "/Image" || d?.get(PDFName.of("Type"))?.toString() === "/Font")
      throw Error("Supply paths with fonts outlined and no raster images");
  }
  const out = await PDFDocument.create({ updateMetadata:false });
  const width = widthIn * 72, height = heightIn * 72;
  const embedded = await out.embedPage(page, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
  out.addPage([width, height]).drawPage(embedded, { width, height });
  return out.save();
}
