import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { trackAddToCart } from "@/lib/store/pixels";

// A simple cart that lives in the visitor's browser (works without an account).
// Prices saved here are only for display: the real price is always re-checked on the server at checkout.

export type CartItem = {
  productId: string;
  slug: string;
  name: string;
  price: number;
  image: string | null;
  quantity: number;
  variantId?: string | null;
  variantName?: string | null;
};

export function cartItemKey(item: Pick<CartItem, "productId" | "variantId">): string {
  return item.variantId ? `${item.productId}::${item.variantId}` : item.productId;
}

type CartContextValue = {
  items: CartItem[];
  ready: boolean;
  count: number;
  subtotal: number;
  add: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
  setQuantity: (keyOrProductId: string, quantity: number) => void;
  remove: (keyOrProductId: string) => void;
  clear: () => void;
};

const STORAGE_KEY = "rivvo-cart-v1";
const MAX_PER_ITEM = 10;

const CartContext = createContext<CartContextValue | null>(null);

function clampQty(n: number) {
  return Math.min(MAX_PER_ITEM, Math.max(1, Math.floor(Number.isFinite(n) ? n : 1)));
}

function readStored(): CartItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (i): i is CartItem =>
          !!i &&
          typeof i.productId === "string" &&
          typeof i.slug === "string" &&
          typeof i.name === "string" &&
          typeof i.price === "number" &&
          typeof i.quantity === "number",
      )
      .map((i) => ({
        ...i,
        image: typeof i.image === "string" ? i.image : null,
        variantId: typeof i.variantId === "string" ? i.variantId : null,
        variantName: typeof i.variantName === "string" ? i.variantName : null,
        quantity: clampQty(i.quantity),
      }));
  } catch {
    return [];
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const [ready, setReady] = useState(false);

  // Load after the first render so the server and browser HTML match.
  useEffect(() => {
    setItems(readStored());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {
      /* storage blocked: the cart still works for this visit */
    }
  }, [items, ready]);

  const add = useCallback((item: Omit<CartItem, "quantity">, quantity = 1) => {
    const qty = clampQty(quantity);
    const key = cartItemKey(item);
    trackAddToCart(
      {
        id: item.productId,
        name: item.name,
        price: item.price,
        variant: item.variantName ?? null,
      },
      qty,
    );
    setItems((prev) => {
      const existing = prev.find((i) => cartItemKey(i) === key);
      if (existing) {
        return prev.map((i) =>
          cartItemKey(i) === key
            ? { ...i, ...item, quantity: clampQty(i.quantity + qty) }
            : i,
        );
      }
      return [...prev, { ...item, quantity: qty }];
    });
  }, []);

  const setQuantity = useCallback((keyOrProductId: string, quantity: number) => {
    setItems((prev) =>
      prev.map((i) =>
        cartItemKey(i) === keyOrProductId || i.productId === keyOrProductId
          ? { ...i, quantity: clampQty(quantity) }
          : i,
      ),
    );
  }, []);

  const remove = useCallback((keyOrProductId: string) => {
    setItems((prev) =>
      prev.filter((i) => cartItemKey(i) !== keyOrProductId && i.productId !== keyOrProductId),
    );
  }, []);

  const clear = useCallback(() => setItems([]), []);

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      ready,
      count: items.reduce((n, i) => n + i.quantity, 0),
      subtotal: items.reduce((n, i) => n + i.price * i.quantity, 0),
      add,
      setQuantity,
      remove,
      clear,
    }),
    [items, ready, add, setQuantity, remove, clear],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
