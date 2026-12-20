import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Check, Heart, Minus, Plus, Share2, ShieldCheck, Star } from "lucide-react";
import { toast } from "sonner";
import { SiteLayout } from "@/components/site/layout";
import { ProductCard } from "@/components/site/product-card";
import { useCart } from "@/hooks/use-cart";
import { useSiteData } from "@/hooks/use-site-data";
import { useWishlist } from "@/hooks/use-wishlist";
import { useI18n } from "@/lib/i18n";
import { SITE } from "@/lib/site-config";
import { formatMoney } from "@/lib/store/format";
import { trackMetaContact, trackMetaViewContent } from "@/lib/store/meta-pixel";
import { fetchProductPage } from "@/lib/store/queries";
import { cleanShortSummary, parseDescriptionBlocks, parseInlineBold } from "@/lib/store/text";

export const Route = createFileRoute("/product/$slug")({
  loader: async ({ params }) => {
    const data = await fetchProductPage(params.slug);
    if (!data) throw notFound();
    return data;
  },
  head: ({ loaderData }) => {
    const p = loaderData?.product;
    if (!p) return { meta: [{ title: "Product — Rivvo" }] };

    const title = p.metaTitle || `${p.name} — Rivvo`;
    const description = p.metaDescription || p.shortDescription || `Buy ${p.name} at Rivvo.`;
    const image = p.images[0];

    const jsonLd = {
      "@context": "https://schema.org",
      "@type": "Product",
      name: p.name,
      description,
      sku: p.sku ?? undefined,
      image: p.images.length ? p.images : undefined,
      brand: p.brandName ? { "@type": "Brand", name: p.brandName } : undefined,
      offers: {
        "@type": "Offer",
        priceCurrency: "EGP",
        price: p.price.toFixed(2),
        availability: p.inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      },
      ...(p.reviewCount > 0
        ? {
            aggregateRating: {
              "@type": "AggregateRating",
              ratingValue: p.rating,
              reviewCount: p.reviewCount,
            },
          }
        : {}),
    };

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "product" },
        ...(image
          ? [
              { property: "og:image", content: image },
              { name: "twitter:image", content: image },
            ]
          : []),
      ],
      scripts: [
        {
          type: "application/ld+json",
          // "<" is escaped so product text can never close the script tag.
          children: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
        },
      ],
    };
  },
  component: ProductPage,
});

function Stars({ value }: { value: number }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={t("{n} out of 5 stars", { n: value })}>
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          className={`size-4 ${i < Math.round(value) ? "fill-warning text-warning" : "text-border"}`}
          aria-hidden
        />
      ))}
    </span>
  );
}

