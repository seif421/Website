import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  Bookmark,
  Check,
  Clipboard,
  ClipboardPaste,
  ExternalLink,
  FileJson,
  Loader2,
  PackagePlus,
  Plus,
  Rocket,
  Trash2,
} from "lucide-react";
import { PageShell } from "@/components/admin/page-shell";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { slugify, logActivity } from "@/lib/admin/products-helpers";
import { cleanImportedName, cleanShortSummary, cleanSpacing } from "@/lib/store/text";

export const Route = createFileRoute("/_authenticated/admin/dropzawy")({
  component: DropzawyImportPage,
});

type ImportedProduct = {
  sourceUrl: string;
  supplierProductId: string;
  name: string;
  vendor: string;
  supplierPriceMin: string;
  supplierPriceMax: string;
  sellingPrice: string;
  stock: string;
  sizes: string;
  description: string;
  images: string[];
  shippingNote: string;
  selected: boolean;
};

type ExtractedProduct = {
  sourceUrl?: string;
  supplierProductId?: string;
  name?: string;
  vendor?: string;
  supplierPriceMin?: number | string;
  supplierPriceMax?: number | string;
  description?: string;
  images?: string[];
  shippingNote?: string;
};

const MAX_BATCH = 10;

function round5(n: number) {
  return Math.max(5, Math.round(n / 5) * 5);
}

/** Auto-detect clothing sizes when Dropzawy descriptions include a size guide. */
function detectSizes(text: string): string {
  const ordered = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL"];
  const found = ordered.filter((sz) => {
    const pattern =
      sz === "2XL"
        ? /\b(?:2XL|XXL|Double\s*X)\b/i
        : new RegExp(`(?:^|[\\s(*•-])(${sz})(?:[\\s):*\\-–]|\\s*fits|\\s*wears)`, "m");
    return pattern.test(text);
  });
  return found.length >= 2 ? found.join(", ") : "";
}

function makeProduct(raw: ExtractedProduct, markupPct = 35): ImportedProduct {
  const min = Number(raw.supplierPriceMin ?? 0);
  const max = Number(raw.supplierPriceMax ?? raw.supplierPriceMin ?? 0);
  const desc = cleanSpacing(String(raw.description ?? ""));
  const autoSell = min > 0 ? String(round5(min * (1 + markupPct / 100))) : "";
  return {
    sourceUrl: String(raw.sourceUrl ?? ""),
    supplierProductId: String(raw.supplierProductId ?? ""),
    name: cleanImportedName(String(raw.name ?? "")),
    vendor: String(raw.vendor ?? ""),
    supplierPriceMin: min > 0 ? String(min) : "",
    supplierPriceMax: max > 0 ? String(max) : "",
    sellingPrice: autoSell,
    stock: "",
    sizes: detectSizes(desc),
    description: desc,
    images: Array.isArray(raw.images)
      ? raw.images
          .filter((v): v is string => typeof v === "string" && /^https?:\/\//i.test(v))
          .slice(0, 12)
      : [],
    shippingNote: String(raw.shippingNote ?? ""),
    selected: true,
  };
}

function decodeImportHash(hash: string): ExtractedProduct | ExtractedProduct[] | null {
  if (!hash.startsWith("#import=")) return null;
  try {
    const b64 = hash.slice("#import=".length).replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 ? "=".repeat(4 - (b64.length % 4)) : "";
    const bin = atob(b64 + pad);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json) as ExtractedProduct | ExtractedProduct[];
  } catch {
    return null;
  }
}

function productIdFromUrl(url: string) {
  try {
    const parsed = new URL(url);
    if (parsed.hostname !== "dropzawy.com" && !parsed.hostname.endsWith(".dropzawy.com")) return "";
    return parsed.pathname.split("/").filter(Boolean).at(-1) ?? "";
  } catch {
    return "";
  }
}

