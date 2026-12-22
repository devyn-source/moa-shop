// Private, order-wide review. All recipients, costs, routes and files are
// resolved server-side. The browser can approve only a particular digest.
import { createHash } from "node:crypto";
import { Resend } from "resend";
import type { StaffOrder } from "@/app/admin/fulfillment/types";
import { routeFactory } from "./factory-routing";
import { getOrderById, getProductById } from "./store";
import { techPackForOrder, type PackFile } from "./techpack/build";
import { getSupabase } from "./supabase";

export type ProjectPO = {
  id: string; project_id: string; po_number: string; vendor_id: string;
  terms: string; due_date: string; currency: string; ship_via: string;
  ship_to_name: string; ship_to_address: string; vendor_portal_status: string | null;
  total_po_cost: number; total_po_cost_with_extras: number; shipping: number; other_cost: number;
  po_file_urls: string[] | null; vendors: { primary_contact_email?: string };
  costing: { sku_id:string; value:number; quantity:number; size_breakdown?:{
    rows:{ colorway:string; quantities:Record<string,number> }[]
  } }[];
};
export type RoutedLine = { skuId:string; qty:number; sizes:Record<string,number>; color:string; factory:string };
const cents = (n:number) => Math.round(n * 100);
const digest = (value:string|Uint8Array) => createHash("sha256").update(value).digest("hex");
const address = (s?:string) => s && /^[^\s,;<>@]+@[^\s,;<>@]+\.[a-z]+$/i.test(s);
const set = (s?:string) => s?.trim() && !/\b(TBC|TBD|pending|unknown)\b/i.test(s);
const sizeKey = (x:Record<string,number>) => JSON.stringify(Object.entries(x).filter(([,n])=>n!==0).sort(([a],[b])=>a.localeCompare(b)));

export function checkPO(po:ProjectPO, project:string, lines:RoutedLine[]) {
  if (!lines.length || po.project_id!==project || !po.id || !po.po_number || !po.po_file_urls?.length ||
      ![null,"Not Sent","Draft"].includes(po.vendor_portal_status) ||
      !address(po.vendors?.primary_contact_email) ||
      ![po.terms,po.currency,po.ship_via,po.ship_to_name,po.ship_to_address,po.due_date].every(set))
    throw Error("Confirm the current unsent MoaOS PO, recipient, terms and delivery details.");
  if (!po.costing || po.costing.length!==lines.length || new Set(lines.map(l=>l.skuId)).size!==lines.length)
    throw Error("Check the PO lines against the approved styles.");
  let subtotal = 0;
  for (const line of lines) {
    const cost = po.costing.find(c=>c.sku_id===line.skuId);
    const rows = cost?.size_breakdown?.rows;
    if (!cost || !Number.isFinite(cost.value) || cost.value<=0 || cost.quantity!==line.qty ||
        line.factory!==po.vendor_id || rows?.length!==1 || rows[0].colorway.trim().toLowerCase()!==line.color.toLowerCase() ||
        sizeKey(rows[0].quantities)!==sizeKey(line.sizes) || Object.values(line.sizes).reduce((a,n)=>a+n,0)!==line.qty)
      throw Error("Check PO factory, unit cost, colour, sizes and quantity.");
    subtotal += cost.quantity * cost.value;
  }
  if (![po.shipping,po.other_cost,po.total_po_cost,po.total_po_cost_with_extras].every(n=>Number.isFinite(n) && n>=0) ||
      cents(po.total_po_cost)!==cents(subtotal) || cents(po.total_po_cost_with_extras)!==cents(subtotal+po.shipping+po.other_cost))
    throw Error("Reconcile the MoaOS PO totals before approval.");
}

export function requireHandoff(order: StaffOrder) {
  const state = order.fulfillment;
  if (!order.paid || !order.approved || order.cancelled || !order.projectId || !order.lines.length ||
      state?.stage!=="handoff" || state.hold || state.pack.pieces.length!==order.lines.length ||
      order.rounds.some(r=>!r.closed_at) || new Set(order.lines.map(l=>l.ref)).size!==order.lines.length)
    throw Error("An active, paid order with all proofs approved and no holds is required.");
}

