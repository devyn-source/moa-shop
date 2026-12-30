import { currency, round2 } from "@/lib/pricing";
import { BrandSelect } from "@/components/BrandSelect";
import type { PriceTier } from "@/lib/types";
import { RUNS, volumeUnit } from "@/lib/shop-offers";
import { deliveryEstimate, productionNotice } from "@/lib/delivery";

export function RunPrice({ unit, quantity, tiers, included, onChange, leadTimeDays, today }: {
  unit: number; quantity: number; tiers: PriceTier[]; included?: string; onChange: (n: number) => void;
  leadTimeDays?: number; today: string;
}) {
  const sizes = Array.from(new Set([...RUNS, quantity])).sort((a,b) => a-b);
  // Preserve decoration, placement and label costs when comparing runs.
  const extras = unit - volumeUnit(tiers, quantity);
  const eta = leadTimeDays ? deliveryEstimate(leadTimeDays, today) : null;
  const notice = productionNotice(today, leadTimeDays);
  return <div className="pdpx-volume">
    <div aria-live="polite" aria-atomic="true"><strong key={unit}>{currency(unit)} each</strong>
      <span>{quantity < RUNS[0] ? "50 piece minimum" : currency(round2(unit * quantity)) + " before tax"}</span>
    </div>
    <BrandSelect variant="quantity" ariaLabel="Pieces per style" value={String(quantity)}
      onChange={value => onChange(Number(value))}
      options={sizes.map(n => ({
        value: String(n), label: n.toLocaleString("en-US") + " pieces",
        detail: n < RUNS[0] ? "Below minimum" : currency(round2(volumeUnit(tiers, n) + extras)) + " each"
      }))} />
    <small>{included || "Standard decoration"} in one location and US delivery included</small>
    <details className="pdpx-delivery">
      <summary>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
          <path d="M1.5 3.5h13v11h-13zM1.5 7h13M5 1v5m6-5v5"/>
        </svg>
        {eta ? <span>Est. delivery <b><time dateTime={eta.date}>{eta.label}</time></b> with proof approval today</span> :
          <span>Delivery confirmed with your quote</span>}
        <svg width="12" height="8" viewBox="0 0 12 8" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <path d="m1 1.5 5 5 5-5"/>
        </svg>
      </summary>
      <p>{eta ? "Production starts once you approve the proof. This estimate includes US transit." :
        "Tell us your event date when you request a quote. We’ll confirm timing before payment."} {notice}</p>
    </details>
  </div>;
}
