import { Banknote, PhoneCall, RotateCcw } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { SITE } from "@/lib/site-config";

type Props = {
  compact?: boolean;
  className?: string;
};

/** Honest Cash-on-Delivery reassurance strip for Cart and Checkout. */
export function CodTrustStrip({ compact = false, className = "" }: Props) {
  const { t } = useI18n();
  const items = [
    {
      Icon: Banknote,
      title: t("Cash on delivery"),
      body: t("Pay in cash only when your order arrives."),
    },
    {
      Icon: PhoneCall,
      title: t("Phone confirmation"),
      body: t("We call or message you on WhatsApp before shipping."),
    },
    {
      Icon: RotateCcw,
      title: t("{days}-day returns", { days: SITE.returnDays }),
      body: t("Easy returns on unused items in original packaging."),
    },
  ];

  return (
    <ul
      aria-label={t("Why shop with us")}
      className={`grid gap-3 rounded-2xl border border-border bg-surface sm:grid-cols-3 ${
        compact ? "p-3.5" : "p-4 sm:p-5"
      } ${className}`}
    >
      {items.map(({ Icon, title, body }) => (
        <li key={title} className="flex items-start gap-3">
          <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-brand/10 text-brand">
            <Icon className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{title}</p>
            <p className={`text-muted-foreground ${compact ? "text-xs leading-snug" : "mt-0.5 text-xs leading-relaxed"}`}>
              {body}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