function DropzawyImportPage() {
  const { user } = useAuth();
  const dragLinkRef = useRef<HTMLAnchorElement>(null);
  const [jsonText, setJsonText] = useState("");
  const [products, setProducts] = useState<ImportedProduct[]>([]);
  const [markup, setMarkup] = useState("35");
  const [defaultStock, setDefaultStock] = useState("10");
  const [publishNow, setPublishNow] = useState(true);
  const [categoryId, setCategoryId] = useState("");
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [importing, setImporting] = useState(false);
  const [bookmarkletCopied, setBookmarkletCopied] = useState(false);

  useEffect(() => {
    supabase
      .from("categories")
      .select("id,name")
      .is("deleted_at", null)
      .eq("is_active", true)
      .order("name")
      .then(({ data, error }) => {
        if (error) toast.error("Could not load categories", { description: error.message });
        setCategories(data ?? []);
        setLoadingCategories(false);
      });
  }, []);

  const bookmarklet = useMemo(() => {
    const targetOrigin =
      typeof window !== "undefined" ? window.location.origin : "https://rivvo-shop.vercel.app";
    const script = `(async()=>{const txt=e=>(e?.innerText||e?.textContent||"").trim();const h1=document.querySelector("h1");const title=txt(h1)||document.title;const body=txt(document.querySelector("main")||document.body);const priceText=(body.match(/[\\d,.]+\\s*EGP(?:\\s*[-–]\\s*[\\d,.]+\\s*EGP)?/i)||[])[0]||"";const nums=(priceText.match(/[\\d,.]+/g)||[]).map(x=>Number(x.replace(/,/g,""))).filter(Number.isFinite);const vendor=(body.match(/Vendor:\\s*([^\\n]+)/i)||[])[1]||"";const descNodes=[...document.querySelectorAll("h2,h3,h4")].filter(e=>/description/i.test(txt(e)));let description="";if(descNodes[0]){let n=descNodes[0].nextElementSibling;description=txt(n)}if(!description){const m=body.match(/Description\\s*([\\s\\S]{20,1400})/i);description=m?.[1]?.trim()||""}const images=[...document.images].filter(i=>i.naturalWidth>180).map(i=>i.currentSrc||i.src).filter((v,i,a)=>/^https?:/i.test(v)&&a.indexOf(v)===i).slice(0,12);const data={sourceUrl:location.href,supplierProductId:location.pathname.split("/").filter(Boolean).pop()||"",name:title.replace(/\\s*[-|].*$/,"").trim(),vendor,supplierPriceMin:nums.length?Math.min(...nums):"",supplierPriceMax:nums.length?Math.max(...nums):"",description:description.slice(0,2200),images,shippingNote:(body.match(/This product[\\s\\S]{0,220}/i)||[])[0]||""};const out=JSON.stringify(data);try{await navigator.clipboard.writeText(out)}catch{}const bytes=new TextEncoder().encode(out);let bin="";bytes.forEach(b=>bin+=String.fromCharCode(b));const b64=btoa(bin).replace(/\\+/g,"-").replace(/\\//g,"_").replace(/=+$/,"");const dest="${targetOrigin}/admin/dropzawy#import="+b64;const w=window.open(dest,"rivvo_importer");if(!w){alert("Product copied! Return to Rivvo and click Paste from clipboard.")}})();`;
    return "javascript:" + script;
  }, []);

  // Set javascript: href via DOM ref so users can drag-and-drop it straight to their bookmarks bar.
  useEffect(() => {
    if (dragLinkRef.current) dragLinkRef.current.setAttribute("href", bookmarklet);
  }, [bookmarklet]);

  const addExtracted = (parsed: ExtractedProduct | ExtractedProduct[]) => {
    const list = Array.isArray(parsed) ? parsed : [parsed];
    if (!list.length) throw new Error("The data does not contain any products.");
    if (list.length > MAX_BATCH) throw new Error("You can import up to 10 products per batch.");
    const pct = Number(markup) || 35;
    const mapped = list.map((raw) => {
      const sourceUrl = String(raw.sourceUrl ?? "");
      const supplierProductId = String(raw.supplierProductId || productIdFromUrl(sourceUrl));
      return makeProduct({ ...raw, sourceUrl, supplierProductId }, pct);
    });
    if (mapped.some((p) => !p.name.trim())) throw new Error("Every product needs a name.");
    setProducts((current) => [...current, ...mapped].slice(0, MAX_BATCH));
    toast.success(`${mapped.length} product(s) ready to publish`);
  };

  // Receive 1-click products sent from the Dropzawy bookmarklet via URL hash (#import=...).
  useEffect(() => {
    const handleHash = () => {
      if (typeof window === "undefined" || !window.location.hash.startsWith("#import=")) return;
      const decoded = decodeImportHash(window.location.hash);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      if (decoded) {
        try {
          addExtracted(decoded);
        } catch (err) {
          toast.error("Could not load sent product", {
            description: err instanceof Error ? err.message : "Try pasting instead.",
          });
        }
      }
    };
    handleHash();
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedCount = products.filter((p) => p.selected).length;
  const updateProduct = (index: number, patch: Partial<ImportedProduct>) =>
    setProducts((current) => current.map((p, i) => (i === index ? { ...p, ...patch } : p)));

  function applyMarkupToAll() {
    const pct = Number(markup) || 0;
    setProducts((current) =>
      current.map((p) => {
        const c = Number(p.supplierPriceMin);
        return c > 0 ? { ...p, sellingPrice: String(round5(c * (1 + pct / 100))) } : p;
      }),
    );
    toast.success(`Applied +${pct}% markup to all items`);
  }

  function parseProducts(rawInput?: string) {
    try {
      const parsed = JSON.parse(rawInput ?? jsonText) as ExtractedProduct | ExtractedProduct[];
      addExtracted(parsed);
      setJsonText("");
    } catch (error) {
      toast.error("Could not read product data", {
        description: error instanceof Error ? error.message : "Check the pasted JSON.",
      });
    }
  }

  async function pasteFromClipboard() {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) return toast.error("Clipboard is empty");
      parseProducts(clip);
    } catch {
      toast.error("Browser blocked clipboard read — paste into the box below with Ctrl+V.");
    }
  }

  function addBlankProduct() {
    if (products.length >= MAX_BATCH) return toast.error("A batch can contain up to 10 products.");
    setProducts((current) => [...current, makeProduct({}, Number(markup) || 35)]);
  }

  async function importSelected() {
    const chosen = products.filter((p) => p.selected);
    if (!chosen.length) return toast.error("Select at least one product.");
    if (!user) return toast.error("Please sign in again.");
    for (const p of chosen) {
      const st = p.stock.trim() === "" ? defaultStock : p.stock;
      if (!(Number(st) >= 0) || !Number.isInteger(Number(st)))
        return toast.error(`Stock for ${p.name || "a product"} must be a whole number (0 or more).`);
      if (!p.name.trim()) return toast.error("Every selected product needs a name.");
      if (!(Number(p.supplierPriceMin) > 0))
        return toast.error(`Enter a valid Dropzawy cost for ${p.name}.`);
      if (!(Number(p.sellingPrice) > 0)) return toast.error(`Enter a selling price for ${p.name}.`);
      if (
        !p.sourceUrl.startsWith("https://www.dropzawy.com/") &&
        !p.sourceUrl.startsWith("https://dropzawy.com/")
      )
        return toast.error(`Add a valid Dropzawy product link for ${p.name}.`);
    }

    setImporting(true);
    let imported = 0;
    const importedUrls = new Set<string>();
    const errors: string[] = [];
    try {
      const { data: existing } = await supabase
        .from("products")
        .select("id,supplier_url,supplier_product_id")
        .not("supplier_url", "is", null);
      const knownUrls = new Set((existing ?? []).map((p) => p.supplier_url).filter(Boolean));
      const { data: supplier, error: supplierError } = await supabase
        .from("suppliers")
        .upsert(
          {
            name: "Dropzawy",
            slug: "dropzawy",
            platform: "dropzawy",
            website: "https://dropzawy.com",
            is_active: false,
            currency: "EGP",
          },
          { onConflict: "slug" },
        )
        .select("id")
        .single();
      if (supplierError || !supplier)
        throw new Error(supplierError?.message || "Could not prepare Dropzawy supplier record.");
      const knownIds = new Set((existing ?? []).map((p) => p.supplier_product_id).filter(Boolean));

      for (const p of chosen) {
        const productKey = p.supplierProductId || productIdFromUrl(p.sourceUrl);
        if (knownUrls.has(p.sourceUrl) || (productKey && knownIds.has(productKey))) {
          errors.push(`${p.name}: already imported`);
          continue;
        }
        const baseSlug = slugify(p.name) || "dropzawy-product";
        const slug = `${baseSlug.slice(0, 64)}-${Math.random().toString(36).slice(2, 7)}`;
        const cost = Number(p.supplierPriceMin);
        const row = {
          name: p.name.trim().slice(0, 150),
          slug,
          status: publishNow ? "published" : "draft",
          is_active: true,
          category_id: categoryId || null,
          supplier_id: supplier.id,
          price: Number(p.sellingPrice),
          cost,
          supplier_cost: cost,
          supplier_url: p.sourceUrl,
          supplier_product_id: productKey || null,
          supplier_notes: [
            "Supplier: Dropzawy",
            p.vendor ? `Dropzawy vendor: ${p.vendor}` : "",
            p.supplierPriceMax && Number(p.supplierPriceMax) > cost
              ? `Catalog price range: ${cost}–${p.supplierPriceMax} EGP`
              : "",
            p.shippingNote,
          ]
            .filter(Boolean)
            .join("\n"),
          manufacturer: p.vendor || null,
          description: cleanSpacing(p.description.trim()) || null,
          short_description: cleanShortSummary(p.description, 220),
          images: p.images,
          supplier_shipping_days: /two days|2 days/i.test(p.shippingNote) ? 2 : null,
          created_by: user.id,
        };
        const { data, error } = await supabase
          .from("products")
          .insert(row as never)
          .select("id")
          .single();
        if (error) {
          errors.push(`${p.name}: ${error.message}`);
          continue;
        }
        const stock = Number(p.stock.trim() === "" ? defaultStock : p.stock) || 0;
        const { error: stockError } = await supabase
          .from("inventory")
          .upsert({ product_id: data.id, stock }, { onConflict: "product_id" });
        if (stockError) errors.push(`${p.name}: imported, but stock was not saved (${stockError.message})`);
        const optionList = p.sizes
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 20);
        if (optionList.length > 0) {
          const variantRows = optionList.map((opt, idx) => ({
            product_id: data.id,
            name: opt,
            options: { Option: opt },
            stock,
            is_active: true,
            position: idx + 1,
          }));
          const { error: varErr } = await supabase.from("product_variants").insert(variantRows as never);
          if (varErr) errors.push(`${p.name}: imported, but sizes were not saved (${varErr.message})`);
        }
        imported++;
        importedUrls.add(p.sourceUrl);
        knownUrls.add(p.sourceUrl);
        if (productKey) knownIds.add(productKey);
        await logActivity("imported_from_dropzawy", data.id, {
          supplier_url: p.sourceUrl,
          supplier_product_id: productKey,
          supplier_cost: cost,
        });
      }

      if (imported)
        toast.success(
          publishNow
            ? `${imported} product(s) published live on Rivvo!`
            : `${imported} product(s) imported as drafts`,
        );
      if (errors.length)
        toast.error(`${errors.length} product(s) skipped`, {
          description: errors.slice(0, 4).join("\n"),
        });
      setProducts((current) => current.filter((p) => !importedUrls.has(p.sourceUrl)));
    } catch (error) {
      toast.error("Import failed", {
        description: error instanceof Error ? error.message : "Unexpected error.",
      });
    } finally {
      setImporting(false);
    }
  }

  async function copyBookmarklet() {
    try {
      await navigator.clipboard.writeText(bookmarklet);
      setBookmarkletCopied(true);
      toast.success("Bookmarklet copied", {
        description: "Create a new browser bookmark and paste this into its URL field.",
      });
    } catch {
      toast.error("Clipboard access was blocked. Copy the bookmarklet from the text below.");
    }
  }

  return (
    <PageShell
      title="Dropzawy 1-click importer"
      description="Send products straight from Dropzawy and publish them to Rivvo in one click."
      breadcrumbs={[{ label: "Admin", to: "/admin" }, { label: "Dropzawy importer" }]}
      actions={<Badge variant="secondary">Dropzawy only</Badge>}
    >
      <div className="grid gap-5">
        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <Bookmark className="size-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">Step 1 — Drag this button to your bookmarks bar (once)</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                When you open any product on Dropzawy and click <strong>Send to Rivvo</strong>, it
                opens this page with the title, photos, price (+{markup}%), description, and sizes
                already filled in.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <a
                  ref={dragLinkRef}
                  href="#send-to-rivvo"
                  onClick={(e) => {
                    e.preventDefault();
                    toast.info("Drag this button up to your browser bookmarks bar!");
                  }}
                  draggable
                  className="inline-flex h-10 cursor-grab items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 active:cursor-grabbing"
                >
                  <Bookmark className="size-4" /> Send to Rivvo
                </a>
                <Button variant="outline" onClick={copyBookmarklet}>
                  <Clipboard className="size-4" />{" "}
                  {bookmarkletCopied ? "Copied" : "Copy bookmarklet"}
                </Button>
                <Button asChild variant="outline">
                  <a
                    href="https://dropzawy.com/en/dropshipping-dashboard/products"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink className="size-4" /> Open Dropzawy
                  </a>
                </Button>
              </div>
              <details className="mt-3 text-xs text-muted-foreground">
                <summary className="cursor-pointer">Show bookmarklet code (manual setup)</summary>
                <code className="mt-2 block max-h-28 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2">
                  {bookmarklet}
                </code>
              </details>
            </div>
          </div>
        </section>

        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileJson className="size-5 text-primary" />
              <h2 className="font-semibold">Step 2 — Or paste copied product data</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                onClick={pasteFromClipboard}
                disabled={products.length >= MAX_BATCH}
              >
                <ClipboardPaste className="size-4" /> Paste from clipboard
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addBlankProduct}
                disabled={products.length >= MAX_BATCH}
              >
                <PackagePlus className="size-4" /> Add manually
              </Button>
            </div>
          </div>
          <Textarea
            className="mt-3 min-h-24 font-mono text-xs"
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            placeholder="Products sent via 'Send to Rivvo' appear below automatically. Or paste JSON here..."
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => parseProducts()}
              disabled={!jsonText.trim() || products.length >= MAX_BATCH}
            >
              <Plus className="size-4" /> Add pasted JSON
            </Button>
            <span className="text-xs text-muted-foreground">
              {products.length}/{MAX_BATCH} products in batch
            </span>
          </div>
        </section>

        {products.length > 0 && (
          <section className="rounded-xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Step 3 — Review and set selling prices</h2>
                <p className="text-sm text-muted-foreground">
                  Check the extracted details. Cost and selling price are kept separately.
                </p>
              </div>
              <Badge variant="secondary">{selectedCount} selected</Badge>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Default stock (pieces)</Label>
                <Input
                  type="number"
                  min="0"
                  step="1"
                  value={defaultStock}
                  onChange={(e) => setDefaultStock(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Default markup (%)</Label>
                <div className="flex gap-2">
                  <Input
                    type="number"
                    min="0"
                    max="1000"
                    value={markup}
                    onChange={(e) => setMarkup(e.target.value)}
                  />
                  <Button type="button" variant="outline" size="sm" onClick={applyMarkupToAll}>
                    Apply all
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <Label>Rivvo category (optional)</Label>
                <Select
                  value={categoryId}
                  onValueChange={setCategoryId}
                  disabled={loadingCategories}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Choose category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="mt-4 space-y-4">
              {products.map((p, index) => {
                const suggested = p.supplierPriceMin
                  ? Math.ceil(
                      Number(p.supplierPriceMin) * (1 + Math.max(0, Number(markup) || 0) / 100),
                    )
                  : 0;
                return (
                  <article key={index} className="rounded-lg border p-3 sm:p-4">
                    <div className="flex items-start gap-3">
                      <input
                        aria-label={`Select ${p.name || "product"}`}
                        type="checkbox"
                        checked={p.selected}
                        onChange={(e) => updateProduct(index, { selected: e.target.checked })}
                        className="mt-1 size-4 accent-primary"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{p.name || "Untitled product"}</p>
                          <Badge variant={publishNow ? "default" : "outline"}>
                            {publishNow ? "Publish live" : "Draft on import"}
                          </Badge>
                        </div>
                        <p className="mt-1 break-all text-xs text-muted-foreground">
                          {p.sourceUrl || "Add the Dropzawy product URL"}
                        </p>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label="Remove product"
                        onClick={() =>
                          setProducts((current) => current.filter((_, i) => i !== index))
                        }
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label>Product name</Label>
                        <Input
                          value={p.name}
                          onChange={(e) => updateProduct(index, { name: e.target.value })}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Dropzawy vendor</Label>
                        <Input
                          value={p.vendor}
                          onChange={(e) => updateProduct(index, { vendor: e.target.value })}
                          placeholder="Optional"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Supplier cost — minimum (EGP)</Label>
                        <Input
                          type="number"
                          min="0"
                          value={p.supplierPriceMin}
                          onChange={(e) =>
                            updateProduct(index, {
                              supplierPriceMin: e.target.value,
                              sellingPrice: "",
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Supplier cost — maximum (EGP)</Label>
                        <Input
                          type="number"
                          min="0"
                          value={p.supplierPriceMax}
                          onChange={(e) =>
                            updateProduct(index, { supplierPriceMax: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Rivvo selling price (EGP)</Label>
                        <div className="flex gap-2">
                          <Input
                            type="number"
                            min="0"
                            value={p.sellingPrice}
                            onChange={(e) => updateProduct(index, { sellingPrice: e.target.value })}
                            placeholder={suggested ? String(suggested) : "Enter selling price"}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() =>
                              updateProduct(index, { sellingPrice: String(suggested) })
                            }
                            disabled={!suggested}
                          >
                            Use +{markup}%
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label>Stock (pieces)</Label>
                        <Input
                          type="number"
                          min="0"
                          step="1"
                          value={p.stock}
                          onChange={(e) => updateProduct(index, { stock: e.target.value })}
                          placeholder={`Default: ${defaultStock || 0}`}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Dropzawy product ID</Label>
                        <Input
                          value={p.supplierProductId}
                          onChange={(e) =>
                            updateProduct(index, { supplierProductId: e.target.value })
                          }
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Label>Sizes / options (optional, comma-separated)</Label>
                          <div className="flex gap-1.5">
                            {["S, M, L, XL, 2XL", "M, L, XL, 2XL, 3XL", "M, L, XL, 2XL, 3XL, 4XL"].map(
                              (preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => updateProduct(index, { sizes: preset })}
                                  className="rounded border border-input px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-brand hover:text-foreground"
                                >
                                  {preset.replace(/, /g, "/")}
                                </button>
                              ),
                            )}
                          </div>
                        </div>
                        <Input
                          value={p.sizes}
                          onChange={(e) => updateProduct(index, { sizes: e.target.value })}
                          placeholder="Leave empty if single size, or e.g. M, L, XL, 2XL, 3XL"
                        />
                      </div>
                    </div>
                    <div className="mt-3 space-y-1">
                      <Label>Product description</Label>
                      <Textarea
                        value={p.description}
                        onChange={(e) => updateProduct(index, { description: e.target.value })}
                        rows={3}
                      />
                    </div>
                    <div className="mt-3 space-y-1">
                      <Label>Product images (one URL per line)</Label>
                      <Textarea
                        value={p.images.join("\n")}
                        onChange={(e) =>
                          updateProduct(index, {
                            images: e.target.value
                              .split("\n")
                              .map((v) => v.trim())
                              .filter((v) => /^https?:\/\//i.test(v))
                              .slice(0, 12),
                          })
                        }
                        rows={2}
                      />
                    </div>
                    <div className="mt-3 space-y-1">
                      <Label>Production / shipping notes</Label>
                      <Input
                        value={p.shippingNote}
                        onChange={(e) => updateProduct(index, { shippingNote: e.target.value })}
                      />
                    </div>
                    {p.images.length > 0 && (
                      <div className="mt-3 flex gap-2 overflow-x-auto">
                        {p.images.slice(0, 5).map((src, i) => (
                          <img
                            key={src + i}
                            src={src}
                            alt=""
                            className="size-16 rounded-md border object-cover"
                          />
                        ))}
                      </div>
                    )}
                    {p.supplierPriceMin && (
                      <p className="mt-3 text-xs text-muted-foreground">
                        Estimated gross profit:{" "}
                        {p.sellingPrice
                          ? (Number(p.sellingPrice) - Number(p.supplierPriceMin)).toLocaleString(
                              "en-EG",
                            )
                          : (suggested - Number(p.supplierPriceMin)).toLocaleString("en-EG")}{" "}
                        EGP per unit, before delivery and other costs.
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                <Switch checked={publishNow} onCheckedChange={setPublishNow} />
                <span>
                  {publishNow
                    ? "Publish live on Rivvo immediately"
                    : "Save as drafts (hidden until published)"}
                </span>
              </label>
              <Button onClick={importSelected} disabled={importing || selectedCount === 0}>
                {importing ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : publishNow ? (
                  <Rocket className="size-4" />
                ) : (
                  <Check className="size-4" />
                )}{" "}
                {publishNow
                  ? `Import & Publish ${selectedCount}`
                  : `Import ${selectedCount} as drafts`}
              </Button>
            </div>
          </section>
        )}

        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-muted-foreground">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <p>
            This first version uses a browser-side copier because Dropzawy requires your signed-in
            session. It never sends your Dropzawy login details to Rivvo. Review every image, price
            and description before importing; the supplier's catalog price may vary by product
            option.
          </p>
        </div>
      </div>
    </PageShell>
  );
}
