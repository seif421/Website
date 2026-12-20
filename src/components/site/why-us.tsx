import { RotateCcw, PhoneCall, Truck, Headphones, ShieldCheck, Gift, Star, Heart, Clock, Eye } from "lucide-react";
import { useSiteData } from "@/hooks/use-site-data";
import { useI18n } from "@/lib/i18n";

export const WHY_ICONS = {
  truck: Truck,
  rotate: RotateCcw,
  phone: PhoneCall,
  headphones: Headphones,
  shield: ShieldCheck,
  gift: Gift,
  star: Star,
  heart: Heart,
  clock: Clock,
  eye: Eye,
} as const;

export function WhyUs() {
  const { t } = useI18n();
  const { home } = useSiteData();
  if (!home.sections.whyUs.show || home.whyUs.length === 0) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6 lg:px-8" aria-label={home.sections.whyUs.title}>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand/20 bg-brand/8 px-5 py-3">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand text-brand-foreground">
              <Eye className="size-4" aria-hidden />
            </span>
            <span>{t("Open & inspect before paying")}</span>
          </div>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {t("Check your order in front of the courier — pay cash only when you are 100% happy.")}
          </p>
        </div>
        <ul className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
          {home.whyUs.map(({ icon, title, body }, i) => {
            const Icon = WHY_ICONS[icon as keyof typeof WHY_ICONS] ?? Star;
            return (
              <li key={i} className="flex items-start gap-3">
                <Icon className="mt-0.5 size-6 shrink-0 text-brand" aria-hidden />
                <div>
                  <p className="text-sm font-semibold">{title}</p>
                  <p className="text-sm text-muted-foreground">{body}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
