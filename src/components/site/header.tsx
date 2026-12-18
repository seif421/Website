import { Link, useNavigate } from "@tanstack/react-router";
import {
  Search,
  ShoppingBag,
  User,
  Menu,
  X,
  LayoutDashboard,
  Home,
  Heart,
  Languages,
} from "lucide-react";
import { MegaMenu } from "./mega-menu";
import { topCategories, useSiteData } from "@/hooks/use-site-data";
import { useEffect, useState } from "react";
import { AnnouncementBar } from "./announcement-bar";
import { Logo } from "./logo";
import { useAuth } from "@/hooks/use-auth";
import { useCart } from "@/hooks/use-cart";
import { useWishlist } from "@/hooks/use-wishlist";
import { useI18n } from "@/lib/i18n";

export function Header() {
  const { t, lang, setLang } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [searchCat, setSearchCat] = useState("");
  const { user, isStaff } = useAuth();
  const { count } = useCart();
  const wishlist = useWishlist();
  const site = useSiteData();
  const navigate = useNavigate();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    setOpen(false);
    navigate({ to: "/shop", search: { q: term.trim() || undefined, category: searchCat || undefined } });
  }

  return (
    <header className="sticky top-0 z-50">
      <AnnouncementBar />
      <div
        className={`border-b border-border bg-background transition-shadow ${
          scrolled ? "shadow-soft" : ""
        }`}
      >
        <div className="mx-auto flex h-[72px] max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8 lg:px-8">
          <div className="flex items-center gap-8">
            <Logo />
          </div>

          <div className="flex flex-1 items-center justify-end gap-1 sm:gap-2">
            <form
              role="search"
              onSubmit={submitSearch}
              className="me-2 hidden max-w-3xl flex-1 md:block"
            >
              <div className="flex h-11 overflow-hidden rounded-lg border-2 border-brand bg-background">
                <select
                  aria-label={t("Search in category")}
                  value={searchCat}
                  onChange={(e) => setSearchCat(e.target.value)}
                  className="hidden max-w-[10rem] shrink-0 cursor-pointer truncate border-e border-border bg-surface px-3 text-sm text-foreground outline-none lg:block"
                >
                  <option value="">{t("All categories")}</option>
                  {topCategories(site).map((c) => (
                    <option key={c.id} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="search"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  placeholder={site.general.searchPlaceholder}
                  className="min-w-0 flex-1 bg-transparent px-4 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                  aria-label={t("Search products")}
                />
                <button
                  type="submit"
                  aria-label={t("Search")}
                  className="grid w-14 shrink-0 place-items-center bg-brand text-brand-foreground transition-colors hover:bg-brand/90"
                >
                  <Search className="size-5" aria-hidden />
                </button>
              </div>
            </form>

            <button
              type="button"
              onClick={() => setLang(lang === "en" ? "ar" : "en")}
              aria-label={lang === "en" ? "Switch language to Arabic" : "Switch language to English"}
              title={lang === "en" ? "العربية" : "English"}
              className="ms-1 inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-border px-3 text-xs font-bold text-foreground transition-colors hover:border-brand hover:bg-surface"
            >
              <Languages className="size-3.5" aria-hidden />
              <span>{lang === "en" ? "عربي" : "EN"}</span>
            </button>

            {isStaff && (
              <IconLink to="/admin" label={t("Admin")} text={t("Admin")}>
                <LayoutDashboard className="size-5" />
              </IconLink>
            )}
            <IconLink to={user ? "/account" : "/auth"} label={user ? t("Account") : t("Sign in")} text={user ? t("Account") : t("Sign in")}>
              <User className="size-5" />
            </IconLink>
            <IconLink to="/wishlist" label={t("Wishlist")} text={t("Wishlist")} badge={wishlist.count}>
              <Heart className="size-5" />
            </IconLink>
            <IconLink
              to="/cart"
              label={count > 0 ? (count === 1 ? t("Cart, 1 item") : t("Cart, {n} items", { n: count })) : t("Cart")}
              badge={count}
              text={t("Cart")}
            >
              <ShoppingBag className="size-5" />
            </IconLink>

            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-label={open ? t("Close menu") : t("Open menu")}
              aria-expanded={open}
              className="ms-1 grid size-10 place-items-center rounded-full text-foreground transition-colors hover:bg-surface lg:hidden"
            >
              {open ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
          </div>
        </div>

        <div className="border-t border-border/60 px-4 py-2 md:hidden">
          <form role="search" onSubmit={submitSearch}>
            <div className="flex h-10 overflow-hidden rounded-lg border border-input bg-surface focus-within:border-brand focus-within:bg-background">
              <input
                type="search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder={site.general.searchPlaceholder}
                className="min-w-0 flex-1 bg-transparent px-3.5 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                aria-label={t("Search products")}
              />
              <button
                type="submit"
                aria-label={t("Search")}
                className="grid w-11 shrink-0 place-items-center bg-brand text-brand-foreground"
              >
                <Search className="size-4" aria-hidden />
              </button>
            </div>
          </form>
        </div>

        <div className="hidden bg-primary text-primary-foreground lg:block">
          <div className="mx-auto flex h-12 max-w-7xl items-center gap-6 px-4 sm:px-6 lg:px-8">
            <MegaMenu />
            <nav aria-label={t("Primary")} className="flex items-center gap-6">
              <Link
                to="/"
                activeOptions={{ exact: true }}
                activeProps={{ className: "text-primary-foreground" }}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary-foreground/75 transition-colors hover:text-primary-foreground"
              >
                <Home className="size-4" aria-hidden /> {t("Home")}
              </Link>
              <Link
                to="/shop"
                search={{}}
                className="text-sm font-medium text-primary-foreground/75 transition-colors hover:text-primary-foreground"
              >
                {t("Shop")}
              </Link>
              <Link to="/about" className="text-sm font-medium text-primary-foreground/75 transition-colors hover:text-primary-foreground">
                {t("About")}
              </Link>
              <Link to="/contact" className="text-sm font-medium text-primary-foreground/75 transition-colors hover:text-primary-foreground">
                {t("Contact")}
              </Link>
            </nav>
          </div>
        </div>

        {open && (
          <div className="border-t border-border/60 bg-background lg:hidden">
            <nav aria-label={t("Mobile")} className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
              <form role="search" onSubmit={submitSearch} className="mb-3 md:hidden">
                <input
                  type="search"
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  placeholder={site.general.searchPlaceholder}
                  className="h-10 w-full rounded-full border border-input bg-surface px-4 text-sm text-foreground outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                  aria-label={t("Search products")}
                />
              </form>
              <ul className="flex flex-col gap-1">
                <li>
                  <Link
                    to="/"
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface"
                  >
                    <Home className="size-4" aria-hidden /> {t("Home")}
                  </Link>
                </li>
                <li>
                  <Link
                    to="/shop"
                    search={{}}
                    onClick={() => setOpen(false)}
                    className="block rounded-lg px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface"
                  >
                    {t("Shop")}
                  </Link>
                </li>
                {(["about", "contact"] as const).map((p) => (
                  <li key={p}>
                    <Link
                      to={`/${p}`}
                      onClick={() => setOpen(false)}
                      className="block rounded-lg px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-surface"
                    >
                      {p === "about" ? t("About") : t("Contact")}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        )}
      </div>
    </header>
  );
}

function IconLink({
  to,
  label,
  badge,
  text,
  children,
}: {
  to: string;
  label: string;
  badge?: number;
  text?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      to={to}
      aria-label={label}
      className="relative flex flex-col items-center justify-center gap-0.5 rounded-lg px-2.5 py-1.5 text-foreground transition-colors hover:bg-surface"
    >
      <span className="relative">
        {children}
        {typeof badge === "number" && badge > 0 && (
          <span className="absolute -end-2 -top-1.5 grid min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-semibold leading-4 text-brand-foreground">
            {badge > 99 ? "99+" : badge}
          </span>
        )}
      </span>
      {text && <span className="hidden text-[11px] font-medium text-muted-foreground xl:block">{text}</span>}
    </Link>
  );
}
