import { CheckoutClient } from "./CheckoutClient";
import { expressCheckoutEnabled } from "@/lib/express-bridge";
import { quoteOrdering } from "@/lib/launch";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function CheckoutPage() {
  if (process.env.VERCEL_ENV === "production" && quoteOrdering()) redirect("/cart");
  return <CheckoutClient express={expressCheckoutEnabled()} sandbox={expressCheckoutEnabled() && process.env.EXPRESS_SANDBOX === "1"} />;
}
