"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { motion } from "motion/react";
import { BrandSelect } from "@/components/BrandSelect";
import { currency, round2 } from "@/lib/pricing";
import { deliveryEstimate, productionNotice } from "@/lib/delivery";
import { RUNS, volumeUnit } from "@/lib/shop-offers";
import type { StyleCard } from "@/lib/style-cards";
import { inquiryUrl } from "./Bespoke";
import css from "./ShopCollection.module.css";

const groups = {
  Tees: ["heavyweight-tee", "vintage-cut-tee"],
  Fleece: ["heavyweight-hoodie", "quarter-zip"],
  Jackets: ["track-jacket", "work-jacket", "hooded-petrol-jacket"],
  Accessories: ["rib-knit-beanie", "standard-tote"],
};
const categories: Record<string, string[]> = groups;
const budgets: Record<string, number> = { "Up to $40": 40, "Up to $50": 50, "Up to $100": 100, "Up to $125": 125 };
const sorts = ["Featured", "Price low to high", "Price high to low", "Name A to Z"];

function family(label: string) {
  if (/black/i.test(label)) return "Black";
  if (/bone|natural|khaki/i.test(label)) return "Neutrals";
  return label;
}

function Item({ card, quantity, unit, colour, first, today }: {
  card: StyleCard; quantity: number; unit: number; colour: string; first: boolean; today: string;
}) {
  const [index, pick] = useState(() => {
    const preferred = colour || (card.slug === "vintage-cut-tee" ? "Navy" : "");
    const match = card.colours.findIndex(v => family(v.label) === preferred);
    return match < 0 ? card.lead : match;
  });
  const [reverse, turn] = useState(false);
  const variant = card.colours[index] ?? card.colours[0];
  const front = variant.front ?? card.front, back = variant.back ?? card.back;
  const href = variant.href + "&qty=" + quantity + (back && reverse ? "&view=back" : "");
  const eta = card.leadTimeDays ? deliveryEstimate(card.leadTimeDays, today) : null;
  return <motion.article layout="position" initial={false}
    transition={{ layout: { duration: 0.36, ease: [0.22, 1, 0.36, 1] } }}
    className={css.item} data-style={card.slug} aria-label={card.name}>
    <div className={css.photo}>
      <Link className={css.turntable} data-side={reverse ? "back" : "front"} href={href} prefetch={false} aria-label={card.name + " in " + variant.label}>
        {front && <Image src={front} alt="" width={900} height={1000} priority={first} sizes="(max-width: 900px) 48vw, 32vw" />}
        {back && <Image src={back} alt="" width={900} height={1000} sizes="(max-width: 900px) 48vw, 32vw" />}
      </Link>
      {back && <button type="button" className={css.turn} onClick={() => turn(!reverse)} aria-label={"Show " + (reverse ? "front" : "back") + " of " + card.name}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M7.5 17C4 16 2 14 2 11.5 2 8 6.5 5.8 12 5.8S22 8 22 11.5 18 17 12.5 17m3.5-4-4 4 4 4"/></svg>
        {reverse ? "Front" : "Back"}
      </button>}
    </div>
    <Link href={href} prefetch={false} className={css.info}>
      <h2>{card.name}</h2>
      <span className={css.unit}>{currency(unit)} <span>each</span></span>
      <span className={css.total}>{currency(round2(unit * quantity))} for {quantity.toLocaleString("en-US")}</span>
      <span className={css.timing}>{eta ? <>Est. delivery <time dateTime={eta.date}>{eta.label}</time></> : "Delivery by quote"}</span>
      <span className={css.action}>{card.preview ? "Request a quote" : "Customise"} <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M1 7h11M7 2l5 5-5 5"/></svg></span>
    </Link>
    <div className={css.swatches} role="group" aria-label={card.name + " colours"}>
      {card.colours.map((v,i) => <button key={v.hex} type="button" onClick={() => pick(i)} title={v.label} aria-label={v.label} aria-pressed={i === index}>
        <i style={{ background: v.hex }} />
      </button>)}
      <span aria-live="polite">{variant.label}</span>
    </div>
  </motion.article>;
}

