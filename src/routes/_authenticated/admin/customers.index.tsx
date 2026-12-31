import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Download, Search as SearchIcon } from "lucide-react";
import { PageShell } from "@/components/admin/page-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { money, shortDate, toCsv, downloadBlob } from "@/lib/admin/formatters";

export const Route = createFileRoute("/_authenticated/admin/customers/")({
  component: CustomersPage,
});

type Row = {
  id: string;
  email: string | null;
  full_name: string | null;
  phone: string | null;
  created_at: string;
  orders: number;
  ltv: number;
  last_order: string | null;
  guest?: boolean;
};
type Segment = "all" | "vip" | "new" | "returning" | "inactive" | "high_value";

// Egyptian mobile number -> international digits for a wa.me link (01012345678 -> 201012345678).
function waDigits(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.startsWith("0020")) return d.slice(2);
  if (d.startsWith("20")) return d;
  if (d.startsWith("0")) return "20" + d.slice(1);
  return d.length === 10 && d.startsWith("1") ? "20" + d : d;
}

function CustomersPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [seg, setSeg] = useState<Segment>("all");
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    const [pRes, oRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id,email,full_name,phone,created_at")
        .order("created_at", { ascending: false })
        .limit(500),
      supabase
        .from("orders")
        .select("user_id,email,shipping_address,total,created_at,status")
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(5000),
    ]);
    if (pRes.error) toast.error(pRes.error.message);
    const profiles = (pRes.data ?? []) as {
      id: string;
      email: string | null;
      full_name: string | null;
      phone: string | null;
      created_at: string;
    }[];
    const orders = (oRes.data ?? []) as {
      user_id: string | null;
      email: string | null;
      shipping_address: { full_name?: string; phone?: string } | null;
      total: number;
      created_at: string;
      status: string;
    }[];
    const stat = () => ({ orders: 0, ltv: 0, last_order: null as string | null });
    const add = (
      cur: { orders: number; ltv: number; last_order: string | null },
      o: { total: number; created_at: string },
    ) => {
      cur.orders += 1;
      cur.ltv += Number(o.total ?? 0);
      if (!cur.last_order || o.created_at > cur.last_order) cur.last_order = o.created_at;
    };
    const byProfile = new Map<string, ReturnType<typeof stat>>();
    const profileByEmail = new Map<string, string>();
    for (const p of profiles) if (p.email) profileByEmail.set(p.email.trim().toLowerCase(), p.id);
    // Buyers who checked out without an account: one customer per email (or per phone if no email).
    const guests = new Map<string, Row>();
    for (const o of orders) {
      const email = (o.email ?? "").trim().toLowerCase();
      const phone = String(o.shipping_address?.phone ?? "").trim();
      const profileId = o.user_id ?? (email ? profileByEmail.get(email) : undefined);
      const counts = !["cancelled", "failed_payment"].includes(o.status);
      if (profileId) {
        const cur = byProfile.get(profileId) ?? stat();
        if (counts) add(cur, o);
        byProfile.set(profileId, cur);
        continue;
      }
      const key = email || `p:${phone.replace(/\D/g, "")}`;
      if (key === "p:") continue;
      let g = guests.get(key);
      if (!g) {
        g = {
          id: `guest:${key}`,
          email: email || null,
          full_name: o.shipping_address?.full_name ?? null,
          phone: phone || null,
          created_at: o.created_at,
          guest: true,
          ...stat(),
        };
        guests.set(key, g);
      }
      if (o.created_at < g.created_at) g.created_at = o.created_at; // first order = "joined"
      if (!g.phone && phone) g.phone = phone;
      if (counts) add(g, o);
    }
    const all: Row[] = [
      ...profiles.map((p) => ({ ...p, ...(byProfile.get(p.id) ?? stat()) })),
      ...guests.values(),
    ];
    all.sort((x, y) => (y.last_order ?? y.created_at).localeCompare(x.last_order ?? x.created_at));
    setRows(all);
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  const now = Date.now();
  const filtered = useMemo(
    () =>
      rows.filter((r) => {
        if (q) {
          const s = q.toLowerCase();
          if (
            !(r.email ?? "").toLowerCase().includes(s) &&
            !(r.full_name ?? "").toLowerCase().includes(s) &&
            !(r.phone ?? "").replace(/\s/g, "").includes(s.replace(/\s/g, ""))
          )
            return false;
        }
        const isNew = now - new Date(r.created_at).getTime() < 30 * 86400_000;
        const daysSince = r.last_order
          ? (now - new Date(r.last_order).getTime()) / 86400_000
          : Infinity;
        switch (seg) {
          case "vip":
            return r.ltv >= 10000;
          case "new":
            return isNew;
          case "returning":
            return r.orders >= 2;
          case "inactive":
            return daysSince > 90;
          case "high_value":
            return r.ltv >= 5000;
          default:
            return true;
        }
      }),
    [rows, q, seg, now],
  );

  function exportCsv() {
    downloadBlob(
      `customers-${Date.now()}.csv`,
      toCsv(
        filtered as never,
        ["email", "full_name", "phone", "orders", "ltv", "last_order", "created_at"] as never,
      ),
    );
  }

  const segCounts = useMemo(() => {
    const c = { all: rows.length, vip: 0, new: 0, returning: 0, inactive: 0, high_value: 0 };
    for (const r of rows) {
      if (r.ltv >= 10000) c.vip++;
      if (now - new Date(r.created_at).getTime() < 30 * 86400_000) c.new++;
      if (r.orders >= 2) c.returning++;
      if (r.last_order && (now - new Date(r.last_order).getTime()) / 86400_000 > 90) c.inactive++;
      if (r.ltv >= 5000) c.high_value++;
    }
    return c;
  }, [rows, now]);

  return (
    <PageShell
      title="Customers"
      description="Everyone who has ordered or signed up, including guests who bought without an account."
      breadcrumbs={[{ label: "Admin", to: "/admin" }, { label: "Customers" }]}
      actions={
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <Download className="size-4" /> Export
        </Button>
      }
    >
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        {(["all", "vip", "new", "returning", "inactive", "high_value"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setSeg(k)}
            className={`rounded-lg border p-3 text-left transition ${seg === k ? "border-brand bg-brand/5" : "hover:bg-muted/40"}`}
          >
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              {k.replace("_", " ")}
            </p>
            <p className="mt-1 text-xl font-bold">{segCounts[k]}</p>
          </button>
        ))}
      </div>

      <Card className="mt-4 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[240px]">
            <SearchIcon className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, email or phone"
              className="pl-8"
            />
          </div>
          <Select value={seg} onValueChange={(v) => setSeg(v as Segment)}>
            <SelectTrigger className="w-[180px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All customers</SelectItem>
              <SelectItem value="vip">VIP (spent 10,000 EGP or more)</SelectItem>
              <SelectItem value="new">New (last 30d)</SelectItem>
              <SelectItem value="returning">Returning (2+ orders)</SelectItem>
              <SelectItem value="inactive">Inactive (90d+)</SelectItem>
              <SelectItem value="high_value">High value (spent 5,000 EGP or more)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Card>

      <Card className="mt-4 overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Orders</TableHead>
              <TableHead>LTV</TableHead>
              <TableHead>Last Order</TableHead>
              <TableHead>Joined</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                  Loading…
                </TableCell>
              </TableRow>
            ) : filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                  No customers found.
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    {r.guest ? (
                      <>
                        <span className="font-medium">{r.full_name ?? "Unnamed"}</span>
                        <Badge className="ml-2" variant="outline">
                          Guest
                        </Badge>
                      </>
                    ) : (
                      <Link
                        to="/admin/customers/$id"
                        params={{ id: r.id }}
                        className="font-medium hover:underline"
                      >
                        {r.full_name ?? "Unnamed"}
                      </Link>
                    )}
                    {r.ltv >= 10000 && (
                      <Badge className="ml-2" variant="default">
                        VIP
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{r.email}</TableCell>
                  <TableCell className="text-sm">
                    {r.phone ? (
                      <a
                        href={`https://wa.me/${waDigits(r.phone)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                        title="Open WhatsApp"
                      >
                        {r.phone}
                      </a>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>{r.orders}</TableCell>
                  <TableCell className="font-medium">{money(r.ltv)}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {r.last_order ? shortDate(r.last_order) : "—"}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {shortDate(r.created_at)}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Card>
    </PageShell>
  );
}
