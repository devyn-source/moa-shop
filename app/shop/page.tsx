import { ShopCollection } from "@/components/hx/ShopCollection";
import { shopDay } from "@/lib/delivery";
import { launchMode } from "@/lib/launch";
import { collectionCards } from "@/lib/style-cards";
import { PageHero } from "@/components/hx/PageHero";
import { StyleTiles } from "@/components/hx/StyleTiles";
import { HowRows } from "@/components/hx/HowRows";
import { ScrollReveal } from "@/components/landing/ScrollReveal";
import { getProducts } from "@/lib/store";
import { listModelThumbs } from "@/lib/pattern-files";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Shop Custom Cut and Sew Merch | MOA Shop",
  description:
    "Custom styles cut and sewn to our own patterns: tees, hoodies, outerwear, headwear and totes, in smaller runs. Choose colour, fabric and decoration and see your price as you go.",
  alternates: { canonical: "/shop" },
  openGraph: {
    title: "MOA Shop: custom cut and sew in smaller runs",
    description:
      "Compare unit prices and order totals for custom apparel and accessories. Choose a colour and preview your design in 3D.",
  },
};

export default async function HomePage() {
  const [all, modelThumbs] = await Promise.all([getProducts(), listModelThumbs()]);
  const products = all.filter((p) => !p.isBundleBuilder && p.category !== "packaging" && p.slug !== "test-sku");

  return (
    <main className="hx">
      <ScrollReveal />
      {launchMode() ? <ShopCollection today={shopDay()} cards={collectionCards(products, modelThumbs)} /> : <>
        <PageHero title="The styles">
          <p className="hx-body">Choose a colour to preview each style. Prices include one artwork placement at the minimum quantity.</p>
        </PageHero>
        <section className="hx-row hx-row--tight"><StyleTiles products={products} thumbs={modelThumbs} from="shop" /></section>
      </>}
      <HowRows />
      <div className="hx-endpad" />
    </main>
  );
}
