import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { trackPageView } from "@/lib/store/track";
import { META_PIXEL_ID, trackMetaPageView } from "@/lib/store/meta-pixel";
import { CartProvider } from "@/hooks/use-cart";
import { WishlistProvider } from "@/hooks/use-wishlist";
import { defaultSiteData, fetchSiteData, type SiteData } from "@/lib/store/content";
import { imageUrl } from "@/lib/store/format";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { getLang } from "@/lib/i18n/lang";
import { fillArabic } from "@/lib/store/arabic";

function NotFoundComponent() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">{t("Page not found")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("The page you're looking for doesn't exist or has been moved.")}
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t("Go home")}
          </Link>
        </div>
      </div>
    </div>
  );
}

// After a website update, a tab that was already open can ask for old files that no longer exist.
// Reloading once fetches the new version, so the visitor never sees the error page for that.
const STALE_FILE_ERROR =
  /dynamically imported module|importing a module script|loading chunk|loading css chunk|failed to fetch/i;

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const message = error instanceof Error ? error.message : String(error ?? "");
  useEffect(() => {
    if (!STALE_FILE_ERROR.test(message)) return;
    try {
      if (sessionStorage.getItem("rivvo_reloaded") === "1") return;
      sessionStorage.setItem("rivvo_reloaded", "1");
    } catch {
      return;
    }
    window.location.reload();
  }, [message]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        {message ? (
          <p className="mt-3 break-words rounded-md bg-muted px-3 py-2 text-left text-xs text-muted-foreground">
            {message.slice(0, 300)}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

const GA_ID = /^G-[A-Z0-9]{6,14}$/.test(import.meta.env.VITE_GA_MEASUREMENT_ID ?? "")
  ? (import.meta.env.VITE_GA_MEASUREMENT_ID as string)
  : "";
// Google AdSense. Off until VITE_ADSENSE_CLIENT is set. Google checks for this exact tag when it reviews the site.
const ADSENSE_ID = /^ca-pub-\d{10,20}$/.test(import.meta.env.VITE_ADSENSE_CLIENT ?? "")
  ? (import.meta.env.VITE_ADSENSE_CLIENT as string)
  : "";
// Public address used in the "site name" data Google reads. Set VITE_SITE_URL when a custom domain is connected.
const SITE_URL = (import.meta.env.VITE_SITE_URL || "https://rivvo-shop.vercel.app").replace(/\/+$/, "");
const GOOGLE_VERIFICATION = (import.meta.env.VITE_GOOGLE_SITE_VERIFICATION ?? "").replace(/[^A-Za-z0-9_-]/g, "");

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async () => ({ lang: await getLang() }),
  loader: () => fetchSiteData(),
  staleTime: 30_000,
  head: ({ loaderData }) => {
    const brand = (loaderData as SiteData | undefined)?.brand ?? defaultSiteData().brand;
    const og = imageUrl(brand.ogImage);
    const icon = imageUrl(brand.favicon);
    const logo = imageUrl(brand.logo);
    // Tells Google the site is called "Rivvo" (not "Vercel") and which logo to use.
    const identity = JSON.stringify([
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: brand.name,
        alternateName: [`${brand.name} Egypt`, `${brand.name} Shop`, "ريفو"],
        url: `${SITE_URL}/`,
        inLanguage: ["en", "ar"],
        potentialAction: {
          "@type": "SearchAction",
          target: `${SITE_URL}/shop?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: brand.name,
        url: `${SITE_URL}/`,
        ...(logo || icon ? { logo: logo ?? icon } : {}),
        sameAs: [brand.instagram, brand.facebook, brand.x].filter(Boolean),
      },
    ]).replace(/</g, "\\u003c");
    return {
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { title: brand.seoTitle },
        { name: "description", content: brand.seoDescription },
        { name: "author", content: brand.name },
        { property: "og:title", content: brand.seoTitle },
        { property: "og:description", content: brand.seoDescription },
        { property: "og:type", content: "website" },
        { property: "og:site_name", content: brand.name },
        ...(og ? [{ property: "og:image", content: og }] : []),
        { name: "twitter:card", content: og ? "summary_large_image" : "summary" },
        { name: "twitter:title", content: brand.seoTitle },
        { name: "twitter:description", content: brand.seoDescription },
        // Proves to Google Search Console that this site is yours (set in Vercel, see docs/SETUP.md).
        ...(GOOGLE_VERIFICATION
          ? [{ name: "google-site-verification", content: GOOGLE_VERIFICATION }]
          : []),
      ],
      // Google Analytics 4. Off until VITE_GA_MEASUREMENT_ID is set. Admin pages are never counted.
      scripts: [
        { type: "application/ld+json", children: identity },
        ...(ADSENSE_ID
          ? [
              {
                src: `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_ID}`,
                async: true,
                crossOrigin: "anonymous" as const,
              },
            ]
          : []),
        ...(GA_ID
        ? [
            { src: `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`, async: true },
            {
              children: `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());if(!/^\\/(admin|setup-admin)/.test(location.pathname)){gtag('config','${GA_ID}')}`,
            },
          ]
        : []),
        ...(META_PIXEL_ID
          ? [
              {
                children: `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${META_PIXEL_ID}');if(!/^\\/(admin|setup-admin)/.test(location.pathname)){fbq('track','PageView');window.__rivvoPixelInitPath=location.pathname;}`,
              },
            ]
          : []),
      ],
      links: [
        { rel: "stylesheet", href: appCss },
        ...(icon ? [{ rel: "icon", href: icon }, { rel: "apple-touch-icon", href: icon }] : []),
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" as const },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap",
        },
      ],
    };
  },
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const { lang: chosen } = Route.useRouteContext();
  const inAdmin = useRouterState({
    select: (s) =>
      s.location.pathname.startsWith("/admin") || s.location.pathname.startsWith("/setup-admin"),
  });
  const lang = inAdmin ? "en" : (chosen ?? "ar");
  return (
    <html lang={lang} dir={lang === "ar" ? "rtl" : "ltr"}>
      <head>
        <HeadContent />
      </head>
      <body>
        {META_PIXEL_ID && !inAdmin && (
          <noscript>
            <img
              height="1"
              width="1"
              style={{ display: "none" }}
              src={`https://www.facebook.com/tr?id=${META_PIXEL_ID}&ev=PageView&noscript=1`}
              alt=""
            />
          </noscript>
        )}
        {children}
        <Scripts />
      </body>
    </html>
  );
}

