import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { CmsLink } from "./cms-link";
import { CategoryThumb } from "./categories";
import { topCategories, useSiteData } from "@/hooks/use-site-data";
import { useI18n } from "@/lib/i18n";
import { imageUrl } from "@/lib/store/format";
import defaultHero from "@/assets/hero-rivvo.webp";

export function Hero() {
  const { t } = useI18n();
  const data = useSiteData();
  const { hero, promos } = data.home;
  const cats = topCategories(data);
  const image = imageUrl(hero.image) ?? defaultHero;
  return (
    <section className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <div className={`grid gap-4 ${cats.length > 0 ? "lg:grid-cols-[220px_1fr_250px]" : "lg:grid-cols-[1fr_250px]"}`}>
        {cats.length > 0 && (
          <nav
            aria-label={t("Departments")}
            className="hidden max-h-[26rem] overflow-y-auto rounded-2xl border border-border bg-card p-2 lg:block"
          >
            <p className="px-3 pb-2 pt-2 font-display text-sm font-bold">{t("Departments")}</p>
            <ul>
              {cats.map((c) => (
                <li key={c.id}>
                  <Link
                    to="/shop"
                    search={{ category: c.slug }}
                    className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
                  >
                    <CategoryThumb c={c} className="size-6 shrink-0 rounded" />
                    <span className="flex-1 truncate">{c.name}</span>
                    <ChevronRight className="size-4 opacity-40 rtl:rotate-180" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        <CmsLink
          href={hero.link}
          ariaLabel={hero.alt}
          className="group relative block overflow-hidden rounded-2xl bg-[#2a1b6b]"
        >
          <h1 className="sr-only">{t("Rivvo, online store in Egypt")}</h1>
          <img
            src={image}
            alt={hero.alt}
            fetchPriority="high"
            className="aspect-video size-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
          />
        </CmsLink>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          {promos.slice(0, 2).map((p, i) => {
            const img = imageUrl(p.image);
            const accent =
              i === 0
                ? "border-brand/25 bg-gradient-to-br from-brand/12 via-card to-card hover:border-brand/60"
                : "border-primary/20 bg-gradient-to-br from-primary/10 via-card to-card hover:border-primary/50";
            return (
              <CmsLink
                key={i}
                href={p.link}
                className={`group relative flex min-h-[140px] flex-col justify-between overflow-hidden rounded-2xl border p-5 transition-all hover:shadow-soft ${
                  img ? "border-transparent text-white" : accent
                }`}
              >
                {img && (
                  <>
                    <img
                      src={img}
                      alt=""
                      loading="lazy"
                      className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <span className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
                  </>
                )}
                <div className="relative mt-auto">
                  <span className="flex items-center justify-between gap-2 font-display text-lg font-bold">
                    <span>{p.title}</span>
                    <ChevronRight className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5 rtl:rotate-180" aria-hidden />
                  </span>
                  <span className={`mt-1 block text-sm ${img ? "text-white/85" : "text-muted-foreground"}`}>
                    {p.text}
                  </span>
                </div>
              </CmsLink>
            );
          })}
        </div>
      </div>
    </section>
  );
}
