import { customerProduct, requestedQuantity } from "@/lib/shop-offers";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PdpConfigurator } from "@/components/PdpConfigurator";
import { shopDay } from "@/lib/delivery";
import { CaseStudies } from "@/components/CaseStudies";
import { BoxBuilder } from "@/components/BoxBuilder";
import { currency } from "@/lib/pricing";
import { getProductBySlug, getProducts } from "@/lib/store";
import { getModelUrl } from "@/lib/pattern-files";
import { studioStyle, fabricUrl } from "@/lib/studio3d";
import { getPlate } from "@/lib/plates-server";
import printAreas from "@/lib/print-areas.generated.json";
import plateIndexJson from "@/lib/plates.generated.json";
import type { PlateManifest } from "@/lib/plates";
const plateIndex = plateIndexJson as Record<string, PlateManifest>;
import { isBundleEligible } from "@/lib/seed";
import { PR_BOX_PROMO, isPromoWithinWindow } from "@/lib/promo";
import { getKit } from "@/lib/use-cases";
import { isVisible, launchMode } from "@/lib/launch";

// Keep the fit description aligned with the current storefront model.
async function getDisplayProduct(slug: string) {
  const product = await getProductBySlug(slug);
  if (!product || product.slug !== "vintage-cut-tee" || !launchMode()) return product;
  return {
    ...product,
    headline: "A straight body, relaxed sleeves and the same ribbed crew neck as our Heavyweight Tee.",
    fitNotes: "Straight cut, sloped shoulders and a one-inch rib collar",
    description: "A straight-cut tee with a one-inch rib crew neck and single-needle hems.",
  };
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const product = await getDisplayProduct(slug);
  if (!product) return { title: "MOA Shop" };
  const cheapest = product.priceTiers[product.priceTiers.length - 1] ?? product.priceTiers[0];
  const title = `${product.displayName} · MOA Shop`;
  const description = product.volumePricing
    ? `${product.headline} ${currency(product.priceTiers[0].perUnitUsd)} each at ${product.moq} pieces, ${currency(cheapest.perUnitUsd)} each at ${cheapest.minQty.toLocaleString("en-US")}. Includes one standard decoration and US delivery.`
    : `${product.headline} From ${currency(cheapest.perUnitUsd)}/unit, ${product.moq} piece minimum, ${product.variants.length} colours.`;
  const image = product.greyFront ?? product.variants.find((v) => v.frontImage)?.frontImage;
  const origin = process.env.NEXT_PUBLIC_SITE_ORIGIN || "https://shop.magnumopus.agency";
  return {
    title,
    description,
    alternates: { canonical: `${origin}/p/${product.slug}` },
    openGraph: {
      title,
      description,
      type: "website",
      images: image ? [{ url: image, width: 1600, height: 2000, alt: product.displayName }] : undefined
    },
    twitter: {
      card: image ? "summary_large_image" : "summary",
      title,
      description,
      images: image ? [image] : undefined
    }
  };
}