export function ShopCollection({ cards, today }: { cards: StyleCard[]; today: string }) {
  const notice = productionNotice(today, Math.max(...cards.map(c => c.leadTimeDays ?? 0)));
  const params = useSearchParams();
  const quantity = RUNS.find(n => String(n) === params.get("qty")) ?? RUNS[0];
  const category = Object.keys(groups).find(g => g === params.get("category")) ?? "";
  const colours = [...new Set(cards.flatMap(c => c.colours.map(v => family(v.label))))].sort();
  const colour = colours.find(c => c === params.get("colour")) ?? "";
  const budget = Object.keys(budgets).find(x => x === params.get("price")) ?? "";
  const sort = sorts.slice(1).find(x => x === params.get("sort")) ?? "";
  function update(values: Record<string, string>) {
    const url = new URL(window.location.href);
    for (const [k, v] of Object.entries(values)) {
      if (v) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    }
    window.history.replaceState(null, "", url);
  }
  function reset() { update({ category: "", colour: "", price: "", sort: "" }); }
  const priced = cards.map(card => ({
    card, unit: card.tiers ? volumeUnit(card.tiers, quantity) : card.preview ? 0 : card.from,
  })).filter(({ card, unit }) => unit > 0 && (!category || categories[category].includes(card.slug)));
  const hasColour = (card: StyleCard, name: string) => !name || card.colours.some(v => family(v.label) === name);
  const items = priced.filter(({ card, unit }) => hasColour(card, colour) && (!budget || unit <= budgets[budget]));
  const swatches = cards.flatMap(card => card.colours);
  const count = (n: number) => n === 1 ? "1 style" : n + " styles";
  if (sort === sorts[1]) items.sort((a,b) => a.unit - b.unit);
  if (sort === sorts[2]) items.sort((a,b) => b.unit - a.unit);
  if (sort === sorts[3]) items.sort((a,b) => a.card.name.localeCompare(b.card.name));

  return <section className={css.collection} aria-label="Shop">
    <div className={css.heading}>
      <div>
        <h1>Shop</h1>
        <p>50 pieces minimum per style. One standard decoration and US delivery included.</p>
        <p className={css.calendar}>Dates assume proof approval today. {notice}</p>
      </div>
      <div className={css.quantity} role="group" aria-label="Pieces per style">
        <strong>Pieces per style</strong>
        <div>{RUNS.map(n => <button key={n} type="button" aria-pressed={n === quantity} onClick={() => update({ qty: String(n) })}>{n.toLocaleString("en-US")}</button>)}</div>
      </div>
    </div>
    <div className={css.toolbar}>
      <div className={css.categories} role="group" aria-label="Category">
        {["", ...Object.keys(groups)].map(g => <button key={g} type="button" aria-pressed={category === g} onClick={() => update({ category: g })}>
          {g || "All"}<sup>{g ? cards.filter(c => categories[g].includes(c.slug)).length : cards.length}</sup>
        </button>)}
      </div>
      <div className={css.filters}>
        <BrandSelect variant="filter" ariaLabel="Colour" placeholder="Colour" value={colour} onChange={v => update({ colour: v })}
          options={[{ value: "", label: "All colours" }, ...colours.map(name => ({
            value: name, label: name, swatch: swatches.find(s => family(s.label) === name)?.hex,
            detail: count(priced.filter(({card, unit}) => hasColour(card, name) && (!budget || unit <= budgets[budget])).length)
          }))]} />
        <BrandSelect variant="filter" ariaLabel="Price" placeholder="Price" value={budget} onChange={v => update({ price: v })}
          options={[{ value: "", label: "Any price" }, ...Object.keys(budgets).map(name => ({
            value: name, label: name,
            detail: count(priced.filter(({card, unit}) => hasColour(card, colour) && unit <= budgets[name]).length)
          }))]} />
        <BrandSelect variant="filter" ariaLabel="Sort by" placeholder="Sort by" value={sort} onChange={v => update({ sort: v })}
          options={sorts.map((label, i) => ({ value: i === 0 ? "" : label, label }))} />
      </div>
    </div>
    <div className={css.count} data-visible={!!(category || budget || colour || sort)}>
      <span role="status">{count(items.length)} at {quantity.toLocaleString("en-US")} pieces</span>
      {(category || budget || colour || sort) && <button type="button" onClick={reset}>Clear filters <svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12"><path d="m1 1 10 10M1 11 11 1" stroke="currentColor" strokeWidth="1.5"/></svg></button>}
    </div>
    {items.length ? <div className={css.grid}>
      {items.map(({card,unit},i) => <Item key={card.slug + colour} card={card} today={today} quantity={quantity} unit={unit} colour={colour} first={i < 2} />)}
    </div> : <div className={css.empty}>No styles match these filters. <button type="button" onClick={reset}>Show all styles</button></div>}
    <div className={css.bespoke}>
      <h2>Need a different style?</h2>
      <a href={inquiryUrl("shop")} target="_blank" rel="noopener" className="hx-btn">Start a custom project</a>
    </div>
  </section>;
}