// Counts shop visits for the admin Analytics. Admin pages and staff browsing the shop are not counted.
function PageTracker() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { loading, isStaff } = useAuth();
  useEffect(() => {
    if (loading || isStaff || pathname.startsWith("/admin") || pathname.startsWith("/setup-admin")) return;
    trackPageView(pathname);
    trackMetaPageView(pathname);
  }, [pathname, loading, isStaff]);
  return null;
}

// Translates new or edited products and categories into Arabic in the background.
// Visitors in Arabic trigger one pass; the admin keeps going until everything is done.
function ArabicFiller({ lang }: { lang: string }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const inAdmin = pathname.startsWith("/admin") || pathname.startsWith("/setup-admin");
  useEffect(() => {
    if (!inAdmin && lang !== "ar") return;
    let stop = false;
    (async () => {
      for (let i = 0; i < (inAdmin ? 40 : 1) && !stop; i++) {
        try {
          const r = await fillArabic();
          if (r.done === 0 && r.left === 0) return;
        } catch {
          return;
        }
        await new Promise((res) => setTimeout(res, 16000));
      }
    })();
    return () => {
      stop = true;
    };
  }, [inAdmin, lang]);
  return null;
}

function RootComponent() {
  const { queryClient, lang } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider initial={lang}>
      <AuthProvider>
        <CartProvider>
          <WishlistProvider>
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <Outlet />
          <PageTracker />
          <ArabicFiller lang={lang} />
          <Toaster richColors position="bottom-left" />
          </WishlistProvider>
        </CartProvider>
      </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
