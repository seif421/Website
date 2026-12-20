import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";

const STATIC_PAGES = [
  "/",
  "/shop",
  "/about",
  "/contact",
  "/support",
  "/shipping",
  "/refunds",
  "/terms",
  "/privacy",
];

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const origin = new URL(request.url).origin;
        const urls: { loc: string; lastmod?: string }[] = STATIC_PAGES.map((p) => ({
          loc: origin + p,
        }));

        const url = process.env.SUPABASE_URL;
        const key = process.env.SUPABASE_PUBLISHABLE_KEY;
        if (url && key) {
          const db = createClient(url, key, { auth: { persistSession: false } });
          const [{ data: products }, { data: cats }] = await Promise.all([
            db
              .from("products")
              .select("slug,updated_at,category_id,subcategory_id")
              .eq("is_active", true)
              .eq("status", "published")
              .is("deleted_at", null)
              .limit(5000),
            db
              .from("categories")
              .select("id,slug,parent_id")
              .eq("is_active", true)
              .is("deleted_at", null)
              .limit(500),
          ]);
          const nonEmpty = new Set<string>();
          for (const p of products ?? []) {
            if (p.category_id) nonEmpty.add(p.category_id);
            if (p.subcategory_id) nonEmpty.add(p.subcategory_id);
          }
          const parentById = new Map<string, string | null>(
            (cats ?? []).map((c) => [c.id, c.parent_id]),
          );
          for (const id of [...nonEmpty]) {
            const seen = new Set<string>([id]);
            let parent = parentById.get(id) ?? null;
            while (parent && !seen.has(parent)) {
              seen.add(parent);
              nonEmpty.add(parent);
              parent = parentById.get(parent) ?? null;
            }
          }
          for (const c of cats ?? []) {
            if (nonEmpty.has(c.id)) {
              urls.push({ loc: `${origin}/shop?category=${encodeURIComponent(c.slug)}` });
            }
          }
          for (const p of products ?? []) {
            urls.push({
              loc: `${origin}/product/${encodeURIComponent(p.slug)}`,
              lastmod: p.updated_at ? new Date(p.updated_at).toISOString().slice(0, 10) : undefined,
            });
          }
        }

        const body =
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
          urls
            .map(
              (u) =>
                `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`,
            )
            .join("\n") +
          `\n</urlset>\n`;
        return new Response(body, {
          headers: {
            "Content-Type": "application/xml; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        });
      },
    },
  },
});
