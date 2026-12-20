// Lightweight, SSR-safe ecommerce event dispatcher for GA4 (gtag), Meta Pixel (fbq), and TikTok Pixel (ttq).
// All calls are no-ops on SSR, on /admin routes, or when a pixel is not configured.

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
    ttq?: {
      page?: () => void;
      track?: (event: string, payload?: Record<string, unknown>) => void;
    };
  }
}

export type PixelProduct = {
  id: string;
  name: string;
  price: number;
  category?: string | null;
  variant?: string | null;
  quantity?: number;
};

export type PurchasePayload = {
  orderNumber: string;
  total: number;
  items?: PixelProduct[];
};

const PENDING_ORDER_ITEMS_KEY = "rivvo-last-order-items";

function isTrackableBrowser(): boolean {
  if (typeof window === "undefined") return false;
  if (/^\/(admin|setup-admin)/.test(window.location.pathname)) return false;
  return true;
}

function safeCall(fn: () => void) {
  try {
    fn();
  } catch {
    /* analytics must never break shopping flows */
  }
}

/** Fires SPA route pageviews for configured pixels (call on client route changes after initial mount). */
export function trackPixelPageView(path: string) {
  if (!isTrackableBrowser()) return;
  if (/^\/(admin|setup-admin)/.test(path)) return;
  safeCall(() => {
    window.fbq?.("track", "PageView");
  });
  safeCall(() => {
    window.ttq?.page?.();
  });
}

export function trackViewContent(product: {
  id: string;
  name: string;
  price: number;
  category?: string | null;
}) {
  if (!isTrackableBrowser()) return;
  const value = Number(product.price) || 0;

  safeCall(() => {
    window.gtag?.("event", "view_item", {
      currency: "EGP",
      value,
      items: [
        {
          item_id: product.id,
          item_name: product.name,
          item_category: product.category ?? undefined,
          price: value,
        },
      ],
    });
  });

  safeCall(() => {
    window.fbq?.("track", "ViewContent", {
      content_ids: [product.id],
      content_name: product.name,
      content_type: "product",
      ...(product.category ? { content_category: product.category } : {}),
      value,
      currency: "EGP",
    });
  });

  safeCall(() => {
    window.ttq?.track?.("ViewContent", {
      content_id: product.id,
      content_name: product.name,
      content_type: "product",
      value,
      currency: "EGP",
    });
  });
}

export function trackAddToCart(
  product: {
    id: string;
    name: string;
    price: number;
    category?: string | null;
    variant?: string | null;
  },
  qty = 1,
) {
  if (!isTrackableBrowser()) return;
  const quantity = Math.max(1, Math.floor(qty));
  const unitPrice = Number(product.price) || 0;
  const value = Math.round(unitPrice * quantity * 100) / 100;

  safeCall(() => {
    window.gtag?.("event", "add_to_cart", {
      currency: "EGP",
      value,
      items: [
        {
          item_id: product.id,
          item_name: product.name,
          item_category: product.category ?? undefined,
          item_variant: product.variant ?? undefined,
          price: unitPrice,
          quantity,
        },
      ],
    });
  });

  safeCall(() => {
    window.fbq?.("track", "AddToCart", {
      content_ids: [product.id],
      content_name: product.name,
      content_type: "product",
      value,
      currency: "EGP",
      num_items: quantity,
    });
  });

  safeCall(() => {
    window.ttq?.track?.("AddToCart", {
      content_id: product.id,
      content_name: product.name,
      content_type: "product",
      quantity,
      price: unitPrice,
      value,
      currency: "EGP",
    });
  });
}

export function trackInitiateCheckout(
  subtotal: number,
  itemCount: number,
  items: PixelProduct[] = [],
) {
  if (!isTrackableBrowser()) return;
  const value = Number(subtotal) || 0;
  const numItems = Math.max(0, Math.floor(itemCount));
  const contentIds = items.map((i) => i.id);

  safeCall(() => {
    window.gtag?.("event", "begin_checkout", {
      currency: "EGP",
      value,
      items: items.map((i) => ({
        item_id: i.id,
        item_name: i.name,
        item_variant: i.variant ?? undefined,
        price: i.price,
        quantity: i.quantity ?? 1,
      })),
    });
  });

  safeCall(() => {
    window.fbq?.("track", "InitiateCheckout", {
      ...(contentIds.length ? { content_ids: contentIds, content_type: "product" } : {}),
      value,
      currency: "EGP",
      num_items: numItems,
    });
  });

  safeCall(() => {
    window.ttq?.track?.("InitiateCheckout", {
      value,
      currency: "EGP",
      quantity: numItems,
      ...(items.length
        ? {
            contents: items.map((i) => ({
              content_id: i.id,
              content_name: i.name,
              content_type: "product",
              quantity: i.quantity ?? 1,
              price: i.price,
            })),
          }
        : {}),
    });
  });
}

/** Saves ordered items right before cart.clear() so /checkout/success can enrich the Purchase event. */
export function stashOrderItemsForPixel(orderNumber: string, items: PixelProduct[]) {
  if (typeof window === "undefined" || !orderNumber) return;
  safeCall(() => {
    sessionStorage.setItem(PENDING_ORDER_ITEMS_KEY, JSON.stringify({ orderNumber, items }));
  });
}

export function readStashedOrderItems(orderNumber: string): PixelProduct[] {
  if (typeof window === "undefined" || !orderNumber) return [];
  try {
    const raw = sessionStorage.getItem(PENDING_ORDER_ITEMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { orderNumber?: string; items?: PixelProduct[] };
    return parsed.orderNumber === orderNumber && Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

export function trackPurchase({ orderNumber, total, items = [] }: PurchasePayload) {
  if (!isTrackableBrowser() || !orderNumber) return;

  // Deduplicate per orderNumber in sessionStorage so refreshes never double-count conversions.
  const dedupeKey = `rivvo-purchase-tracked:${orderNumber}`;
  try {
    if (sessionStorage.getItem(dedupeKey) === "1") return;
    sessionStorage.setItem(dedupeKey, "1");
  } catch {
    /* proceed if storage is blocked */
  }

  const value = Number(total) || 0;
  const resolvedItems = items.length > 0 ? items : readStashedOrderItems(orderNumber);
  const contentIds = resolvedItems.map((i) => i.id);
  const numItems = resolvedItems.reduce((sum, i) => sum + (i.quantity ?? 1), 0);

  safeCall(() => {
    window.gtag?.("event", "purchase", {
      transaction_id: orderNumber,
      currency: "EGP",
      value,
      items: resolvedItems.map((i) => ({
        item_id: i.id,
        item_name: i.name,
        item_variant: i.variant ?? undefined,
        price: i.price,
        quantity: i.quantity ?? 1,
      })),
    });
  });

  safeCall(() => {
    window.fbq?.(
      "track",
      "Purchase",
      {
        ...(contentIds.length ? { content_ids: contentIds, content_type: "product" } : {}),
        ...(numItems > 0 ? { num_items: numItems } : {}),
        value,
        currency: "EGP",
      },
      { eventID: orderNumber },
    );
  });

  safeCall(() => {
    window.ttq?.track?.("CompletePayment", {
      order_id: orderNumber,
      value,
      currency: "EGP",
      ...(resolvedItems.length
        ? {
            contents: resolvedItems.map((i) => ({
              content_id: i.id,
              content_name: i.name,
              content_type: "product",
              quantity: i.quantity ?? 1,
              price: i.price,
            })),
          }
        : {}),
    });
  });
}
