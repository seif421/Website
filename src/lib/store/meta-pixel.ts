// Meta (Facebook / Instagram) Pixel helpers.
// Pixel ID is a public storefront identifier; VITE_META_PIXEL_ID can override it if needed.

const DEFAULT_META_PIXEL_ID = "1223397523583360";

export const META_PIXEL_ID = /^\d{10,20}$/.test(import.meta.env.VITE_META_PIXEL_ID ?? "")
  ? (import.meta.env.VITE_META_PIXEL_ID as string)
  : DEFAULT_META_PIXEL_ID;

type FbqFn = (
  command: "init" | "track" | "trackCustom",
  eventOrId: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string },
) => void;

declare global {
  interface Window {
    fbq?: FbqFn;
    __rivvoPixelInitPath?: string;
  }
}

export function isAdminPath(pathname: string): boolean {
  return /^\/(admin|setup-admin)(\/|$)/.test(pathname);
}

function track(
  eventName: string,
  params?: Record<string, unknown>,
  options?: { eventID?: string },
) {
  if (typeof window === "undefined") return;
  if (isAdminPath(window.location.pathname)) return;
  if (typeof window.fbq !== "function") return;
  try {
    if (options) {
      window.fbq("track", eventName, params ?? {}, options);
    } else if (params) {
      window.fbq("track", eventName, params);
    } else {
      window.fbq("track", eventName);
    }
  } catch {
    /* ad blocker or restricted browser: never affect the store */
  }
}

let lastTrackedPath = "";

export function trackMetaPageView(pathname: string) {
  if (typeof window === "undefined" || isAdminPath(pathname)) return;
  // The inline script in <head> already fired PageView for the initial landing URL.
  if (window.__rivvoPixelInitPath === pathname) {
    window.__rivvoPixelInitPath = undefined;
    lastTrackedPath = pathname;
    return;
  }
  if (pathname === lastTrackedPath) return;
  lastTrackedPath = pathname;
  track("PageView");
}

export function trackMetaViewContent(product: {
  id: string;
  name: string;
  category?: string | null;
  price: number;
}) {
  track("ViewContent", {
    content_ids: [product.id],
    content_type: "product",
    content_name: product.name,
    ...(product.category ? { content_category: product.category } : {}),
    value: Number(product.price.toFixed(2)),
    currency: "EGP",
  });
}

export function trackMetaAddToCart(item: {
  id: string;
  name: string;
  price: number;
  quantity: number;
}) {
  track("AddToCart", {
    content_ids: [item.id],
    content_type: "product",
    content_name: item.name,
    value: Number((item.price * item.quantity).toFixed(2)),
    currency: "EGP",
    num_items: item.quantity,
  });
}

export function trackMetaInitiateCheckout(input: {
  items: Array<{ productId: string; quantity: number }>;
  value: number;
}) {
  const numItems = input.items.reduce((sum, i) => sum + i.quantity, 0);
  track("InitiateCheckout", {
    content_ids: [...new Set(input.items.map((i) => i.productId))],
    content_type: "product",
    num_items: numItems,
    value: Number(input.value.toFixed(2)),
    currency: "EGP",
  });
}

export function trackMetaPurchase(input: {
  orderNumber: string;
  items: Array<{ productId: string; quantity: number }>;
  value: number;
}) {
  const numItems = input.items.reduce((sum, i) => sum + i.quantity, 0);
  track(
    "Purchase",
    {
      content_ids: [...new Set(input.items.map((i) => i.productId))],
      content_type: "product",
      num_items: numItems,
      value: Number(input.value.toFixed(2)),
      currency: "EGP",
    },
    input.orderNumber ? { eventID: input.orderNumber } : undefined,
  );
}

export function trackMetaContact(input?: { contentName?: string; value?: number }) {
  track("Contact", {
    ...(input?.contentName ? { content_name: input.contentName } : {}),
    ...(typeof input?.value === "number"
      ? { value: Number(input.value.toFixed(2)), currency: "EGP" }
      : {}),
  });
}
