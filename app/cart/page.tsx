"use client";

import Link from "next/link";
import { QuoteRequest } from "@/components/hx/QuoteRequest";
import { PageHero } from "@/components/hx/PageHero";
import Image from "next/image";
import { useMemo } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useCart, type CartItem } from "@/components/CartProvider";

const CART_EASE = [0.22, 1, 0.36, 1] as const;
import { groupCartItems } from "@/lib/bundle";
import { currency, round2 } from "@/lib/pricing";
import { needsRepricing } from "@/lib/shop-offers";
import { productionNotice } from "@/lib/delivery";
import { PR_BOX_PROMO, isPromoWithinWindow } from "@/lib/promo";

function SingleLine({ item, onRemove }: { item: CartItem; onRemove: (id: string) => void }) {
  const { express } = useCart();
  const stale = express && needsRepricing(item);
  const sizes = Object.entries(item.sizeQty).filter(([,n]) => n > 0);
  return (
    <div className="cart-line">
      <Link href={`/p/${item.slug}?edit=${item.lineId}`} className="cart-thumb" aria-label={`Reconfigure ${item.displayName}`}>
        {item.mockupUrls?.front || item.mockupUrls?.back ? <img className="cart-thumb-base" src={item.mockupUrls.front ?? item.mockupUrls.back} alt={`${item.displayName} with your artwork`} /> : item.image ? (
          <>
            <Image className="cart-thumb-base" src={item.image} alt="" width={1600} height={2000} sizes="110px" />
            {item.colorHex ? (
              <span
                className="cart-thumb-tint"
                style={{
                  backgroundColor: item.colorHex,
                  WebkitMaskImage: `url("${item.image}")`,
                  maskImage: `url("${item.image}")`
                }}
              />
            ) : null}
          </>
        ) : (
          <span className="cart-line-ph">{item.skuCode}</span>
        )}
        {!item.mockupUrls && item.artworkFileUrl && !/\.pdf(?:$|\?)/i.test(item.artworkFileUrl) ? <img className="cart-thumb-art" src={item.artworkFileUrl} alt="" loading="lazy" onError={e => { e.currentTarget.hidden = true; }} /> : null}
      </Link>
      <div className="cart-line-body">
        <div className="cart-line-top">
          <div>
            <h3>{item.displayName}</h3>
            <p className="cart-line-meta">
              Style {item.skuCode} · {item.colorLabel} · {item.decorationLabel}
            </p>
          </div>
        </div>
        {sizes.length > 0 ? (
          <div className="cart-line-sizes">
            {sizes.map(([size, qty]) => (
              <span key={size} className="cart-size-chip"><b>{size}</b> {qty}</span>
            ))}
          </div>
        ) : null}
        <div className="cart-line-foot">
          <span className="cart-line-qty">
            {item.quantity.toLocaleString()} units{!stale && " · " + currency(round2(item.perUnitUsd + item.decorationAdderUsd)) + "/unit"}
          </span>
          <strong className="cart-line-total">{stale ? "Price on request" : currency(item.totalUsd)}</strong>
        </div>
        <div className="cart-line-actions">
          <Link className="cart-edit" href={`/p/${item.slug}?edit=${item.lineId}`}>
            <svg width="13" height="13" viewBox="0 0 12 12" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.35">
              <path d="M1 11 2 8l7-7 2 2-7 7-3 1ZM7.5 2.5l2 2"/>
            </svg>
            {item.design ? "Edit design" : "Finish design"}
          </Link>
          <button type="button" className="cart-remove" onClick={() => onRemove(item.lineId)} aria-label={`Remove ${item.displayName}`}>Remove</button>
        </div>
      </div>
    </div>
  );
}

