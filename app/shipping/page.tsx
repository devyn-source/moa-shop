import { PageHero } from "@/components/hx/PageHero";
import { productionNotice } from "@/lib/delivery";
export const dynamic = "force-dynamic";
export const metadata = { title: "Shipping Policy | MOA Shop" };

export default function ShippingPolicyPage() {
  return (
    <main className="hx">
      <PageHero title="Shipping">
        <p className="hx-body">Magnum Opus Agency, MOA Shop. Last updated December 2026.</p>
      </PageHero>
      <div className="hx-row hx-legal">

      <div style={{ fontSize: 14, lineHeight: 1.7, color: "var(--color-charcoal)", marginTop: 24, display: "grid", gap: 22 }}>
        <section>
          <h2 style={hStyle}>Lead times</h2>
          <p>We make each order after you <strong>approve your proof</strong>. Estimated delivery includes production and transit to your US address. We confirm dates for quoted styles with your quote.</p>
          {productionNotice() && <p>{productionNotice()} Production and factory shipments resume March 1.</p>}
        </section>
        <section>
          <h2 style={hStyle}>How your order ships</h2>
          <p>Orders ship in one shipment per order, to the address you provide at checkout. The moment your order ships you&apos;ll get an email with the carrier and tracking number, and your order page tracks it live through delivery.</p>
        </section>
        <section>
          <h2 style={hStyle}>Address changes</h2>
          <p>Need to change the ship-to address? Email us any time <strong>before your order ships</strong> and we&apos;ll update it. After handoff to the carrier, changes are subject to the carrier&apos;s re-routing options.</p>
        </section>
        <section>
          <h2 style={hStyle}>Title &amp; risk</h2>
          <p>Title and risk of loss pass to you on delivery to the carrier. If a shipment arrives damaged, email us within 14 days with photos and we&apos;ll make it right per our <a href="/refund-policy" style={{ color: "var(--color-terracotta)" }}>Refund Policy</a>.</p>
        </section>
        <section>
          <h2 style={hStyle}>International orders, duties &amp; customs</h2>
          <p>For shipments outside the United States, any import duties, taxes and brokerage fees are the recipient&apos;s responsibility and are not included in your order total. Customs processing times are outside MOA&apos;s control, and customs-related delays are not grounds for cancellation or refund.</p>
        </section>
        <section>
          <h2 style={hStyle}>Contact</h2>
          <p><a href="mailto:production@magnumopus.agency" style={{ color: "var(--color-terracotta)" }}>production@magnumopus.agency</a></p>
        </section>
      </div>
      </div>
    </main>
  );
}

const hStyle: React.CSSProperties = { fontFamily: "var(--font-display)", fontSize: 16, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", margin: "0 0 6px" };
