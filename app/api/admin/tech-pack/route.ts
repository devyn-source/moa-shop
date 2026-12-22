import { NextResponse } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { getOrderById } from "@/lib/store";
import { sampleTechPack, techPackForOrder } from "@/lib/techpack/build";

// The tech pack for one order line (?order=<shop order id>) or an example for a
// style (?style=<slug>). Always drawn from the saved order, so it is never stale.
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: "Not authorized" }, { status: 401 });
  const q = new URL(request.url).searchParams, id = q.get("order"), style = q.get("style");
  if (!id && !style) return NextResponse.json({ error: "Choose an order or a style" }, { status: 400 });
  try {
    const order = id ? await getOrderById(id) : null;
    if (id && !order) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    const pack = order ? await techPackForOrder(order) : await sampleTechPack(style!, q.get("colour") ?? undefined);
    const index = q.get("art");
    const file = index === null ? pack : /^\d+$/.test(index) && order ? pack.artworks.find(f=>f.placement===Number(index)) : undefined;
    if (!file) return NextResponse.json({error:"This placement needs a verified vector PDF."},{status:422});
    return new NextResponse(Buffer.from(file.pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${file.fileName}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
  } catch (error) {
    console.error("[tech-pack]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not build the tech pack" }, { status: 422 });
  }
}