async function readPO(po:ProjectPO):Promise<PackFile> {
  const url = new URL(po.po_file_urls!.at(-1)!);
  if (url.protocol!=="https:" || url.username || url.password || url.origin!==process.env.MOA_PO_FILE_ORIGIN)
    throw Error("Confirm the MoaOS PO file host.");
  const r = await fetch(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
  if (!r.ok || !r.headers.get("content-type")?.startsWith("application/pdf")) throw Error("PO PDF unavailable.");
  const pdf = Buffer.from(await r.arrayBuffer());
  if (pdf.length>25000000 || pdf.subarray(0,5).toString()!=="%PDF-") throw Error("Invalid PO file.");
  return {fileName:po.po_number.replace(/[^A-Za-z0-9_-]/g,"")+".pdf", pdf};
}

export async function buildRelease(order:StaffOrder) {
  requireHandoff(order);
  const state = order.fulfillment!;
  const groups = new Map<string,{name:string; lines:RoutedLine[]; files:PackFile[]}>();
  const pos = order.purchaseOrders ?? [];
  if (!pos.length) throw Error("No linked MoaOS purchase orders. Check production costing and vendor assignments.");
  for (const line of order.lines) {
    const frozen = state.pack.pieces.find(p=>p.skuId===line.sku_id);
    const row = await getOrderById(line.ref), product = row && await getProductById(row.productId);
    const variant = product?.variants.find(v=>v.id===row?.variantId);
    const factory = product && routeFactory(product.slug,line.qty)?.factory;
    if (!row || !variant || !factory || !frozen || !line.sku_id || !frozen.approvedAt || !row.sizeBreakdown ||
        frozen.factory!==factory.name || frozen.qty!==row.quantity || row.quantity!==line.qty || row.status==="cancelled" ||
        row.refundStatus || row.fulfillment?.catalogOrderId!==order.number ||
        (order.mode==="live" ? row.paymentStatus!=="paid" || row.checkoutMode!=="express_stripe" : row.paymentStatus!=="simulated_paid") ||
        frozen.spec!==order.specs[line.sku_id] || !frozen.spec.includes(row.orderNumber) || !row.artworkPlacements?.length ||
        row.artworkPlacements.some(p=>!frozen.mockups.includes(row.mockupUrls?.[p.view] ?? "") ||
          !p.artworkFileUrl || !frozen.spec.includes(p.artworkFileUrl)))
      throw Error("Reconcile the approved proof and the saved design for "+line.title+".");
    const pack = await techPackForOrder(row);
    if (!pack.locked || pack.artworks.length!==row.artworkPlacements.length)
      throw Error(line.title+" / "+(pack.blockers.join(". ") || "Artwork is incomplete"));
    const group = groups.get(factory.id) ?? {name:factory.name, lines:[] as RoutedLine[],files:[] as PackFile[]};
    group.lines.push({skuId:line.sku_id,qty:line.qty,sizes:row.sizeBreakdown,color:variant.colorLabel,factory:factory.id});
    group.files.push(pack,...pack.artworks);
    groups.set(factory.id,group);
  }
  if (groups.size!==pos.length || new Set(pos.map(p=>p.vendor_id)).size!==groups.size)
    throw Error("Each factory needs exactly one PO for this order.");
  const packets = [];
  for (const [id,group] of groups) {
    const po = pos.find(p=>p.vendor_id===id);
    if (!po) throw Error("Missing project PO for "+group.name);
    checkPO(po,order.projectId!,group.lines);
    const files = [await readPO(po),...group.files];
    if (files.reduce((n,f)=>n+f.pdf.length,0)>28000000) throw Error("Attachment limit exceeded. Hold for private file transfer.");
    const message = {from:process.env.MOA_FACTORY_FROM, to:po.vendors.primary_contact_email!,
      subject:"MOA purchase order "+po.po_number,
      text:`Hi,\n\nPlease confirm you received ${po.po_number} and can meet the delivery date on the PO. The tech packs and full-size artwork are attached. Let us know before cutting if anything needs clarification.\n\nDevyn`};
    packets.push({id,po:po.id,name:group.name,message,files});
  }
  const preview = packets.map(({files,...packet})=>({...packet,files:files.map(f=>({name:f.fileName,hash:digest(f.pdf)}))}));
  const hash = digest(JSON.stringify([order.number,order.mode,state.version,preview]));
  return {hash,packets,preview};
}

export function releaseEnabled(mode:string) {
  return mode==="live" && process.env.EXPRESS_SANDBOX==="0" && process.env.EXPRESS_STRIPE_TEST!=="1" &&
    process.env.MOA_FACTORY_RELEASE==="approved_only" && !!process.env.RESEND_API_KEY && !!address(process.env.MOA_FACTORY_FROM);
}

export async function dispatchApproved(order:StaffOrder, release:Awaited<ReturnType<typeof buildRelease>>, actor:string, approvedHash:string) {
  requireHandoff(order);
  if (!releaseEnabled(order.mode) || actor!=="devyn@magnumopus.agency" || !approvedHash || approvedHash!==release.hash || !release.packets.length)
    throw Error("Release is disabled or the reviewed files changed.");
  const allowed = process.env.MOA_FACTORY_ALLOWLIST?.split(",") ?? [];
  if (release.packets.some(p=>!allowed.includes(p.id+"="+p.message.to))) throw Error("Confirm every factory and recipient.");
  // Reserve the entire order once before contacting the provider. A timeout or
  // partial send requires reconciliation, never an automatic second dispatch.
  const bucket = getSupabase().storage.from("artwork");
  const base = "factory-releases/"+order.number;
  async function record(name:string, data:unknown) {
    const result = await bucket.upload(base+"/"+name+".json",Buffer.from(JSON.stringify(data)),{contentType:"application/json",upsert:false});
    if (result.error) throw Error("Release record unavailable or already reserved. Reconcile the provider receipt before any retry.");
  }
  await record("approval",{actor,at:new Date().toISOString(),approvedHash,packets:release.preview});
  const sender = new Resend(process.env.RESEND_API_KEY);
  for (const p of release.packets) {
    const html = p.message.text.split("\n\n").map(t=>"<p>"+t.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")+"</p>").join("");
    const result = await sender.emails.send({...p.message,from:p.message.from!,html,
      attachments:p.files.map(f=>({filename:f.fileName,content:Buffer.from(f.pdf)}))},
      {idempotencyKey:order.number+"-"+p.id});
    if (result.error || !result.data?.id) throw Error("Release held. Check provider delivery before retrying.");
    await record(p.id,{id:result.data.id,at:new Date().toISOString(),approvedHash});
  }
}
