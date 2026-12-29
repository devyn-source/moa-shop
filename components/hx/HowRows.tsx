import type { CSSProperties } from "react";
import { quoteOrdering } from "@/lib/launch";

const STEPS = [
  { t: "Pick a style", d: "Choose a tee, fleece, jacket, beanie or tote. Compare unit prices and totals at your quantity." },
  { t: "Design it", d: "Choose a colour and add your artwork in the designer. For styles marked “Request a quote”, include your artwork details in the project form." },
  quoteOrdering() ? { t: "Request a quote", d: "Copy your order details into the project form. We confirm the price and delivery date before you pay." } :
  { t: "Approve the proof", d: "Pay at checkout. Your proof arrives by the end of the next business day, and production waits for your approval." },
  { t: "We make it", d: "Once you approve the proof, we make your order, check each piece and send tracking when it ships." },
];

// Four steps in the studio site's "What we do" type.
export function HowRows() {
  return (
    <section className="hx-row hx-how" id="how">
      <h2 className="hx-h2" data-reveal>How it works</h2>
      <ol className="hx-rows">
        {STEPS.map((s, i) => (
          <li key={s.t} data-reveal style={{ "--lp-i": i } as CSSProperties}>
            <span className="hx-rows-n">{String(i + 1).padStart(2, "0")}</span>
            <div><h3>{s.t}</h3><p>{s.d}</p></div>
          </li>
        ))}
      </ol>
    </section>
  );
}