export default async function ProductPage({
  params,
  searchParams
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ preview?: string; kit?: string; plates?: string; edit?: string; colour?: string; qty?: string; view?: string }>;
}) {
  const { slug } = await params;
  const { preview, kit, plates, edit, colour, qty, view } = await searchParams;
  const run = !edit ? requestedQuantity(qty) : undefined;
  const product = await getDisplayProduct(slug);

  // Unpublished SKUs (e.g. the internal test SKU) render only with a valid
  // preview token, so they stay out of the public catalog but are reachable
  // for QA at /p/<slug>?preview=<CATALOG_PREVIEW_TOKEN>.
  const previewOk = Boolean(process.env.CATALOG_PREVIEW_TOKEN) && preview === process.env.CATALOG_PREVIEW_TOKEN;

  if (!product || (!isVisible(product) && !previewOk)) {
    notFound();
  }

  const initialVariant = !edit && typeof colour === "string" && /^[a-f0-9]{6}$/i.test(colour)
    ? product.variants.find(v => v.colorHex.toUpperCase() === "#" + colour.toUpperCase()) : undefined;

  // --- PR Box: this product's PDP IS the box builder ---
  if (product.isBundleBuilder) {
    const all = await getProducts({ includeDrafts: true });
    const eligible = all.filter(isBundleEligible).sort((a, b) => a.sortOrder - b.sortOrder);
    const packaging = all
      .filter((p) => p.category === "packaging")
      .sort((a, b) => a.sortOrder - b.sortOrder);
    // A named kit (?kit=new-hire) pre-loads the builder with curated components.
    const preset = getKit(kit);
    const eligibleIds = new Set(eligible.map((p) => p.id));
    const initialComponents = (preset?.components ?? []).filter((c) => eligibleIds.has(c.productId));
    return (
      <main className="page">
        <BoxBuilder product={customerProduct(product)} eligible={eligible.map(customerProduct)} packaging={packaging.map(customerProduct)} initialComponents={initialComponents} />
        <CaseStudies slug={product.slug} />
      </main>
    );
  }

  // --- SEO: Product + Breadcrumb structured data (rich snippets) ---
  const SITE = process.env.NEXT_PUBLIC_SITE_ORIGIN || "https://shop.magnumopus.agency";
  const prices = product.priceTiers.map((t) => t.perUnitUsd);
  const img = product.greyFront ?? product.variants.find((v) => v.frontImage)?.frontImage;
  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.displayName,
    description: product.headline || product.description,
    sku: product.skuCode,
    category: product.category,
    brand: { "@type": "Brand", name: "Magnum Opus Agency" },
    ...(img ? { image: [img.startsWith("http") ? img : `${SITE}${img}`] } : {}),
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "USD",
      lowPrice: Math.min(...prices),
      highPrice: Math.max(...prices),
      offerCount: product.priceTiers.length,
      availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: "Magnum Opus Agency" },
    },
  };
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Catalog", item: SITE },
      { "@type": "ListItem", position: 2, name: product.category },
      { "@type": "ListItem", position: 3, name: product.displayName, item: `${SITE}/p/${product.slug}` },
    ],
  };

  return (
    <main className="pdp-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }} />

      {(() => {
        // Start the mockup download with the HTML, before any script runs.
        const m = plateIndex[product.slug], scene = studioStyle(product.slug);
        if (scene) return <>
          <link rel="preload" as="fetch" href={scene.model} crossOrigin="anonymous" fetchPriority="high" />
          {[fabricUrl(scene),scene.detail?.url].map(src=>src ? <link key={src} rel="preload" as="image" href={src} crossOrigin="anonymous" /> : null)}
        </>;
        return m && m.views?.front ? <link rel="preload" as="image" href={`/plates/${product.slug}/front.webp${m.v ? `?v=${m.v}` : ""}`} fetchPriority="high" /> : null;
      })()}
      {await (async () => {
        // Studio models are deployed with the shop and need no storage lookup.
        const plate = await getPlate(product.slug, { preview: plates === "preview" });
        const side = !edit && view === "back" && (plate?.manifest.kind === "2d" ? plate.manifest.views?.back : plate?.manifest.hpsUv?.back) ? "back" : "front";
        return <PdpConfigurator initialView={side} today={shopDay()} key={`${product.id}:${edit ?? initialVariant?.id ?? "new"}:${run ?? ""}:${side}`} initialQuantity={run} initialVariantId={initialVariant?.id} cartLineId={edit} product={customerProduct(product)} modelUrl={plate ? null : await getModelUrl(product.slug)} plate={plate} printAreas={printAreas[product.slug as keyof typeof printAreas]} />;
      })()}

      {launchMode() ? null : (
        <>
      {isPromoWithinWindow(PR_BOX_PROMO) ? (
        <Link href="/p/pr-box" className="pdp-prbox-nudge">
          <span className="pdp-prbox-nudge-text">Seeding {product.displayName} to press or influencers?</span>
          <b>Build it into a PR Box, save {Math.round(PR_BOX_PROMO.discount.value * 100)}%</b>
        </Link>
      ) : null}

      <section className="pdp-trust-logos" aria-label="Brands MOA has produced merch for">
        <p className="pdp-trust-logos-label">The studio behind merch for</p>
        <div className="pdp-trust-logos-row">
          {(
            [
              ["nike", "Nike", 22],
              ["burberry", "Burberry", 16],
              ["ralph-lauren", "Ralph Lauren", 26],
              ["google", "Google", 20],
              ["canva", "Canva", 18],
              ["activision", "Activision", 16],
            ] as const
          ).map(([slug, name, h]) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={slug}
              src={`/brand/clients/${slug}.png`}
              alt={name}
              loading="lazy"
              style={{ height: `${h}px` }}
            />
          ))}
        </div>
      </section>

        </>
      )}

      <CaseStudies slug={product.slug} />
    </main>
  );
}
