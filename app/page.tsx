import { DecorationDemo } from "@/components/hx/DecorationDemo";
import { HeroStage } from "@/components/hx/HeroStage";
import { collectionCards, styleCard } from "@/lib/style-cards";
import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { getProducts } from "@/lib/store";
import { listModelThumbs } from "@/lib/pattern-files";
import { ScrollReveal } from "@/components/landing/ScrollReveal";
import { StickyCta } from "@/components/landing/StickyCta";
import { FaqItem } from "@/components/FaqItem";
import { StyleTiles } from "@/components/hx/StyleTiles";
import { HowRows } from "@/components/hx/HowRows";
import { deliveryEstimate } from "@/lib/delivery";
import { ALL_FAQS } from "@/lib/faqs";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Custom Cut and Sew Merch for Smaller Orders | MOA Shop",
  description:
    "Compare prices by quantity and preview custom artwork on MOA apparel and accessories. Runs start at 50 pieces per style.",
};

const stagger = (i: number) => ({ "--lp-i": i } as CSSProperties);

// Same language as magnumopus.agency: cutouts on cream, big left titles, black type, space
// instead of lines. The page opens on the product.
export default async function LandingPage() {
  const [products, thumbs] = await Promise.all([getProducts(), listModelThumbs()]);
  const styles = products.filter((p) => !p.isBundleBuilder && p.category !== "packaging" && p.slug !== "test-sku");
  const cards = collectionCards(styles, thumbs);
  const hoodie = styles.find(p => p.slug === "heavyweight-hoodie");
  const sample = hoodie && styleCard(hoodie).colours.find(c => c.label === "Jet Black");
  const methods = hoodie?.decorations.flatMap(({id,label,isAvailable}) =>
    isAvailable !== false && (id === "screen_print" || id === "embroidery" || id === "rubber_applique") ? [{ id, label }] : []) ?? [];
  const moq = Math.min(...styles.map((p) => p.moq));
  const earliest = styles.length ? deliveryEstimate(Math.min(...styles.map((p) => p.leadTimeDays))) : null;
  const faqs = ALL_FAQS.slice(0, 6);
  const clients: [string, string, number][] = [
    ["nike", "Nike", 26], ["burberry", "Burberry", 20], ["ralph-lauren", "Ralph Lauren", 19],
    ["activision", "Activision", 23], ["live-nation", "Live Nation", 22], ["bacardi", "Bacardi", 22],
    ["google", "Google", 24], ["canva", "Canva", 25], ["goldenvoice", "Goldenvoice", 22], ["kaytranada", "Kaytranada", 17],
    ["evisu", "Evisu", 22], ["pudgy-penguins", "Pudgy Penguins", 34], ["cherry", "Cherry", 32],
    ["bigface", "Bigface", 21], ["groq", "Groq", 27], ["twojeys", "Two Jeys", 20],
    ["tepn", "TEPN", 22], ["paly", "Paly", 32],
  ];

  const work = [
    { img: "/landing/work-a.webp", tag: "Entertainment", name: "Coachella" },
    { img: "/landing/work-b.webp", tag: "Enterprise", name: "Google I/O" },
    { img: "/landing/work-c.webp", tag: "Fashion", name: "Cherry Los Angeles" },
  ];

  return (
    <main className="hx">
      <ScrollReveal />
      <StickyCta fromLabel={`${moq} piece minimum`} />

      <HeroStage styles={cards} first="work-jacket">
        <p className="hs-lede">Custom merch in smaller runs, cut and sewn to our own patterns.</p>
        <p className="hs-sub">{moq} piece minimum. Choose a colour and turn the garment to see both sides.</p>
        <Link className="hx-btn" href="/shop">Shop all styles</Link>
      </HeroStage>

      <section className="hx-row hx-clients" aria-label="Clientele">
        <h2 className="hx-h2">Clientele</h2>
        <div className="lp-marquee-viewport">
          <div className="lp-marquee-track">
            {[...clients, ...clients].map(([slug, name, h], i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={`${slug}-${i}`} className="lp-marquee-logo" src={`/brand/clients/${slug}.png`} alt={name} loading="lazy" aria-hidden={i >= clients.length} style={{ ["--logo-h"]: `${h}px` } as CSSProperties} />
            ))}
          </div>
        </div>
      </section>

      <section className="hx-row hx-styles" id="styles">
        <div className="hx-head" data-reveal>
          <h2 className="hx-h2">The styles</h2>
          <p className="hx-body">{cards.length} styles, {moq} piece minimum. {earliest && <>Earliest estimated delivery with proof approval today is <time dateTime={earliest.date}>{earliest.label}</time>. {earliest.pauseDays > 0 && "This includes the Chinese New Year break."}</>}</p>
        </div>
        <StyleTiles products={styles} thumbs={thumbs} from="landing" />
      </section>

      <HowRows />

      {sample && methods.length > 0 && <DecorationDemo hex={sample.hex} poster={sample.front} methods={methods} />}

      <section className="hx-row hx-studio">
        <h2 className="hx-h2" data-reveal>Studio</h2>
        <div className="hx-studio-side" data-reveal style={stagger(1)}>
          <p className="hx-lead">The MOA Shop is run by Magnum Opus, a Los Angeles product studio. The same team and factory partners make our clients&apos; larger programs.</p>
          <dl className="hx-facts">
            <div><dt>Brands</dt><dd>126</dd></div>
            <div><dt>Units delivered</dt><dd>436,047</dd></div>
            <div><dt>Projects completed</dt><dd>518</dd></div>
          </dl>
        </div>
      </section>

      <section className="hx-row hx-work">
        <h2 className="hx-h2" data-reveal>Signature work</h2>
        <div className="hx-work-grid">
          {work.map((w, i) => (
            <figure key={w.name} className="hx-work-card" data-reveal style={stagger(i)}>
              <span className="hx-work-img"><Image src={w.img} alt={w.name} fill sizes="(max-width: 760px) 92vw, 31vw" /></span>
              <figcaption><strong>{w.name}</strong><span>{w.tag}</span></figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section className="hx-row hx-faq" id="faq">
        <h2 className="hx-h2" data-reveal>Questions</h2>
        <div>
          <div className="lp-faq-list">
            {faqs.map((f, i) => <FaqItem key={f.q} q={f.q} a={f.a} style={stagger(i)} />)}
          </div>
          <Link className="hx-link" href="/faq">All questions</Link>
        </div>
      </section>
      <div className="hx-endpad" />
    </main>
  );
}