export default function CartPage() {
  const { items, total, count, removeItem, removeBundle, hydrated, byQuote, express } = useCart();
  const stale = express && items.some(needsRepricing);
  const { bundles, singles } = useMemo(() => groupCartItems(items), [items]);

  return (
    <main className="hx">
      <PageHero title="Cart">
        {hydrated && items.length > 0 ? (
          <p className="hx-body">{count.toLocaleString()} units across {items.length} {items.length === 1 ? "style" : "styles"}. Each line is made to its own approved proof.</p>
        ) : null}
      </PageHero>
      <div className="hx-row hx-row--tight cart-wrap-page">
      {!hydrated ? (
        <div className="empty-state">Loading cart…</div>
      ) : items.length === 0 ? (
        <div className="hx-empty">
          <p className="hx-lead">Your cart is empty.</p>
          <Link className="hx-btn hx-btn--primary" href="/shop">Browse the styles</Link>
        </div>
      ) : (
        <>
        {!express && isPromoWithinWindow(PR_BOX_PROMO) && singles.length > 0 ? (
          <Link href="/p/pr-box" className="cart-upsell">
            <div className="cart-upsell-text">
              <span className="cart-upsell-tag">{PR_BOX_PROMO.label}</span>
              <p>
                {singles.length >= PR_BOX_PROMO.qualify.minComponents
                  ? `You've got ${singles.length} items. Bundle them with branded packaging into a PR Box and save ${Math.round(PR_BOX_PROMO.discount.value * 100)}%.`
                  : `Seeding to press or influencers? Bundle ${PR_BOX_PROMO.qualify.minComponents}+ items with branded packaging into a PR Box and save ${Math.round(PR_BOX_PROMO.discount.value * 100)}%.`}
              </p>
            </div>
            <span className="cart-upsell-cta">{PR_BOX_PROMO.banner.ctaText} </span>
          </Link>
        ) : null}
        <div className="cart-layout">
          <div className="cart-lines">
            <AnimatePresence initial={false} mode="popLayout">
            {bundles.map((bundle) => (
              <motion.div
                className="cart-bundle"
                key={bundle.bundleId}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.2, ease: CART_EASE } }}
                transition={{ duration: 0.34, ease: CART_EASE }}
              >
                <div className="cart-bundle-head">
                  <div>
                    <span className="cart-bundle-tag">{bundle.label}</span>
                    <h3>{bundle.boxQty.toLocaleString()} boxes · {currency(bundle.boxUnitUsd)}/box</h3>
                  </div>
                  <div className="cart-bundle-head-right">
                    <strong>{currency(bundle.boxTotalUsd)}</strong>
                    <button type="button" className="cart-remove" onClick={() => removeBundle(bundle.bundleId)} aria-label="Remove box">✕</button>
                  </div>
                </div>
                <ul className="cart-bundle-lines">
                  {bundle.lines.map((line) => (
                    <li key={line.lineId} className="cart-bundle-line">
                      <span className="cart-bundle-line-name">
                        {line.displayName}
                        {line.bundleRole === "packaging" ? <em> · packaging</em> : line.decorationLabel && line.decorationLabel !== "Undecorated" ? <em> · {line.colorLabel}, {line.decorationLabel}</em> : <em> · {line.colorLabel}</em>}
                        {(line.perBoxQty ?? 1) > 1 ? <b> ×{line.perBoxQty}/box</b> : null}
                      </span>
                      <span className="cart-bundle-line-price">{currency(line.perBoxUsd ?? 0)}/box</span>
                    </li>
                  ))}
                </ul>
                <div className="cart-bundle-foot">
                  <span>Per-box subtotal {currency(bundle.boxSubtotalUsd)}</span>
                  {bundle.boxDiscountUsd > 0 ? <span className="cart-bundle-save">− {currency(bundle.boxDiscountUsd)}/box bundle discount</span> : null}
                  <Link href={`/p/pr-box`} className="link-button">+ Build another box</Link>
                </div>
              </motion.div>
            ))}

            {singles.map((item) => (
              <motion.div
                key={item.lineId}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.2, ease: CART_EASE } }}
                transition={{ duration: 0.34, ease: CART_EASE }}
              >
                <SingleLine item={item} onRemove={removeItem} />
              </motion.div>
            ))}
            </AnimatePresence>

            <Link href="/shop" className="ghost-button cart-add-more">
              <svg aria-hidden width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6"><path d="M8 1v14M1 8h14"/></svg>
              Add another style
            </Link>
          </div>

          <aside className="cart-summary panel">
            <div className="cart-summary-pad">
              <h2>Order summary</h2>
              {bundles.length > 0 ? <div className="price-line"><span>PR Boxes</span><strong>{bundles.length}</strong></div> : null}
              {singles.length > 0 ? <div className="price-line"><span>Styles</span><strong>{singles.length}</strong></div> : null}
              <div className="price-line"><span>Total units</span><strong>{count.toLocaleString()}</strong></div>
              <div className="price-total-big" style={{ marginTop: 14 }}>
                {stale ? <span className="price-total-sub">Pricing changed since your last visit. Reopen your design for an updated total or request a quote below.</span> : <>
                <span className="from-label">Order total</span>
                <span className="price-total-num">{currency(total)}</span>
                <span className="price-total-sub">Before tax. {express ? "US delivery included." : "Sign in at checkout to review proofs and track delivery."}</span>
                </>}
              </div>
              {express && productionNotice() && <p className="trust-note">{productionNotice()}</p>}
              {byQuote || stale ? (
                <QuoteRequest from="cart" summary={items.map(item => [
                  item.displayName, item.colorLabel, item.fabricLabel, item.quantity + " pieces",
                  Object.entries(item.sizeQty).filter(([, n]) => n).map(([size, n]) => size + " " + n).join(" / "),
                  item.decorationLabel,
                  !needsRepricing(item) && currency(item.totalUsd) + " before tax",
                ].filter(Boolean).join(", ")).join("\n")} />
              ) : <>
              <Link href="/checkout" className="button button--lg button--full" style={{ marginTop: 12 }}>
                Checkout
              </Link>
              <p className="trust-note">Sales tax is calculated at payment. Each style gets its own proof.</p>
              </>}
            </div>
          </aside>
        </div>
        </>
      )}
      </div>
    </main>
  );
}
