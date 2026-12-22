import type { CSSProperties } from "react";

const STEPS = [
  { t: "Pick a style", d: "Tees, hoodies, jackets, caps, beanies and totes, cut and sewn to our own patterns." },
  { t: "Design it", d: "Choose the colour, upload your artwork and place it in inches. The price updates as you go." },
  { t: "Approve the proof", d: "Pay at checkout. Your proof arrives by the end of the next business day, and production waits for your approval." },
  { t: "We make it", d: "Produced by our factory partners, quality checked and tracked to your door." },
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
