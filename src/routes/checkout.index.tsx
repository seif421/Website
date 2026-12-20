import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { CodTrustStrip } from "@/components/site/cod-trust-strip";
import { SiteLayout } from "@/components/site/layout";
import { cartItemKey, useCart } from "@/hooks/use-cart";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { formatMoney } from "@/lib/store/format";
import { sendOrderConfirmation } from "@/lib/store/order-email";
import { stashOrderItemsForPixel, trackInitiateCheckout } from "@/lib/store/pixels";
import { useI18n } from "@/lib/i18n";
import { governorateLabel } from "@/lib/store/governorates";
import {
  MAX_ADDRESSES, fetchAddresses, saveAddress, sameAddress,
  type AddressInput, type SavedAddress,
} from "@/lib/store/addresses";

export const Route = createFileRoute("/checkout/")({
  // Anyone can check out. Signed-in customers also get saved addresses and see the order in their account.
  ssr: false,
  head: () => ({ meta: [{ title: "Checkout — Rivvo" }, { name: "robots", content: "noindex" }] }),
  component: CheckoutPage,
});

type Zone = { governorate: string; fee: number };
type Quote = {
  subtotal: number;
  shipping: number;
  total: number;
  shipping_known: boolean;
  discount?: number;
  coupon_code?: string | null;
};

const input =
  "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2.5 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20";

// These database functions are new, so the generated types do not list them yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpc = (supabase as any).rpc.bind(supabase) as (
  fn: string,
  args?: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

