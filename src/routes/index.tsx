import { createFileRoute } from "@tanstack/react-router";
import { SiteLayout } from "@/components/site/layout";
import { Hero } from "@/components/site/hero";
import { Categories } from "@/components/site/categories";
import { ProductRow } from "@/components/site/product-row";
import { CuratedPicks } from "@/components/site/curated-picks";
import { WhyUs } from "@/components/site/why-us";
import { FAQ } from "@/components/site/faq";
import { fetchHomeRows } from "@/lib/store/queries";
import { useI18n } from "@/lib/i18n";
import { useSiteData } from "@/hooks/use-site-data";

const TITLE_EN = "Rivvo — Shop online in Egypt, pay on delivery";
const TITLE_AR = "ريفو — تسوّق أونلاين في مصر وادفع عند الاستلام";
const DESC_EN =
  "Shop online in Egypt. Pay cash on delivery, clear prices, honest delivery times and easy returns.";
const DESC_AR =
  "تسوّق أونلاين في مصر. الدفع كاش عند الاستلام، أسعار واضحة، مواعيد توصيل دقيقة واسترجاع سهل.";

const SITE_URL = (import.meta.env.VITE_SITE_URL || "https://rivvo-shop.vercel.app").replace(/\/+$/, "");

export const Route = createFileRoute("/")({
  loader: () => fetchHomeRows(),
  head: ({ match }) => {
    const ar = (match.context as { lang?: string } | undefined)?.lang !== "en";
    const title = ar ? TITLE_AR : TITLE_EN;
    const desc = ar ? DESC_AR : DESC_EN;
    return {
      meta: [
        { title },
        { name: "description", content: desc },
        { property: "og:title", content: title },
        { property: "og:description", content: desc },
        { property: "og:url", content: `${SITE_URL}/` },
      ],
      links: [{ rel: "canonical", href: `${SITE_URL}/` }],
    };
  },
  component: Index,
});

function Index() {
  const { t } = useI18n();
  const { bestSellers, newest, deals } = Route.useLoaderData();
  const { home } = useSiteData();
  const sec = home.sections;
  const empty = bestSellers.length === 0 && newest.length === 0;
  return (
    <SiteLayout>
      <Hero />
      <WhyUs />
      {empty ? (
        <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 lg:px-8">
          <div className="rounded-xl border border-dashed border-border bg-card p-10 text-center">
            <p className="font-display text-lg font-semibold">{t("New products are on the way.")}</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {t("We are stocking the shop. Please check back soon.")}
            </p>
          </div>
        </section>
      ) : (
        <>
          {sec.deals.show && <ProductRow title={sec.deals.title} products={deals} seeAll={{ deals: true }} tone="flash" />}
          <Categories />
          <CuratedPicks />
          {sec.bestSellers.show && <ProductRow title={sec.bestSellers.title} products={bestSellers} seeAll={{ sort: "rating" }} />}
          {sec.newArrivals.show && <ProductRow title={sec.newArrivals.title} products={newest} seeAll={{ sort: "newest" }} />}
        </>
      )}
      {empty && <Categories />}
      <FAQ />
    </SiteLayout>
  );
}
