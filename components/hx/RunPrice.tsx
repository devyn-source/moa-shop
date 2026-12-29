import { currency, round2 } from "@/lib/pricing";
import { RUNS } from "@/lib/shop-offers";
import { deliveryEstimate, productionNotice } from "@/lib/delivery";

export function RunPrice({ unit, quantity, included, onChange, leadTimeDays, today }: {
  unit: number; quantity: number; included?: string; onChange: (n: number) => void;
  leadTimeDays?: number; today: string;
}) {
  const sizes = Array.from(new Set([...RUNS, quantity])).sort((a,b) => a-b);
  const eta = leadTimeDays ? deliveryEstimate(leadTimeDays, today) : null;
  const notice = productionNotice(today, leadTimeDays);
  return <div className="pdpx-volume">
    <div aria-live="polite"><strong>{currency(unit)} each</strong>
      <span>{quantity < RUNS[0] ? "50 piece minimum" : currency(round2(unit * quantity)) + " before tax"}</span>
    </div>
    <select aria-label="Pieces per style" value={quantity} onChange={e => onChange(Number(e.target.value))}>
      {sizes.map(n => <option key={n} value={n}>{n.toLocaleString("en-US")} pieces</option>)}
    </select>
    <small>{included || "Standard decoration"} in one location and US delivery included</small>
    <small>{eta ? <>Est. delivery <b><time dateTime={eta.date}>{eta.label}</time></b> if you approve the proof today.</> :
      "We’ll confirm delivery with your quote."} {notice}</small>
  </div>;
}
