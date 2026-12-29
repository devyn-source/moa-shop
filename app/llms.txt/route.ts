// /llms.txt, the GEO artifact. A clean, declarative markdown summary of the
// MOA Shop for AI answer engines (ChatGPT, Perplexity, Google AI Overviews,
// Claude, Gemini) to read, understand, and cite accurately. Generated from the
// live catalog so the facts are always current.
import { launchMode, quoteOrdering } from "@/lib/launch";
import { collectionCards } from "@/lib/style-cards";
import { getProducts } from "@/lib/store";
import { deliveryEstimate, productionNotice } from "@/lib/delivery";

export const dynamic = "force-dynamic";
const SITE = process.env.NEXT_PUBLIC_SITE_ORIGIN || "https://shop.magnumopus.agency";
const usd = (n: number) => `$${Math.round(n).toLocaleString()}`;

export async function GET() {
  let products: Awaited<ReturnType<typeof getProducts>> = [];
  try {
    products = await getProducts();
  } catch {
    /* fall through with empty list */
  }
  const leadTimes = products.filter(p => !p.isBundleBuilder && p.category !== "packaging" && p.slug !== "test-sku").map(p => p.leadTimeDays);
  const minLead = leadTimes.length ? deliveryEstimate(Math.min(...leadTimes)).days : null;

  const productLines = collectionCards(products, {}).map(c => {
    const path = c.preview ? "preview/" : "p/";
    const tiers = c.tiers?.map(t => usd(t.perUnitUsd) + " each at " + t.minQty).join(", ");
    const price = tiers ?? (c.preview ? "Preview" : usd(c.from) + " each at " + c.moq);
    return `- [${c.name}](${SITE}/${path}${c.slug}) ${price}${c.preview && tiers ? ". Request a quote." : ""}`;
  }).join("\n");

  const md = `# MOA Shop by Magnum Opus Agency

MOA makes custom apparel and accessories in smaller runs, cut and sewn to our own patterns.

## How it works
1. Choose a style, colour and quantity. ${launchMode() ? "Each style starts at 50 pieces. Unit prices include one standard decoration and US delivery before tax." : "Each product page shows the minimum quantity."}
2. Preview the garment in 3D. Where the designer is available, upload artwork, choose decoration and set your size mix.
3. ${quoteOrdering() ? "Request a quote from your cart or a style marked Request a quote. The studio confirms pricing and delivery before payment." : "Order through checkout or request a quote for styles without a designer."}
4. Approve the proof before production. ${minLead ? "With proof approval today, estimated delivery starts at " + minLead + " days, depending on the style." : ""} ${productionNotice()}

## Products
${productLines || "See the shop for current styles."}

## Important pages
- Shop home: ${SITE}
- All styles: ${SITE}/shop
- FAQ: ${SITE}/faq
- Terms of Service: ${SITE}/terms
- Refund Policy: ${SITE}/refund-policy
- Privacy Policy: ${SITE}/privacy

## About Magnum Opus Agency
Magnum Opus Agency (MOA) is a product design studio that designs, develops and produces custom product for brands, artists and companies. MOA Shop serves smaller orders.

## Contact
- Email: production@magnumopus.agency
- Instagram: https://instagram.com/magnumopus
`;

  return new Response(md, {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
