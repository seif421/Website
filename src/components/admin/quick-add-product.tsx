import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ImagePlus, Loader2, Plus, Rocket, Save, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { ObjectImg } from "@/hooks/use-object-src";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { logActivity, slugify, uploadProductImage } from "@/lib/admin/products-helpers";
import { cleanImportedName, cleanShortSummary, cleanSpacing } from "@/lib/store/text";

const SIZE_PRESETS = ["S, M, L, XL, 2XL", "M, L, XL, 2XL, 3XL", "M, L, XL, 2XL, 3XL, 4XL"];

function round5(n: number) {
  return Math.max(5, Math.round(n / 5) * 5);
}

export function QuickAddProduct() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [cost, setCost] = useState("");
  const [price, setPrice] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [stock, setStock] = useState("10");
  const [sizes, setSizes] = useState("");
  const [supplierUrl, setSupplierUrl] = useState("");
  const [description, setDescription] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [publishNow, setPublishNow] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    supabase
      .from("categories")
      .select("id,name")
      .is("deleted_at", null)
      .eq("is_active", true)
      .order("name")
      .then(({ data }) => setCategories(data ?? []));
  }, []);

  const costNum = Number(cost);
  const priceNum = Number(price);
  const saleNum = Number(salePrice);
  const effectivePrice = saleNum > 0 && saleNum < priceNum ? saleNum : priceNum;
  const profit = costNum > 0 && effectivePrice > 0 ? effectivePrice - costNum : null;

  function applyCost(val: string) {
    setCost(val);
    const n = Number(val);
    if (n > 0 && !price) setPrice(String(round5(n * 1.35)));
  }

  async function handleUpload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      const next: string[] = [];
      for (const f of Array.from(files)) {
        if (f.size > 8 * 1024 * 1024) {
          toast.error(`${f.name} is larger than 8MB`);
          continue;
        }
        if (!f.type.startsWith("image/")) continue;
        next.push(await uploadProductImage(f));
      }
      setImages((prev) => [...prev, ...next].slice(0, 12));
    } catch (e) {
      toast.error("Upload failed", { description: e instanceof Error ? e.message : "Error" });
    } finally {
      setUploading(false);
    }
  }

  function addImageUrls() {
    const urls = imageUrlInput
      .split(/[\n,\s]+/)
      .map((s) => s.trim())
      .filter((s) => /^https?:\/\//i.test(s));
    if (!urls.length) return toast.error("Paste a valid https:// image link");
    setImages((prev) => [...new Set([...prev, ...urls])].slice(0, 12));
    setImageUrlInput("");
  }

  function resetForm() {
    setName("");
    setCost("");
    setPrice("");
    setSalePrice("");
    setStock("10");
    setSizes("");
    setSupplierUrl("");
    setDescription("");
    setImages([]);
    setImageUrlInput("");
  }

  async function submit(addAnother: boolean) {
    const cleanName = cleanImportedName(name);
    if (!cleanName) return toast.error("Enter a product name");
    if (!(priceNum > 0)) return toast.error("Enter a selling price");
    const stockNum = Math.max(0, Math.floor(Number(stock) || 0));

    setSaving(true);
    try {
      let supplierId: string | null = null;
      if (supplierUrl.trim()) {
        const { data: sup } = await supabase
          .from("suppliers")
          .select("id")
          .eq("slug", "dropzawy")
          .maybeSingle();
        supplierId = sup?.id ?? null;
      }

      const baseSlug = slugify(cleanName) || "product";
      const slug = `${baseSlug.slice(0, 64)}-${Math.random().toString(36).slice(2, 7)}`;
      const cleanDesc = cleanSpacing(description.trim()) || null;

      const row = {
        name: cleanName.slice(0, 150),
        slug,
        status: publishNow ? "published" : "draft",
        is_active: true,
        category_id: categoryId || null,
        supplier_id: supplierId,
        price: priceNum,
        sale_price: saleNum > 0 && saleNum < priceNum ? saleNum : null,
        cost: costNum > 0 ? costNum : null,
        supplier_cost: costNum > 0 ? costNum : null,
        supplier_url: supplierUrl.trim() || null,
        description: cleanDesc,
        short_description: cleanShortSummary(cleanDesc, 220),
        images,
        created_by: user?.id ?? null,
      };

      const { data, error } = await supabase
        .from("products")
        .insert(row as never)
        .select("id")
        .single();
      if (error || !data) throw new Error(error?.message || "Could not save product");

      await supabase
        .from("inventory")
        .upsert({ product_id: data.id, stock: stockNum }, { onConflict: "product_id" });

      const optionList = sizes
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 20);
      if (optionList.length > 0) {
        await supabase.from("product_variants").insert(
          optionList.map((opt, idx) => ({
            product_id: data.id,
            name: opt,
            options: { Option: opt },
            stock: stockNum,
            is_active: true,
            position: idx + 1,
          })) as never,
        );
      }

      await logActivity("created_product", data.id, { status: row.status, quick_add: true });
      toast.success(publishNow ? "Product published live!" : "Saved as draft");

      if (addAnother) {
        resetForm();
      } else {
        navigate({ to: "/admin/products" });
      }
    } catch (e) {
      toast.error("Could not save product", {
        description: e instanceof Error ? e.message : "Unexpected error",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="max-w-3xl">
      <CardContent className="space-y-5 pt-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="qa-name">Product name *</Label>
            <Input
              id="qa-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Men's Cotton Zip Hoodie — Black"
              maxLength={150}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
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

          <div className="space-y-1.5">
            <Label htmlFor="qa-stock">Stock (pieces)</Label>
            <Input
              id="qa-stock"
              type="number"
              min="0"
              step="1"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="qa-cost">Dropzawy cost (EGP)</Label>
            <Input
              id="qa-cost"
              type="number"
              min="0"
              value={cost}
              onChange={(e) => applyCost(e.target.value)}
              placeholder="Optional — auto-suggests +35%"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="qa-price">Selling price (EGP) *</Label>
              {costNum > 0 && (
                <button
                  type="button"
                  onClick={() => setPrice(String(round5(costNum * 1.35)))}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Use +35% ({round5(costNum * 1.35)})
                </button>
              )}
            </div>
            <Input
              id="qa-price"
              type="number"
              min="0"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="e.g. 690"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="qa-sale">Sale price (optional, EGP)</Label>
            <Input
              id="qa-sale"
              type="number"
              min="0"
              value={salePrice}
              onChange={(e) => setSalePrice(e.target.value)}
              placeholder="Leave empty for no discount"
            />
          </div>

          <div className="flex items-end">
            {profit !== null ? (
              <div className="w-full rounded-lg border bg-muted/40 px-3 py-2 text-sm">
                Est. profit:{" "}
                <strong className={profit > 0 ? "text-emerald-600" : "text-destructive"}>
                  {profit.toLocaleString("en-EG")} EGP
                </strong>{" "}
                / piece
              </div>
            ) : (
              <p className="text-xs text-muted-foreground pb-2">
                Enter Dropzawy cost to see your profit per piece.
              </p>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label htmlFor="qa-sizes">Sizes / options (optional)</Label>
            <div className="flex flex-wrap gap-1.5">
              {SIZE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSizes(preset)}
                  className="rounded border border-input px-2 py-0.5 text-[11px] font-medium text-muted-foreground hover:border-primary hover:text-foreground"
                >
                  {preset.replace(/, /g, "/")}
                </button>
              ))}
            </div>
          </div>
          <Input
            id="qa-sizes"
            value={sizes}
            onChange={(e) => setSizes(e.target.value)}
            placeholder="Leave empty if one-size, or e.g. M, L, XL, 2XL, 3XL"
          />
        </div>

        <div className="space-y-2">
          <Label>Photos</Label>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-3 py-2 text-sm font-medium hover:bg-accent">
              {uploading ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" />}
              Upload photos
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => handleUpload(e.target.files)}
              />
            </label>
            <div className="flex flex-1 min-w-[220px] gap-2">
              <Input
                value={imageUrlInput}
                onChange={(e) => setImageUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addImageUrls();
                  }
                }}
                placeholder="Or paste Dropzawy image URL(s)…"
              />
              <Button type="button" variant="outline" onClick={addImageUrls}>
                <Plus className="size-4" /> Add
              </Button>
            </div>
          </div>
          {images.length > 0 && (
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
              {images.map((url, i) => (
                <div
                  key={url + i}
                  className="group relative aspect-square overflow-hidden rounded-lg border bg-muted"
                >
                  <ObjectImg value={url} alt="" className="size-full object-cover" />
                  {i === 0 && (
                    <Badge className="absolute left-1 top-1 px-1.5 py-0 text-[10px]">Main</Badge>
                  )}
                  <button
                    type="button"
                    aria-label="Remove photo"
                    onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                    className="absolute right-1 top-1 grid size-6 place-items-center rounded-full bg-black/70 text-white"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="qa-desc">Description</Label>
          <Textarea
            id="qa-desc"
            rows={4}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Paste description from Dropzawy — spacing and summary are cleaned automatically."
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="qa-url">Dropzawy product link (optional)</Label>
          <Input
            id="qa-url"
            value={supplierUrl}
            onChange={(e) => setSupplierUrl(e.target.value)}
            placeholder="https://dropzawy.com/en/dropshipping-dashboard/products/..."
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
            <Switch checked={publishNow} onCheckedChange={setPublishNow} />
            <span>{publishNow ? "Publish live right away" : "Save as draft"}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => submit(true)}
            >
              Save & add another
            </Button>
            <Button type="button" disabled={saving} onClick={() => submit(false)}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" />
              ) : publishNow ? (
                <Rocket className="size-4" />
              ) : (
                <Save className="size-4" />
              )}
              {publishNow ? "Publish product" : "Save draft"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
