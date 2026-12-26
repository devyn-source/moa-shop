import { StyleTile } from "./StyleTile";
import type { CSSProperties } from "react";
import { collectionCards } from "@/lib/style-cards";
import { inquiryUrl } from "@/components/hx/Bespoke";
import type { CatalogProduct } from "@/lib/types";

// The style grid on the home page and the shop: cutout, name, one line. Hover shows the back.
export function StyleTiles({ products, thumbs, from = "styles" }: { products: CatalogProduct[]; thumbs: Record<string, string>; from?: string }) {
  const cards = collectionCards(products, thumbs);
  return (
    <div className="hx-tiles">
      {cards.map((card, i) => <StyleTile key={card.slug} card={card} order={i} />)}
      <a className="hx-tile hx-tile--custom" href={inquiryUrl(from)} target="_blank" rel="noopener" data-reveal style={{ "--lp-i": cards.length % 3 } as CSSProperties}>
        <span className="hx-tile-custom">Need a style we do not list?</span>
        <span className="hx-tile-name">Start a custom project</span>
        <span className="hx-tile-meta">Opens our project form</span>
      </a>
    </div>
  );
}
