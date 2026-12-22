import Link from "next/link";
import Image from "next/image";
import type { CSSProperties } from "react";
import { currency } from "@/lib/pricing";
import { styleCard } from "@/lib/style-cards";
import { inquiryUrl } from "@/components/hx/Bespoke";
import type { CatalogProduct } from "@/lib/types";

const SIZES = "(max-width: 760px) 46vw, 31vw";

// The style grid on the home page and the shop: cutout, name, one line. Hover shows the back.
export function StyleTiles({ products, thumbs, from = "styles" }: { products: CatalogProduct[]; thumbs: Record<string, string>; from?: string }) {
  return (
    <div className="hx-tiles">
      {products.map((p, i) => {
        const c = styleCard(p, thumbs[p.slug]);
        return (
          <Link key={p.id} href={`/p/${p.slug}`} className="hx-tile" data-reveal style={{ "--lp-i": i % 3 } as CSSProperties}>
            <span className={`hx-tile-img${c.back ? " has-back" : ""}`}>
              {c.front ? <Image className="is-front" src={c.front} alt={p.displayName} width={800} height={1000} sizes={SIZES} /> : null}
              {c.back ? <Image className="is-back" src={c.back} alt="" width={800} height={1000} sizes={SIZES} /> : null}
            </span>
            <span className="hx-tile-name">{p.displayName}</span>
            <span className="hx-tile-meta">From {currency(c.from)} per unit, {p.variants.length} colours</span>
          </Link>
        );
      })}
      <a className="hx-tile hx-tile--custom" href={inquiryUrl(from)} target="_blank" rel="noopener" data-reveal style={{ "--lp-i": products.length % 3 } as CSSProperties}>
        <span className="hx-tile-custom">Need a style we do not list?</span>
        <span className="hx-tile-name">Start a custom project</span>
        <span className="hx-tile-meta">Opens our project form</span>
      </a>
    </div>
  );
}
