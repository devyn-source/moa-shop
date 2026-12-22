import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@clerk/nextjs/server";
import { getOrdersByEmail, getProducts, statusLabel, bundleStatus } from "@/lib/store";
import { listSharedConfigsByEmail } from "@/lib/shared-config";
import { listWishlistSlugs } from "@/lib/wishlist";
import { currency } from "@/lib/pricing";
import { ReorderButton } from "@/components/ReorderButton";
import { ReorderBundleButton } from "@/components/ReorderBundleButton";
import { ProductCard } from "@/components/ProductCard";
import { reorderFrom } from "@/lib/reorder";
import type { ShopOrder } from "@/lib/types";
import type { CartItem } from "@/components/CartProvider";
import { isVisible } from "@/lib/launch";

export const dynamic = "force-dynamic";

type OrderRow = { type: "single"; order: ShopOrder } | { type: "bundle"; id: string; label: string; orders: ShopOrder[] };

// Collapse PR Box lines (sharing a bundleId) into one row, preserving list order.
function groupOrders(orders: ShopOrder[]): OrderRow[] {
  const seen = new Set<string>();
  const rows: OrderRow[] = [];
  for (const o of orders) {
    if (o.bundleId) {
      if (seen.has(o.bundleId)) continue;
      seen.add(o.bundleId);
      rows.push({ type: "bundle", id: o.bundleId, label: o.bundleLabel ?? "PR Box", orders: orders.filter((x) => x.bundleId === o.bundleId) });
    } else {
      rows.push({ type: "single", order: o });
    }
  }
  return rows;
}

