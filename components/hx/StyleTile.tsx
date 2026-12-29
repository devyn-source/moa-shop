"use client";

import Link from "next/link";
import Image from "next/image";
import { useState, type CSSProperties } from "react";
import type { StyleCard } from "@/lib/style-cards";
import { currency } from "@/lib/pricing";

const sizes = "(max-width: 760px) 46vw, 31vw";

export function StyleTile({ card, order }: { card: StyleCard; order: number }) {
  const [picked, pick] = useState<number>();
  const [reverse, turn] = useState(false);
  const colour = card.colours[picked ?? card.lead];
  const front = colour?.front ?? card.front, back = colour?.back ?? card.back;
  const href = picked === undefined && !card.preview ? `/p/${card.slug}` : colour.href;
  return (
    <article className="hx-tile" data-style={card.slug} aria-label={card.name} data-reveal style={{ "--lp-i": order % 3 } as CSSProperties}>
      <Link className="tile-link" href={href} prefetch={false}>
        <span className={`hx-tile-img${back ? " has-back" : ""}${reverse ? " show-back" : ""}`}>
          {front && <Image className="is-front" src={front} alt="" width={800} height={1000} sizes={sizes} />}
          {back && <Image className="is-back" src={back} alt="" width={800} height={1000} sizes={sizes} />}
        </span>
        <span className="hx-tile-name">{card.name}</span>
        <span className="hx-tile-meta">{card.preview ? (card.tiers ? <>{currency(card.tiers[0].perUnitUsd)} each at {card.tiers[0].minQty} pieces · Request a quote</> : "3D preview") : <>{currency(card.from)} each at {card.moq} pieces</>}</span>
      </Link>
      <div className="tile-options">
        <span className="hx-tile-meta" aria-live="polite">{colour?.label}</span>
        {back && <button className="tile-turn" type="button" aria-label={`Show ${reverse ? "front" : "back"} of ${card.name}`} onClick={() => turn(!reverse)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" width="18" height="18" aria-hidden><path d="M8 17c-4-.6-6-2.4-6-5 0-3 4-5 10-5s10 2 10 5c0 2.6-3.5 5-9 5m3-3.5L12.5 17l3.5 3.5"/></svg>
          {reverse ? "Front" : "Back"}
        </button>}
        <div className="tile-colours" role="group" aria-label={card.name + " colours"}>
          {card.colours.map((v,i) => <button type="button" key={v.label} aria-label={v.label} title={v.label} aria-pressed={v === colour} onClick={() => pick(i)}>
            <i style={{background:v.hex}}/>
          </button>)}
        </div>
      </div>
    </article>
  );
}