function Gallery({ images, name }: { images: string[]; name: string }) {
  const { t } = useI18n();
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [pos, setPos] = useState({ x: 50, y: 50 });
  const current = images[active];

  if (images.length === 0) {
    return (
      <div className="grid aspect-square place-items-center rounded-2xl border border-border bg-surface text-muted-foreground">
        <ShieldCheck className="size-16 opacity-30" aria-hidden />
      </div>
    );
  }

  return (
    <div>
      <div
        className="relative aspect-square cursor-zoom-in overflow-hidden rounded-2xl border border-border bg-surface"
        onMouseEnter={() => setZoom(true)}
        onMouseLeave={() => setZoom(false)}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPos({
            x: ((e.clientX - r.left) / r.width) * 100,
            y: ((e.clientY - r.top) / r.height) * 100,
          });
        }}
      >
        <img
          src={current}
          alt={name}
          width={900}
          height={900}
          className="size-full object-cover transition-transform duration-200"
          style={{
            transform: zoom ? "scale(2)" : "scale(1)",
            transformOrigin: `${pos.x}% ${pos.y}%`,
          }}
        />
      </div>
      {images.length > 1 && (
        <ul className="mt-3 flex flex-wrap gap-2" aria-label={t("Product photos")}>
          {images.map((src, i) => (
            <li key={src + i}>
              <button
                type="button"
                onClick={() => setActive(i)}
                aria-label={t("Show photo {n}", { n: i + 1 })}
                aria-current={i === active}
                className={`size-16 overflow-hidden rounded-xl border-2 bg-surface ${
                  i === active ? "border-brand" : "border-transparent hover:border-border"
                }`}
              >
                <img src={src} alt="" loading="lazy" className="size-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ProductPage() {
  const { product: p, related, reviews } = Route.useLoaderData();
  const { contact } = useSiteData();
  const cart = useCart();
  const wishlist = useWishlist();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const [qty, setQty] = useState(1);
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(() =>
    p.variants.length === 1 ? p.variants[0].id : null,
  );
  const [variantError, setVariantError] = useState(false);

  const selectedVariant = p.variants.find((v) => v.id === selectedVariantId) ?? null;
  const saved = wishlist.has(p.id);
  const whatsappDigits = (contact.whatsapp ?? "").replace(/\D/g, "");
  const displayPrice =
    selectedVariant?.salePrice && selectedVariant.salePrice > 0
      ? selectedVariant.salePrice
      : selectedVariant?.price && selectedVariant.price > 0
        ? selectedVariant.price
        : p.price;
  const inStock = selectedVariant ? selectedVariant.stock > 0 : p.inStock;
  const cleanSummary = cleanShortSummary(p.shortDescription);
  const descBlocks = p.description ? parseDescriptionBlocks(p.description) : [];

  const lowStock =
    inStock &&
    p.availableUnits != null &&
    p.availableUnits > 0 &&
    p.availableUnits <= p.lowStockThreshold;

  useEffect(() => {
    trackMetaViewContent({
      id: p.id,
      name: p.name,
      category: p.categoryName,
      price: p.price,
    });
  }, [p.id, p.name, p.categoryName, p.price]);

  function addToCart(): boolean {
    if (p.variants.length > 0 && !selectedVariant) {
      setVariantError(true);
      toast.error(t("Please choose an option first"));
      return false;
    }
    setVariantError(false);
    cart.add(
      {
        productId: p.id,
        slug: p.slug,
        name: p.name,
        price: displayPrice,
        image: selectedVariant?.image ?? p.images[0] ?? null,
        variantId: selectedVariant?.id ?? null,
        variantName: selectedVariant?.name ?? null,
      },
      qty,
    );
    return true;
  }

  function orderViaWhatsApp() {
    if (!whatsappDigits || !inStock) return;
    if (p.variants.length > 0 && !selectedVariant) {
      setVariantError(true);
      toast.error(t("Please choose an option first"));
      return;
    }
    setVariantError(false);
    trackMetaContact({ contentName: p.name, value: displayPrice * qty });
    const productUrl =
      typeof window !== "undefined"
        ? window.location.href.split("?")[0]
        : `${SITE.url.replace(/\/+$/, "")}/product/${p.slug}`;
    const lines = [
      t("Hello Rivvo, I'd like to order:"),
      `${t("Product")}: ${p.name}`,
      ...(selectedVariant ? [`${t("Option")}: ${selectedVariant.name}`] : []),
      `${t("Quantity")}: ${qty}`,
      qty > 1
        ? `${t("Price")}: ${formatMoney(displayPrice)} × ${qty} = ${formatMoney(displayPrice * qty)}`
        : `${t("Price")}: ${formatMoney(displayPrice)}`,
      `${t("Link")}: ${productUrl}`,
    ];
    const url = `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(lines.join("\n"))}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: p.name, url });
      } else {
        await navigator.clipboard.writeText(url);
        toast.success(t("Link copied"));
      }
    } catch {
      /* cancelled */
    }
  }

  return (
    <SiteLayout>
      <article className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <nav aria-label={t("Breadcrumb")} className="text-sm text-muted-foreground">
          <Link to="/" className="hover:text-foreground">
            {t("Home")}
          </Link>
          <span className="mx-2">/</span>
          <Link to="/shop" className="hover:text-foreground">
            {t("Shop")}
          </Link>
          {p.categoryName && p.categorySlug && (
            <>
              <span className="mx-2">/</span>
              <Link
                to="/shop"
                search={{ category: p.categorySlug }}
                className="hover:text-foreground"
              >
                {p.categoryName}
              </Link>
            </>
          )}
        </nav>

        <div className="mt-6 grid gap-10 lg:grid-cols-2">
          <Gallery key={p.id} images={p.images} name={p.name} />

          <div>
            {p.brandName && <p className="text-sm font-medium text-brand">{p.brandName}</p>}
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight sm:text-4xl">
              {p.name}
            </h1>

            {p.reviewCount > 0 && (
              <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                <Stars value={p.rating} />
                <span className="font-medium text-foreground">{p.rating.toFixed(1)}</span>
                <a href="#reviews" className="hover:underline">
                  {p.reviewCount === 1
                    ? t("(1 review)")
                    : t("({n} reviews)", { n: p.reviewCount.toLocaleString() })}
                </a>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-baseline gap-3">
              <span className="font-display text-3xl font-bold">{formatMoney(displayPrice)}</span>
              {p.compareAt && p.compareAt > displayPrice && (
                <span className="text-lg text-muted-foreground line-through">
                  {formatMoney(p.compareAt)}
                </span>
              )}
              {p.discountPct > 0 && (
                <span className="rounded-full bg-destructive px-2.5 py-1 text-xs font-semibold text-destructive-foreground">
                  {t("Save {n}%", { n: p.discountPct })}
                </span>
              )}
            </div>

            <p
              className={`mt-3 flex items-center gap-1.5 text-sm font-medium ${inStock ? "text-emerald-600" : "text-destructive"}`}
            >
              {inStock && <Check className="size-4" aria-hidden />}
              {!inStock
                ? t("Out of stock")
                : lowStock
                  ? t("Only {n} left", { n: p.availableUnits ?? 0 })
                  : t("In stock")}
            </p>

            {cleanSummary && (
              <p className="mt-5 leading-relaxed text-muted-foreground">{cleanSummary}</p>
            )}

            {p.variants.length > 0 && (
              <div className="mt-6">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    {t("Size / Option")}
                    {selectedVariant ? `: ${selectedVariant.name}` : ""}
                  </span>
                  {variantError && (
                    <span className="text-xs font-medium text-destructive" role="alert">
                      {t("Please choose an option first")}
                    </span>
                  )}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2" role="radiogroup" aria-label={t("Size / Option")}>
                  {p.variants.map((v) => {
                    const active = v.id === selectedVariantId;
                    const oos = v.stock <= 0;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={oos}
                        onClick={() => {
                          setSelectedVariantId(v.id);
                          setVariantError(false);
                        }}
                        className={`min-w-12 rounded-full border px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 disabled:line-through ${
                          active
                            ? "border-brand bg-brand text-brand-foreground"
                            : "border-input bg-background text-foreground hover:border-brand"
                        }`}
                      >
                        {v.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <div
                className="inline-flex h-12 shrink-0 items-center rounded-full border border-input"
                role="group"
                aria-label={t("Quantity")}
              >
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  aria-label={t("Decrease quantity")}
                  className="grid size-12 place-items-center rounded-full hover:bg-surface"
                >
                  <Minus className="size-4" aria-hidden />
                </button>
                <span className="w-8 text-center text-sm font-semibold" aria-live="polite">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(10, q + 1))}
                  aria-label={t("Increase quantity")}
                  className="grid size-12 place-items-center rounded-full hover:bg-surface"
                >
                  <Plus className="size-4" aria-hidden />
                </button>
              </div>
              <button
                type="button"
                onClick={() => wishlist.toggle(p.id)}
                aria-label={saved ? t("Remove from wishlist") : t("Save to wishlist")}
                aria-pressed={saved}
                className="grid size-12 shrink-0 place-items-center rounded-full border border-input hover:bg-surface"
              >
                <Heart className={`size-4 ${saved ? "fill-destructive text-destructive" : ""}`} aria-hidden />
              </button>
              <button
                type="button"
                onClick={share}
                aria-label={t("Share this product")}
                className="grid size-12 shrink-0 place-items-center rounded-full border border-input hover:bg-surface"
              >
                <Share2 className="size-4" aria-hidden />
              </button>
              <div className="flex w-full gap-3 sm:w-auto sm:flex-1">
                <button
                  type="button"
                  disabled={!inStock}
                  onClick={() => {
                    if (addToCart()) toast.success(t("Added to cart"));
                  }}
                  className="h-12 min-w-[140px] flex-1 whitespace-nowrap rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t("Add to cart")}
                </button>
                <button
                  type="button"
                  disabled={!inStock}
                  onClick={() => {
                    if (addToCart()) navigate({ to: "/checkout" });
                  }}
                  className="h-12 min-w-[116px] flex-1 whitespace-nowrap rounded-full border border-input px-6 text-sm font-semibold transition-colors hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
                >
                  {t("Buy now")}
                </button>
              </div>
            </div>

            {whatsappDigits && (
              <button
                type="button"
                disabled={!inStock}
                onClick={orderViaWhatsApp}
                className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-full border border-[#25D366]/50 bg-[#25D366]/10 px-6 text-sm font-semibold text-foreground transition-colors hover:bg-[#25D366]/15 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <svg viewBox="0 0 32 32" className="size-5 shrink-0 text-[#25D366]" fill="currentColor" aria-hidden="true">
                  <path d="M16.04 3C9.4 3 4 8.4 4 15.03c0 2.12.55 4.18 1.6 6L4 28l7.17-1.88a12 12 0 0 0 4.87.99h.01C22.68 27.1 28 21.7 28 15.07 28 11.86 26.75 8.84 24.48 6.57A11.94 11.94 0 0 0 16.04 3Zm0 21.97h-.01a9.97 9.97 0 0 1-5.08-1.39l-.36-.22-4.25 1.11 1.13-4.14-.24-.38a9.96 9.96 0 0 1-1.52-5.3c0-5.5 4.48-9.98 9.99-9.98 2.67 0 5.18 1.04 7.06 2.93a9.9 9.9 0 0 1 2.92 7.06c0 5.51-4.48 9.98-9.99 9.98Zm5.48-7.47c-.3-.15-1.78-.88-2.06-.98-.28-.1-.48-.15-.68.15-.2.3-.78.98-.95 1.18-.18.2-.35.22-.65.07-.3-.15-1.27-.47-2.42-1.49-.89-.8-1.5-1.78-1.67-2.08-.18-.3-.02-.46.13-.61.14-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.38-.02-.53-.08-.15-.68-1.63-.93-2.24-.24-.58-.49-.5-.68-.51h-.58c-.2 0-.53.08-.8.38-.28.3-1.05 1.03-1.05 2.5s1.08 2.9 1.23 3.1c.15.2 2.11 3.22 5.1 4.5.71.31 1.27.5 1.7.63.72.23 1.37.2 1.88.12.57-.09 1.78-.73 2.03-1.43.25-.7.25-1.3.18-1.43-.07-.13-.27-.2-.57-.35Z" />
                </svg>
                <span>{t("Order via WhatsApp")}</span>
              </button>
            )}

            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
              {p.sku && (
                <>
                  <dt className="text-muted-foreground">{t("SKU")}</dt>
                  <dd className="font-medium">{p.sku}</dd>
                </>
              )}
            </dl>

            <div className="mt-6 rounded-2xl border border-border bg-surface p-4 text-sm text-muted-foreground">
              {t("Delivery times and shipping costs are shown at checkout. Read our")}{" "}
              <Link to="/shipping" className="font-medium text-foreground underline">
                {t("Shipping Policy")}
              </Link>{" "}
              {t("and")}{" "}
              <Link to="/refunds" className="font-medium text-foreground underline">
                {t("Refund Policy")}
              </Link>
              .
            </div>
          </div>
        </div>

        <div className="mt-14 grid gap-10 lg:grid-cols-2">
          {(p.description || p.features.length > 0) && (
            <section aria-labelledby="about-heading">
              <h2 id="about-heading" className="font-display text-xl font-bold">
                {t("About this product")}
              </h2>
              {descBlocks.length > 0 && (
                <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
                  {descBlocks.map((block, idx) => {
                    if (block.type === "heading") {
                      return (
                        <h3 key={idx} className="pt-2 font-display text-base font-bold text-foreground">
                          {block.text}
                        </h3>
                      );
                    }
                    if (block.type === "list") {
                      return (
                        <ul key={idx} className="list-disc space-y-1.5 ps-5">
                          {block.items.map((item, i) => (
                            <li key={i}>
                              {parseInlineBold(item).map((seg, j) =>
                                seg.bold ? (
                                  <strong key={j} className="font-semibold text-foreground">
                                    {seg.text}
                                  </strong>
                                ) : (
                                  <span key={j}>{seg.text}</span>
                                ),
                              )}
                            </li>
                          ))}
                        </ul>
                      );
                    }
                    return (
                      <p key={idx}>
                        {parseInlineBold(block.text).map((seg, j) =>
                          seg.bold ? (
                            <strong key={j} className="font-semibold text-foreground">
                              {seg.text}
                            </strong>
                          ) : (
                            <span key={j}>{seg.text}</span>
                          ),
                        )}
                      </p>
                    );
                  })}
                </div>
              )}
              {p.features.length > 0 && (
                <ul className="mt-4 space-y-2">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2 text-sm">
                      <Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {p.specs.length > 0 && (
            <section aria-labelledby="specs-heading">
              <h2 id="specs-heading" className="font-display text-xl font-bold">
                {t("Specifications")}
              </h2>
              <dl className="mt-3 divide-y divide-border rounded-2xl border border-border">
                {p.specs.map((s) => (
                  <div key={s.label} className="grid grid-cols-2 gap-4 px-4 py-3 text-sm">
                    <dt className="text-muted-foreground">{s.label}</dt>
                    <dd className="font-medium">{s.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>

        <section id="reviews" aria-labelledby="reviews-heading" className="mt-14">
          <h2 id="reviews-heading" className="font-display text-xl font-bold">
            {t("Customer reviews")}
          </h2>
          {reviews.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("No reviews yet.")}</p>
          ) : (
            <ul className="mt-4 grid gap-4 md:grid-cols-2">
              {reviews.map((r) => (
                <li key={r.id} className="rounded-2xl border border-border bg-card p-5">
                  <Stars value={r.rating} />
                  {r.title && <p className="mt-2 font-semibold">{r.title}</p>}
                  {r.body && (
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{r.body}</p>
                  )}
                  <p className="mt-3 text-xs text-muted-foreground">
                    {new Date(r.createdAt).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-US")}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        {related.length > 0 && (
          <section aria-labelledby="related-heading" className="mt-14">
            <h2 id="related-heading" className="font-display text-xl font-bold">
              {t("You may also like")}
            </h2>
            <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {related.map((r) => (
                <ProductCard key={r.id} product={r} />
              ))}
            </div>
          </section>
        )}
      </article>
    </SiteLayout>
  );
}