function CheckoutPage() {
  const { t } = useI18n();
  const cart = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [zones, setZones] = useState<Zone[]>([]);
  const [governorate, setGovernorate] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [voucherInput, setVoucherInput] = useState("");
  const [voucher, setVoucher] = useState<string | null>(null);
  const [voucherError, setVoucherError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  const [picked, setPicked] = useState<string>("new");
  const [saveIt, setSaveIt] = useState(true);
  const [prefill, setPrefill] = useState<AddressInput | null>(null);
  const trackedCheckout = useRef(false);

  useEffect(() => {
    if (trackedCheckout.current || !cart.ready || cart.items.length === 0) return;
    trackedCheckout.current = true;
    trackInitiateCheckout(
      cart.subtotal,
      cart.count,
      cart.items.map((i) => ({
        id: i.productId,
        name: i.name,
        price: i.price,
        variant: i.variantName ?? null,
        quantity: i.quantity,
      })),
    );
  }, [cart.ready, cart.items, cart.subtotal, cart.count]);

  useEffect(() => {
    if (user?.email) setEmail((e) => e || user.email!);
  }, [user]);

  // Saved addresses: fill in the default one so the customer does not retype it.
  useEffect(() => {
    if (!user) return;
    let live = true;
    fetchAddresses(user.id)
      .then((list) => {
        if (!live) return;
        setSaved(list);
        const first = list.find((a) => a.isDefault) ?? list[0];
        if (first) {
          setPicked(first.id);
          setPrefill(first);
          setGovernorate(first.governorate);
          setSaveIt(false);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [user]);

  const pickAddress = (id: string) => {
    setPicked(id);
    const a = saved.find((x) => x.id === id);
    if (a) {
      setPrefill(a);
      setGovernorate(a.governorate);
      setSaveIt(false);
    } else {
      setPrefill(null);
      setGovernorate("");
      setSaveIt(true);
    }
  };

  useEffect(() => {
    rpc("delivery_zones").then(({ data }) => {
      if (Array.isArray(data)) setZones(data as Zone[]);
    });
  }, []);

  const items = useMemo(() => {
    const byId = new Map<string, number>();
    for (const i of cart.items) byId.set(i.productId, (byId.get(i.productId) ?? 0) + i.quantity);
    return [...byId.entries()].map(([product_id, quantity]) => ({ product_id, quantity }));
  }, [cart.items]);

  const variantNote = useMemo(() => {
    const chosen = cart.items
      .filter((i) => i.variantName)
      .map((i) => `${i.name} (${i.variantName}) × ${i.quantity}`);
    return chosen.length ? `Selected options: ${chosen.join("; ")}` : "";
  }, [cart.items]);

  useEffect(() => {
    if (!cart.ready || items.length === 0) return;
    let cancelled = false;
    setQuoteError(null);
    rpc("quote_order_coupon_eg", {
      p_items: items,
      p_governorate: governorate || null,
      p_coupon: voucher,
    }).then(({ data, error: err }) => {
      if (cancelled) return;
      if (err && voucher) {
        // A bad voucher must never block the order: show why, drop it, and price the cart without it.
        setVoucherError(err.message);
        setVoucher(null);
      } else if (err) setQuoteError(err.message);
      else setQuote(data as Quote);
    });
    return () => {
      cancelled = true;
    };
  }, [cart.ready, items, governorate, voucher]);

  function applyVoucher() {
    const code = voucherInput.trim();
    if (!code) {
      setVoucherError(null);
      setVoucher(null);
      return;
    }
    setVoucherError(null);
    setVoucher(code);
  }

  function removeVoucher() {
    setVoucher(null);
    setVoucherInput("");
    setVoucherError(null);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim();
    if (get("website")) return; // hidden field that only bots fill in
    setBusy(true);
    setError(null);
    const { data, error: err } = await rpc("create_cod_order", {
      p_items: items,
      p_customer: {
        full_name: get("name"),
        phone: get("phone"),
        email: get("email"),
        governorate: get("governorate"),
        city: get("city"),
        line1: get("line1"),
        line2: get("line2"),
        notes: [variantNote, get("notes")].filter(Boolean).join("\n").slice(0, 400),
        coupon: voucher ?? "",
      },
    });
    if (err) {
      setError(err.message);
      setBusy(false);
      return;
    }
    const order = data as { order_number: string; total: number };
    stashOrderItemsForPixel(
      order.order_number,
      cart.items.map((i) => ({
        id: i.productId,
        name: i.name,
        price: i.price,
        variant: i.variantName ?? null,
        quantity: i.quantity,
      })),
    );
    cart.clear();
    // Remember the address for next time. A problem here must never affect the order.
    if (user && saveIt && saved.length < MAX_ADDRESSES) {
      const a: AddressInput = {
        label: saved.length === 0 ? t("Home") : "",
        fullName: get("name"),
        phone: get("phone"),
        governorate: get("governorate"),
        city: get("city"),
        line1: get("line1"),
        line2: get("line2"),
      };
      if (!saved.some((x) => sameAddress(x, a))) {
        await saveAddress(user.id, a, undefined, saved.length).catch(() => {});
      }
    }
    // The order is already saved, so an email problem must never block the customer: wait at most 6 seconds.
    const emailed = await Promise.race([
      sendOrderConfirmation({ data: { orderNumber: order.order_number } })
        .then((r) => r.sent)
        .catch(() => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 6000)),
    ]);
    navigate({
      to: "/checkout/success",
      search: { order: order.order_number, total: order.total, emailed },
    });
  }

  if (!cart.ready) {
    return (
      <SiteLayout>
        <p className="mx-auto max-w-5xl px-4 py-16 text-sm text-muted-foreground">{t("Loading…")}</p>
      </SiteLayout>
    );
  }

  if (cart.items.length === 0) {
    return (
      <SiteLayout>
        <section className="mx-auto max-w-xl px-4 py-24 text-center">
          <h1 className="font-display text-3xl font-bold">{t("Your cart is empty")}</h1>
          <Link
            to="/shop"
            className="mt-6 inline-flex h-11 items-center rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground"
          >
            {t("Continue shopping")}
          </Link>
        </section>
      </SiteLayout>
    );
  }

  return (
    <SiteLayout>
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{t("Checkout")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("Pay cash on delivery. We call you to confirm before we ship.")}
        </p>
        <CodTrustStrip compact className="mt-5" />
        <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_340px]">
          <form onSubmit={onSubmit} className="space-y-4">
            <h2 className="font-display text-lg font-bold">{t("Delivery details")}</h2>
            {saved.length > 0 && (
              <label className="block text-sm font-medium">
                {t("Deliver to")}
                <select value={picked} onChange={(e) => pickAddress(e.target.value)} className={input}>
                  {saved.map((a) => (
                    <option key={a.id} value={a.id}>
                      {(a.label || t("Address")) + " — " + a.line1 + ", " + a.city}
                    </option>
                  ))}
                  <option value="new">{t("Use a new address")}</option>
                </select>
              </label>
            )}
            <div key={picked} className="space-y-4">
            <label className="block text-sm font-medium">
              {t("Full name")}
              <input
                name="name"
                defaultValue={prefill?.fullName ?? ""}
                required
                minLength={3}
                maxLength={100}
                autoComplete="name"
                className={input}
              />
            </label>
            <label className="block text-sm font-medium">
              {t("Mobile number")}
              <input
                name="phone"
                defaultValue={prefill?.phone ?? ""}
                type="tel"
                required
                inputMode="tel"
                dir="ltr"
                placeholder="01012345678"
                autoComplete="tel"
                pattern="(\+?20|0)?1[0125][0-9]{8}"
                title={t("An Egyptian mobile number, for example 01012345678")}
                className={input}
              />
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                {t("We will call or message you on WhatsApp to confirm.")}
              </span>
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium">
                {t("Governorate")}
                <select
                  name="governorate"
                  required
                  value={governorate}
                  onChange={(e) => setGovernorate(e.target.value)}
                  className={input}
                >
                  <option value="" disabled>
                    {t("Choose…")}
                  </option>
                  {zones.map((z) => (
                    <option key={z.governorate} value={z.governorate}>
                      {governorateLabel(z.governorate)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">
                {t("City or area")}
                <input
                  name="city"
                  defaultValue={prefill?.city ?? ""}
                  required
                  minLength={2}
                  maxLength={80}
                  autoComplete="address-level2"
                  className={input}
                />
              </label>
            </div>
            <label className="block text-sm font-medium">
              {t("Street, building and apartment")}
              <input
                name="line1"
                defaultValue={prefill?.line1 ?? ""}
                required
                minLength={6}
                maxLength={150}
                autoComplete="address-line1"
                className={input}
              />
            </label>
            <label className="block text-sm font-medium">
              {t("Landmark")} <span className="font-normal text-muted-foreground">{t("(optional)")}</span>
              <input name="line2" defaultValue={prefill?.line2 ?? ""} maxLength={150} className={input} />
            </label>
            </div>
            <label className="block text-sm font-medium">
              {t("Email")}
              <input
                name="email"
                type="email"
                dir="ltr"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                className={input}
              />
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                {t("We email your order confirmation here.")}
              </span>
            </label>
            <label className="block text-sm font-medium">
              {t("Notes")} <span className="font-normal text-muted-foreground">{t("(optional)")}</span>
              <textarea name="notes" rows={2} maxLength={300} className={input} />
            </label>
            {user && saved.length < MAX_ADDRESSES && picked === "new" && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={saveIt} onChange={(e) => setSaveIt(e.target.checked)} className="size-4" />
                {t("Save this address for my next order")}
              </label>
            )}
            {/* Hidden field: real visitors never see or fill it in. */}
            <input
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="hidden"
            />
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || !quote || !governorate}
              className="h-12 w-full rounded-full bg-primary text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy
                ? t("Placing your order…")
                : quote && governorate
                  ? t("Place order · {total} cash on delivery", { total: formatMoney(quote.total) })
                  : t("Place order")}
            </button>
            <p className="text-xs text-muted-foreground">
              {t("By placing the order you agree to our")}{" "}
              <Link to="/terms" className="underline">
                {t("Terms")}
              </Link>
              ,{" "}
              <Link to="/refunds" className="underline">
                {t("Refund Policy")}
              </Link>{" "}
              {t("and")}{" "}
              <Link to="/privacy" className="underline">
                {t("Privacy Policy")}
              </Link>
              .
            </p>
          </form>

          <aside
            className="order-first h-fit rounded-2xl border border-border bg-card p-5 lg:order-last"
            aria-label={t("Order summary")}
          >
            <h2 className="font-display text-lg font-bold">{t("Order summary")}</h2>
            <ul className="mt-4 space-y-2 text-sm">
              {cart.items.map((i) => (
                <li key={cartItemKey(i)} className="flex justify-between gap-3">
                  <span className="text-muted-foreground">
                    {i.quantity} × {i.name}
                    {i.variantName ? ` (${i.variantName})` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 border-t border-border pt-4">
              <label className="block text-sm font-medium" htmlFor="voucher">
                {t("Voucher code")} <span className="font-normal text-muted-foreground">({t("optional")})</span>
              </label>
              {voucher && quote?.coupon_code ? (
                <div className="mt-2 flex items-center justify-between gap-3 rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm">
                  <span className="font-semibold" dir="ltr">
                    {quote.coupon_code}
                  </span>
                  <button type="button" onClick={removeVoucher} className="text-xs font-semibold underline">
                    {t("Remove")}
                  </button>
                </div>
              ) : (
                <div className="mt-2 flex gap-2">
                  <input
                    id="voucher"
                    dir="ltr"
                    value={voucherInput}
                    onChange={(e) => setVoucherInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        applyVoucher();
                      }
                    }}
                    autoComplete="off"
                    maxLength={40}
                    placeholder={t("Enter your code")}
                    className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm uppercase outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                  />
                  <button
                    type="button"
                    onClick={applyVoucher}
                    className="rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                  >
                    {t("Apply")}
                  </button>
                </div>
              )}
              {voucherError && (
                <p className="mt-2 text-xs text-destructive" role="alert">
                  {t(voucherError)}
                </p>
              )}
            </div>
            {quoteError ? (
              <p className="mt-4 text-sm text-destructive" role="alert">
                {quoteError}{" "}
                <Link to="/cart" className="underline">
                  {t("Back to cart")}
                </Link>
              </p>
            ) : quote ? (
              <dl className="mt-4 space-y-2 border-t border-border pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{t("Subtotal")}</dt>
                  <dd>{formatMoney(quote.subtotal)}</dd>
                </div>
                {(quote.discount ?? 0) > 0 && (
                  <div className="flex justify-between text-success">
                    <dt>{t("Voucher discount")}</dt>
                    <dd>-{formatMoney(quote.discount ?? 0)}</dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{t("Delivery")}</dt>
                  <dd>
                    {!quote.shipping_known
                      ? t("Choose governorate")
                      : quote.shipping === 0
                        ? t("Free")
                        : formatMoney(quote.shipping)}
                  </dd>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-base font-bold">
                  <dt>{t("Pay on delivery")}</dt>
                  <dd>{formatMoney(quote.total)}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">{t("Calculating…")}</p>
            )}
            <p className="mt-4 rounded-lg bg-surface px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              {t("Flat delivery fee per governorate — add more items without paying shipping twice.")}
            </p>
          </aside>
        </div>
      </section>
    </SiteLayout>
  );
}
