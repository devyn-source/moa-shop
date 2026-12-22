import { afterEach, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { scaleVector } from "@/lib/techpack/art";
import { initialProof } from "@/lib/sandbox-proof";
import { checkPO, requireHandoff, releaseEnabled, dispatchApproved, type ProjectPO } from "@/lib/factory-release";
import type { StaffOrder } from "@/app/admin/fulfillment/types";
import type { ShopOrder } from "@/lib/types";

const mock = vi.hoisted(()=>({upload:vi.fn(),send:vi.fn()}));
vi.mock("@/lib/supabase",()=>({getSupabase:()=>({storage:{from:()=>({upload:mock.upload})}})}));
vi.mock("resend",()=>({Resend:class {emails={send:mock.send}}}));
afterEach(()=>{vi.unstubAllEnvs(); vi.clearAllMocks();});

const rows = [{skuId:"sku",qty:1,color:"Sample",factory:"fixture",sizes:{M:1}}];
// Synthetic accounting fixture only, never read by the catalog.
const po:ProjectPO = {id:"po",project_id:"fixture",po_number:"TEST",vendor_id:"fixture",terms:"fixture",due_date:"2026-12-21",
  currency:"USD",ship_via:"fixture",ship_to_name:"fixture",ship_to_address:"fixture",vendor_portal_status:"Not Sent",
  total_po_cost:1,total_po_cost_with_extras:1,shipping:0,other_cost:0,po_file_urls:["test"],vendors:{primary_contact_email:"qa@example.test"},
  costing:[{sku_id:"sku",value:1,quantity:1,size_breakdown:{rows:[{colorway:"Sample", quantities:{M:1}}]}}]};
it("accepts only the linked PO with matching cost, size, colour and factory",()=>{
  expect(()=>checkPO(po,"fixture",rows)).not.toThrow();
  for(const patch of [{project_id:"other"},{vendor_id:"wrong"},{shipping:null},{total_po_cost:0},{vendor_portal_status:"Sent"},
    {costing:[{...po.costing[0],quantity:2}]},{vendors:{}},{po_file_urls:[]}])
    expect(()=>checkPO({...po,...patch} as ProjectPO,"fixture",rows)).toThrow();
  for (const patch of [{color:"other"},{skuId:"other"},{sizes:{L:1}}])
    expect(()=>checkPO(po,"fixture",[{...rows[0],...patch}])).toThrow();
});
const staff={mode:"sandbox",number:"EXP-TEST",paid:true,approved:true,cancelled:false,projectId:"test",
  lines:[{ref:"row",sku_id:"sku",qty:1}],rounds:[{closed_at:"today"}],fulfillment:{stage:"handoff",pack:{pieces:[{}]}}} as unknown as StaffOrder;
it("holds block approval even after a package has been prepared",()=>{
  expect(()=>requireHandoff(staff)).not.toThrow();
  expect(()=>requireHandoff({...staff,fulfillment:{...staff.fulfillment!,hold:"Factory declined"}})).toThrow();
  expect(()=>requireHandoff({...staff,cancelled:true})).toThrow();
});
it("requires a live operator, exact digest, recipient allowlist and one durable reservation for the entire order",async()=>{
  const actor="devyn@magnumopus.agency", live={...staff,mode:"live"};
  const release={hash:"test",preview:[],packets:[{id:"fixture",name:"test",po:"test",message:{from:"from@example.test",to:"qa@example.test",subject:"test",text:"test"},files:[{fileName:"fixture",pdf:Buffer.from("fixture")}]}]};
  vi.stubEnv("EXPRESS_SANDBOX","1");
  vi.stubEnv("EXPRESS_STRIPE_TEST","0");
  vi.stubEnv("MOA_FACTORY_RELEASE","approved_only");
  vi.stubEnv("MOA_FACTORY_FROM","from@example.test");
  vi.stubEnv("RESEND_API_KEY","dummy");
  expect(releaseEnabled("live")).toBe(false);
  await expect(dispatchApproved(staff,release,actor,"test")).rejects.toThrow();
  vi.stubEnv("EXPRESS_SANDBOX","0");
  await expect(dispatchApproved(staff,release,actor,"test")).rejects.toThrow();
  await expect(dispatchApproved(live,release,actor,"test")).rejects.toThrow();
  vi.stubEnv("MOA_FACTORY_ALLOWLIST","fixture=qa@example.test");
  await expect(dispatchApproved(live,release,actor,"old")).rejects.toThrow();
  await expect(dispatchApproved(live,release,"someone@example.test","test")).rejects.toThrow();
  expect(mock.upload).not.toHaveBeenCalled();
  expect(mock.send).not.toHaveBeenCalled();
  mock.upload.mockResolvedValueOnce({}).mockResolvedValue({error:"already reserved"});
  mock.send.mockRejectedValue(new Error("connection interrupted"));
  await expect(dispatchApproved(live,release,actor,"test")).rejects.toThrow();
  await expect(dispatchApproved(live,release,actor,"test")).rejects.toThrow();
  expect(mock.send).toHaveBeenCalledTimes(1);
});
it("keeps one correctly scaled vector page, refuses live text or an altered aspect",async()=>{
  const src=await PDFDocument.create(),page=src.addPage([360,280]);
  page.drawRectangle({x:1,y:1,width:350,height:275});
  const input=await src.save();
  const result=await PDFDocument.load(await scaleVector(input,2.375,1.848));
  expect(result.getPage(0).getSize()).toEqual({width:2.375*72,height:1.848*72});
  await expect(scaleVector(input,2.375,3)).rejects.toThrow();
  page.drawText("test");
  await expect(scaleVector(await src.save(),2.375,1.848)).rejects.toThrow();
});
it("publishes one studio proof per decorated face and refuses stale, mismatched or incomplete proof data",()=>{
  const open={...staff,approved:false,fulfillment:null,rounds:[],specs:{sku:"sample art-url proof-url\nSize run: M 1\nLogo (front): 2 in wide x 1 in tall, 3 in below HPS, centred on CF, Print PMS"}};
  const o={id:"row",orderNumber:"sample",checkoutMode:"express_sandbox",quantity:1,sizeBreakdown:{M:1},
    proofUrl:"proof-url",mockupUrls:{front:"studio-url"},artworkPlacements:[{view:"front",zoneLabel:"Logo",spec3d:{widthIn:2,heightIn:1,belowHpsIn:3,fromCenterIn:0},artworkFileUrl:"art-url",method:"Print",pantones:[{code:"PMS"}]}]} as unknown as ShopOrder;
  expect(initialProof(open,[o])?.items[0].mockups).toEqual(["studio-url"]);
  for (const patch of [{sizeBreakdown:{L:1}},{quantity:2},{mockupUrls:{}},{checkoutMode:"express_stripe"},{refundStatus:"requested"}])
    expect(initialProof(open,[{...o,...patch} as ShopOrder])).toBeNull();
  expect(initialProof(staff,[o])).toBeNull();
});
