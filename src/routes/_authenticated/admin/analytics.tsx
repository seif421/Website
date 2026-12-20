import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PageShell } from "@/components/admin/page-shell";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { money } from "@/lib/admin/formatters";
import { toast } from "sonner";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Legend,
} from "recharts";

export const Route = createFileRoute("/_authenticated/admin/analytics")({
  component: AnalyticsPage,
});

type Named = { name: string; value: number };
type A = {
  days: number;
  visitors: number;
  page_views: number;
  orders: number;
  sales: number;
  daily_sales: { d: string; sales: number; orders: number }[];
  weekly_sales: { w: string; sales: number }[];
  monthly_revenue: { m: string; revenue: number }[];
  traffic_sources: Named[];
  devices: Named[];
  top_categories: { n: string; v: number }[];
  top_products: { n: string; v: number }[];
  customer_growth: { m: string; new: number; returning: number }[];
  governorates: { n: string; orders: number; v: number }[];
};

// Bright, clearly different colours so every slice and line can be told apart.
const PALETTE = ["#2563eb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16"];
const SOURCE_LABEL: Record<string, string> = {
  Direct: "Direct",
  Organic: "Search engines",
  Social: "Social media",
  Paid: "Paid ads",
  Referral: "Other websites",
};
const PERIODS = [7, 30, 90] as const;
const EXCLUDED_STATUSES = new Set(["cancelled", "refunded", "returned", "failed_payment"]);
const DELIVERED_STATUSES = new Set(["delivered", "completed"]);

type PeriodOrder = {
  status: string;
  subtotal: number | null;
  discount: number | null;
  shipping: number | null;
  total: number | null;
};

type RevenueBreakdown = {
  activeOrders: number;
  activeNetRevenue: number;
  deliveredOrders: number;
  deliveredNetRevenue: number;
  deliveredTotal: number;
  pipelineOrders: number;
  pipelineTotal: number;
  discountsGiven: number;
  excludedOrders: number;
  excludedTotal: number;
  returnedOrders: number;
};

function summarizePeriod(rows: PeriodOrder[]): RevenueBreakdown {
  const b: RevenueBreakdown = {
    activeOrders: 0,
    activeNetRevenue: 0,
    deliveredOrders: 0,
    deliveredNetRevenue: 0,
    deliveredTotal: 0,
    pipelineOrders: 0,
    pipelineTotal: 0,
    discountsGiven: 0,
    excludedOrders: 0,
    excludedTotal: 0,
    returnedOrders: 0,
  };
  for (const r of rows) {
    const status = String(r.status ?? "");
    const total = Number(r.total ?? 0);
    const subtotal = Number(r.subtotal ?? 0);
    const discount = Math.max(0, Number(r.discount ?? 0));
    const netProducts = Math.max(0, subtotal - discount);

    if (EXCLUDED_STATUSES.has(status)) {
      b.excludedOrders++;
      b.excludedTotal += total;
      if (status === "returned") b.returnedOrders++;
      continue;
    }

    b.activeOrders++;
    b.activeNetRevenue += netProducts;
    b.discountsGiven += discount;
    if (DELIVERED_STATUSES.has(status)) {
      b.deliveredOrders++;
      b.deliveredTotal += total;
      b.deliveredNetRevenue += netProducts;
    } else {
      b.pipelineOrders++;
      b.pipelineTotal += total;
    }
  }
  return b;
}