export default async function OrdersPage() {
  const user = await currentUser();
  const primary = user?.primaryEmailAddress;
  const email = primary?.verification?.status === "verified" ? primary.emailAddress.toLowerCase() : null;
  if (!email) {
    redirect("/sign-in");
  }

  const [orders, products, savedDesigns, wishlistSlugs] = await Promise.all([
    getOrdersByEmail(email),
    getProducts({ includeDrafts: true }),
    listSharedConfigsByEmail(email),
    listWishlistSlugs(email)
  ]);
  const nameById = new Map(products.map((p) => [p.id, p.displayName]));
  const productById = new Map(products.map((p) => [p.id, p]));
  const productBySlug = new Map(products.map((p) => [p.slug, p]));
  // Wishlist cards link to PDPs — only published products get a card.
  const wishlistProducts = wishlistSlugs
    .map((slug) => productBySlug.get(slug))
    .filter((p): p is NonNullable<typeof p> => Boolean(p && isVisible(p)));

  return (
    <main className="hx orders-page">
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 className="hx-h2 hx-pagehero-title">Your orders</h1>
          <p className="hx-body" style={{ marginTop: 10 }}>{email}</p>
        </div>
      </div>

      {(() => {
        // MOA Express orders: proofs, approvals, the invoice and status live on
        // one page per order number.
        const express = new Map<string, { units: number; total: number; lines: number; created: string }>();
        for (const o of orders) {
          const n = o.fulfillment?.mode === "express" ? o.fulfillment.catalogOrderId : undefined;
          if (!n) continue;
          const cur = express.get(n) || { units: 0, total: 0, lines: 0, created: o.createdAt };
          express.set(n, { units: cur.units + o.quantity, total: cur.total + (o.totalUsd ?? 0), lines: cur.lines + 1, created: cur.created });
        }
        if (!express.size) return null;
        return (
          <section style={{ marginTop: 28, display: "grid", gap: 10 }}>
            <p className="eyebrow">Proofs and tracking</p>
            {[...express.entries()].map(([n,x]) => {
              const lines = orders.filter(o=>o.fulfillment?.catalogOrderId===n);
              const saved = lines.map(o=>reorderFrom(o,productById.get(o.productId)));
              return <article key={n} className="ol-card">
                <div className="express-reorder">
                  <Link href={`/orders/express/${encodeURIComponent(n)}`}>
                    <strong>{n}</strong>
                    <p>{x.lines} {x.lines===1 ? "style" : "styles"} · {x.units.toLocaleString()} units · {currency(x.total)}</p>
                  </Link>
                  <Link className="ol-track" href={`/orders/express/${encodeURIComponent(n)}`}>View order</Link>
                  {saved.every(s=>s!==null) ? <ReorderBundleButton compact label={x.lines===1?"Reorder":"Reorder all styles"} lines={saved} /> : null}
                </div>
                <details className="express-lines"><summary>{x.lines===1 ? "Style details" : "View or reorder individual styles"}</summary>
                  {lines.map((o,i)=><div key={o.id} className="express-reorder">
                    <span>{nameById.get(o.productId)} · {o.quantity} units · {currency(o.totalUsd)}</span>
                    {x.lines>1 && saved[i] ? <ReorderButton compact item={saved[i]} /> : null}
                  </div>)}
                </details>
              </article>;
            })}
          </section>
        );
      })()}

      {orders.length === 0 ? (
        <div className="empty-state" style={{ marginTop: 28 }}>
          No orders under this email yet.{" "}
          <Link href="/shop" className="hx-link">See the styles</Link>
        </div>
      ) : (
        <div className="ol-list">
          {groupOrders(orders.filter(o=>!(o.fulfillment?.mode==="express" && o.fulfillment.catalogOrderId))).map((row) => {
            if (row.type === "bundle") {
              const total = row.orders.reduce((s, o) => s + (o.totalUsd ?? 0), 0);
              const status = bundleStatus(row.orders);
              const first = row.orders[0];
              const lines = row.orders.map((o) => reorderFrom(o, productById.get(o.productId))).filter(Boolean) as Omit<CartItem, "lineId">[];
              return (
                <div key={row.id} className="ol-card ol-card--box">
                  <div className="ol-top">
                    <div className="ol-info">
                      <Link href={`/orders/${first.id}`} className="ol-title">{row.label} <span className="ol-box-tag">{row.orders.length} pieces</span></Link>
                      <p className="ol-meta">{first.orderNumber} · {new Date(first.createdAt).toLocaleDateString()}</p>
                    </div>
                    <span className={`ol-badge ol-badge--${status}`}>{statusLabel(status)}</span>
                  </div>
                  <div className="ol-foot">
                    <span className="ol-price">{currency(total)}</span>
                    <div className="ol-actions">
                      {lines.length ? <ReorderBundleButton lines={lines} compact /> : null}
                      <Link href={`/orders/${first.id}`} className="ol-track">Track</Link>
                    </div>
                  </div>
                </div>
              );
            }
            const order = row.order;
            const reorder = reorderFrom(order, productById.get(order.productId));
            return (
              <div key={order.id} className="ol-card">
                <div className="ol-top">
                  <div className="ol-info">
                    <Link href={`/orders/${order.id}`} className="ol-title">{nameById.get(order.productId) ?? "Catalog product"}</Link>
                    <p className="ol-meta">{order.orderNumber} · {order.quantity.toLocaleString()} units · {new Date(order.createdAt).toLocaleDateString()}</p>
                  </div>
                  <span className={`ol-badge ol-badge--${order.status}`}>{statusLabel(order.status)}</span>
                </div>
                <div className="ol-foot">
                  <span className="ol-price">{currency(order.totalUsd)}</span>
                  <div className="ol-actions">
                    {reorder ? <ReorderButton item={reorder} compact /> : null}
                    <Link href={`/orders/${order.id}`} className="ol-track">Track</Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Saved designs — shared configs + wishlist hearts, quiet, below orders. */}
      <section className="sd-section" aria-label="Saved designs">
        <h2 className="sd-title">Saved designs</h2>
        {savedDesigns.length === 0 && wishlistProducts.length === 0 ? (
          <p className="sd-empty">
            Nothing saved yet. Designs you share are kept here.{" "}
            <Link href="/shop" className="hx-link">See the styles</Link>
          </p>
        ) : (
          <>
            {savedDesigns.length > 0 ? (
              <div className="sd-list">
                {savedDesigns.map((d) => {
                  const product = productBySlug.get(d.slug);
                  const variantId = typeof d.config.variantId === "string" ? d.config.variantId : null;
                  const variant = variantId ? product?.variants.find((v) => v.id === variantId) : undefined;
                  return (
                    <div key={d.id} className="sd-card">
                      <div>
                        <p className="sd-name">{product?.displayName ?? "Catalog product"}</p>
                        <p className="sd-meta">
                          {variant ? (
                            <>
                              <span className="sd-chip" style={{ background: variant.colorHex }} aria-hidden />
                              {variant.colorLabel} ·{" "}
                            </>
                          ) : null}
                          {new Date(d.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <Link href={`/c/${d.id}`} className="sd-resume">Resume</Link>
                    </div>
                  );
                })}
              </div>
            ) : null}
            {wishlistProducts.length > 0 ? (
              <div className="sd-group">
                <p className="sd-group-label">Wishlist</p>
                <div className="sd-wish-grid">
                  {wishlistProducts.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
}
