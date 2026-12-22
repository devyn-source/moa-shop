import { auth } from "@clerk/nextjs/server";
import { clerkEmail, emailIsAdmin } from "@/lib/admin-auth";
import { buildRelease, dispatchApproved, releaseEnabled } from "@/lib/factory-release";
import { staffService } from "@/lib/express-staff";
import type { StaffOrder } from "@/app/admin/fulfillment/types";

export const maxDuration = 120;
const headers = { "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex" };
const fail = (error:string,status=409) => Response.json({error},{status,headers});

async function handle(req:Request) {
  const session = await auth().catch(()=>null);
  const actor = session?.userId && await clerkEmail(session.userId);
  if (!actor || !emailIsAdmin(actor)) return fail("Staff sign-in required.",403);
  const url = new URL(req.url), number = url.searchParams.get("number");
  if (!number || !/^EXP-[a-zA-Z0-9-]{1,75}$/.test(number)) return fail("Invalid order.",400);
  const approve = req.method==="POST";
  if (approve && (actor!=="devyn@magnumopus.agency" || req.headers.get("origin")!==url.origin ||
    !req.headers.get("content-type")?.startsWith("application/json"))) return fail("Owner approval required.",403);
  const load = async () => {
    const response = await staffService(number);
    if (!response.ok) throw Error("Order service unavailable.");
    const {order} = await response.json() as { order: StaffOrder };
    if (order?.number!==number) throw Error("Order reference changed.");
    return order;
  };
  try {
    const order = await load();
    if (approve && !releaseEnabled(order.mode)) return fail("Factory sending is disabled.",403);
    const release = await buildRelease(order);
    if (approve) {
      const body = await req.json().catch(()=>null);
      if (body?.approvedHash!==release.hash) return fail("Review the updated order before sending.");
      const latest = await load();
      if (JSON.stringify(latest)!==JSON.stringify(order)) return fail("The order changed. Refresh to check it.");
      await dispatchApproved(latest,release,actor,body.approvedHash);
      return Response.json({sent:true},{headers});
    }
    const file = url.searchParams.get("file");
    if (file) {
      if (url.searchParams.get("hash")!==release.hash) return fail("Files changed. Refresh before reviewing.");
      const [group,index] = file.split("-").map(Number);
      const asset = release.packets[group]?.files[index];
      if (!asset) return fail("File unavailable.",404);
      return new Response(Buffer.from(asset.pdf),{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":`inline; filename="${asset.fileName}"`}});
    }
    return Response.json({preview:release.preview,hash:release.hash,enabled:releaseEnabled(order.mode) && actor==="devyn@magnumopus.agency"},{headers});
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Check release records before retrying.");
  }
}

export {handle as GET,handle as POST};