function AnalyticsPage() {
  const [days, setDays] = useState<number>(30);
  const [a, setA] = useState<A | null>(null);
  const [rev, setRev] = useState<RevenueBreakdown | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      // This database function is new, so the generated types do not list it yet.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
      const [{ data, error }, { data: periodOrders }] = await Promise.all([
        db.rpc("admin_analytics", { p_days: days }),
        db
          .from("orders")
          .select("status,subtotal,discount,shipping,total")
          .is("archived_at", null)
          .is("deleted_at", null)
          .gte("created_at", sinceIso)
          .limit(5000),
      ]);
      if (!live) return;
      if (error) return toast.error(error.message);
      setA(data as A);
      if (Array.isArray(periodOrders)) setRev(summarizePeriod(periodOrders as PeriodOrder[]));
    })();
    return () => {
      live = false;
    };
  }, [days]);

  const sources = (a?.traffic_sources ?? []).map((s) => ({
    ...s,
    name: SOURCE_LABEL[s.name] ?? s.name,
  }));
  const activeOrders = rev ? rev.activeOrders : (a?.orders ?? 0);
  const conversion = a && a.visitors > 0 ? (activeOrders / a.visitors) * 100 : null;
  const rtoBase = (rev?.deliveredOrders ?? 0) + (rev?.returnedOrders ?? 0);
  const rtoPct = rtoBase > 0 ? ((rev?.returnedOrders ?? 0) / rtoBase) * 100 : null;

  return (
    <PageShell
      title="Analytics"
      description="Live numbers from your orders and shop visits. Cancelled, returned, refunded, and failed orders are excluded from all revenue totals."
      actions={
        <div className="flex gap-1 rounded-lg bg-muted p-1">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setDays(p)}
              className={`rounded-md px-3 py-1 text-xs font-medium ${days === p ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
            >
              {p} days
            </button>
          ))}
        </div>
      }
    >
      {!a ? (
        <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Tile label="Visitors" value={a.visitors.toLocaleString()} />
            <Tile label="Pages viewed" value={a.page_views.toLocaleString()} />
            <Tile
              label="Active orders"
              value={activeOrders.toLocaleString()}
              sub="excludes cancelled & returned"
            />
            <Tile
              label="Delivered net revenue"
              value={money(rev ? rev.deliveredNetRevenue : a.sales)}
              sub={
                rev
                  ? `${rev.deliveredOrders} delivered · ${money(rev.deliveredTotal)} incl. shipping`
                  : "net after discounts"
              }
            />
            <Tile
              label="Conversion"
              value={conversion === null ? "—" : `${conversion.toFixed(1)}%`}
              sub="active orders ÷ visitors"
            />
          </div>

          {rev && (
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">Net revenue &amp; COD breakdown ({a.days} days)</p>
                <p className="text-xs text-muted-foreground">
                  Net product sales exclude shipping fees, voucher discounts, cancelled, and returned orders.
                </p>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border bg-surface/60 p-3">
                  <p className="text-xs text-muted-foreground">Booked net product sales</p>
                  <p className="mt-1 text-base font-bold">{money(rev.activeNetRevenue)}</p>
                  <p className="text-[11px] text-muted-foreground">
                    after {money(rev.discountsGiven)} in voucher discounts
                  </p>
                </div>
                <div className="rounded-lg border bg-surface/60 p-3">
                  <p className="text-xs text-muted-foreground">Uncollected COD pipeline</p>
                  <p className="mt-1 text-base font-bold">{money(rev.pipelineTotal)}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {rev.pipelineOrders} pending, confirmed, or in transit
                  </p>
                </div>
                <div className="rounded-lg border bg-surface/60 p-3">
                  <p className="text-xs text-muted-foreground">Cancelled / returned (excluded)</p>
                  <p className="mt-1 text-base font-bold">{money(rev.excludedTotal)}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {rev.excludedOrders} orders not counted in sales
                  </p>
                </div>
                <div className="rounded-lg border bg-surface/60 p-3">
                  <p className="text-xs text-muted-foreground">Return / RTO rate</p>
                  <p className="mt-1 text-base font-bold">
                    {rtoPct === null ? "—" : `${rtoPct.toFixed(1)}%`}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {rev.returnedOrders} returned of {rtoBase} completed
                  </p>
                </div>
              </div>
            </Card>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title={`Daily booked orders (${a.days} days, excl. cancelled/returned)`}>
              <AreaChart data={a.daily_sales}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="d" fontSize={11} interval="preserveStartEnd" />
                <YAxis fontSize={11} />
                <Tooltip formatter={(v) => money(Number(v))} />
                <Area
                  type="monotone"
                  dataKey="sales"
                  name="Booked net total"
                  stroke="#2563eb"
                  fill="rgba(37, 99, 235, 0.2)"
                />
              </AreaChart>
            </ChartCard>
            <ChartCard title="Weekly booked orders (8 weeks, excl. cancelled/returned)">
              <BarChart data={a.weekly_sales}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="w" fontSize={11} />
                <YAxis fontSize={11} />
                <Tooltip formatter={(v) => money(Number(v))} />
                <Bar dataKey="sales" name="Sales" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartCard>
            <ChartCard title="Monthly sales (12 months)">
              <LineChart data={a.monthly_revenue}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="m" fontSize={11} />
                <YAxis fontSize={11} />
                <Tooltip formatter={(v) => money(Number(v))} />
                <Line
                  type="monotone"
                  dataKey="revenue"
                  name="Sales"
                  stroke="#2563eb"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ChartCard>
            <ChartCard
              title="Where visitors come from"
              empty={sources.length === 0}
              emptyText="No visits counted yet."
            >
              <PieChart>
                <Pie
                  data={sources}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  outerRadius={80}
                  label
                >
                  {sources.map((_, i) => (
                    <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ChartCard>
            <ChartCard
              title="Best-selling categories (EGP)"
              empty={a.top_categories.length === 0}
              emptyText="No sales in this period."
            >
              <BarChart data={a.top_categories} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis type="number" fontSize={11} />
                <YAxis dataKey="n" type="category" fontSize={11} width={100} />
                <Tooltip formatter={(v) => money(Number(v))} />
                <Bar dataKey="v" name="Sales" fill="#2563eb" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ChartCard>
            <ChartCard
              title="Best-selling products (units)"
              empty={a.top_products.length === 0}
              emptyText="No sales in this period."
            >
              <BarChart data={a.top_products} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis type="number" fontSize={11} allowDecimals={false} />
                <YAxis dataKey="n" type="category" fontSize={11} width={110} />
                <Tooltip />
                <Bar
                  dataKey="v"
                  name="Units sold"
                  fill="#f59e0b"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ChartCard>
            <ChartCard title="Customers (12 months)">
              <LineChart data={a.customer_growth}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="m" fontSize={11} />
                <YAxis fontSize={11} allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Line
                  type="monotone"
                  dataKey="new"
                  name="New accounts"
                  stroke="#2563eb"
                  strokeWidth={2}
                />
                <Line
                  type="monotone"
                  dataKey="returning"
                  name="Customers ordering again"
                  stroke="#f59e0b"
                  strokeWidth={2}
                />
              </LineChart>
            </ChartCard>
            <ChartCard
              title="Devices"
              empty={a.devices.length === 0}
              emptyText="No visits counted yet."
            >
              <PieChart>
                <Pie
                  data={a.devices}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  label
                >
                  {a.devices.map((_, i) => (
                    <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ChartCard>
            <Card className="p-5 lg:col-span-2">
              <p className="mb-3 text-sm font-semibold">Orders by governorate</p>
              {a.governorates.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No orders in this period.
                </p>
              ) : (
                <ul className="divide-y">
                  {a.governorates.map((g) => (
                    <li key={g.n} className="flex items-center justify-between py-2.5">
                      <span className="text-sm">{g.n}</span>
                      <span className="text-sm font-semibold">
                        {g.orders} {g.orders === 1 ? "order" : "orders"} · {money(g.v)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </PageShell>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-5">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight">{value}</p>
      {sub && <p className="mt-1 text-[11px] text-muted-foreground">{sub}</p>}
    </Card>
  );
}

function ChartCard({
  title,
  children,
  empty,
  emptyText,
}: {
  title: string;
  children: React.ReactElement;
  empty?: boolean;
  emptyText?: string;
}) {
  return (
    <Card className="p-5">
      <p className="mb-3 text-sm font-semibold">{title}</p>
      {empty ? (
        <p className="py-16 text-center text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ResponsiveContainer width="100%" height={220}>
          {children}
        </ResponsiveContainer>
      )}
    </Card>
  );
}
