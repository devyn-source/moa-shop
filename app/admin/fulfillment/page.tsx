import FulfillmentConsole from "./FulfillmentConsole";
import { liveShop } from "@/lib/express-payment-mode";
export const dynamic = "force-dynamic";
export default function FulfillmentPage() { return <FulfillmentConsole live={liveShop()} />; }
