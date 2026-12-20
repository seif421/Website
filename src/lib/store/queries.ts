// Read-only storefront queries. Visitors (not logged in) can only read products that are
// active, not deleted, and have status "published"; the database enforces the first two.

import { supabase } from "@/integrations/supabase/client";
import { getLang } from "@/lib/i18n/lang";
import { pricing, toImages, toSpecs, toStringList, type Spec } from "./format";

export const PAGE_SIZE = 12;
export const SORTS = ["featured", "newest", "price-asc", "price-desc", "rating"] as const;
export type SortKey = (typeof SORTS)[number];

export type Category = { id: string; name: string; slug: string; parent_id: string | null };

export type StoreProduct = {
  id: string;
  slug: string;
  name: string;
  shortDescription: string | null;
  image: string | null;
  price: number;
  compareAt: number | null;
  discountPct: number;
  rating: number;
  reviewCount: number;
  isBestSeller: boolean;
  isNew: boolean;
  categoryName: string | null;
  inStock: boolean;
  hasVariants?: boolean;
};

export type ProductVariant = {
  id: string;
  name: string;
  price: number | null;
  salePrice: number | null;
  stock: number;
  image: string | null;
};

type ListRow = {
  id: string;
  slug: string;
  name: string;
  name_ar?: string | null;
  short_description_ar?: string | null;
  short_description: string | null;
  images: unknown;
  price: number | null;
  sale_price: number | null;
  compare_at_price: number | null;
  rating: number | null;
  review_count: number | null;
  is_best_seller: boolean | null;
  is_new_arrival: boolean | null;
  category_id: string | null;
};

const LIST_COLS =
  "id, slug, name, name_ar, short_description, short_description_ar, images, price, sale_price, compare_at_price, rating, review_count, is_best_seller, is_new_arrival, category_id";

type StockInfo = { available: number; allowBackorder: boolean; lowThreshold: number };

async function fetchStock(ids: string[]): Promise<Map<string, StockInfo>> {
  const map = new Map<string, StockInfo>();
  if (ids.length === 0) return map;
  const { data } = await supabase
    .from("inventory")
    .select("product_id, stock, reserved, allow_backorder, low_stock_threshold")
    .in("product_id", ids);
  for (const r of (data ?? []) as {
    product_id: string;
    stock: number | null;
    reserved: number | null;
    allow_backorder: boolean | null;
    low_stock_threshold: number | null;
  }[]) {
    const prev = map.get(r.product_id);
    map.set(r.product_id, {
      available: (prev?.available ?? 0) + Math.max(0, (r.stock ?? 0) - (r.reserved ?? 0)),
      allowBackorder: (prev?.allowBackorder ?? false) || r.allow_backorder === true,
      lowThreshold: r.low_stock_threshold ?? 5,
    });
  }
  return map;
}

function isInStock(stock: StockInfo | undefined): boolean {
  // Dropshipped items may have no inventory row yet; treat those as available.
  if (!stock) return true;
  return stock.available > 0 || stock.allowBackorder;
}

async function fetchVariantProductIds(ids: string[]): Promise<Set<string>> {
  const set = new Set<string>();
  if (ids.length === 0) return set;
  const { data } = await supabase
    .from("product_variants")
    .select("product_id")
    .in("product_id", ids)
    .eq("is_active", true);
  for (const r of (data ?? []) as { product_id: string }[]) set.add(r.product_id);
  return set;
}

function toStoreProduct(
  row: ListRow,
  categories: Map<string, string>,
  stock: Map<string, StockInfo>,
  ar = false,
  variantIds?: Set<string>,
): StoreProduct {
  const p = pricing(row);
  return {
    id: row.id,
    slug: row.slug,
    name: (ar && row.name_ar) || row.name,
    shortDescription: (ar && row.short_description_ar) || row.short_description,
    image: toImages(row.images)[0] ?? null,
    price: p.price,
    compareAt: p.compareAt,
    discountPct: p.discountPct,
    rating: Number(row.rating ?? 0),
    reviewCount: row.review_count ?? 0,
    isBestSeller: row.is_best_seller === true,
    isNew: row.is_new_arrival === true,
    categoryName: row.category_id ? (categories.get(row.category_id) ?? null) : null,
    inStock: isInStock(stock.get(row.id)),
    hasVariants: variantIds ? variantIds.has(row.id) : false,
  };
}

export async function fetchCategories(): Promise<Category[]> {
  const ar = (await getLang()) === "ar";
  const [{ data, error }, { data: prods, error: prodsError }] = await Promise.all([
    supabase
      .from("categories")
      .select("id, name, name_ar, slug, parent_id")
      .eq("is_active", true)
      .is("deleted_at", null)
      .order("sort_order", { ascending: true }),
    supabase
      .from("products")
      .select("category_id, subcategory_id")
      .eq("is_active", true)
      .eq("status", "published")
      .is("deleted_at", null)
      .limit(2000),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as (Category & { name_ar?: string | null })[];
  const nonEmpty = new Set<string>();
  if (!prodsError) {
    for (const p of (prods ?? []) as { category_id: string | null; subcategory_id: string | null }[]) {
      if (p.category_id) nonEmpty.add(p.category_id);
      if (p.subcategory_id) nonEmpty.add(p.subcategory_id);
    }
    const parentById = new Map<string, string | null>(rows.map((c) => [c.id, c.parent_id]));
    for (const id of [...nonEmpty]) {
      const seen = new Set<string>([id]);
      let parent = parentById.get(id) ?? null;
      while (parent && !seen.has(parent)) {
        seen.add(parent);
        nonEmpty.add(parent);
        parent = parentById.get(parent) ?? null;
      }
    }
  }
  return rows
    .filter((c) => Boolean(prodsError) || nonEmpty.has(c.id))
    .map((c) => ({
      id: c.id,
      name: (ar && c.name_ar) || c.name,
      slug: c.slug,
      parent_id: c.parent_id,
    }));
}

function published() {
  return supabase
    .from("products")
    .select(LIST_COLS, { count: "exact" })
    .eq("is_active", true)
    .eq("status", "published")
    .is("deleted_at", null);
}

async function hydrate(rows: ListRow[], categories: Category[]): Promise<StoreProduct[]> {
  const ar = (await getLang()) === "ar";
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const ids = rows.map((r) => r.id);
  const [stock, variantIds] = await Promise.all([fetchStock(ids), fetchVariantProductIds(ids)]);
  return rows.map((r) => toStoreProduct(r, names, stock, ar, variantIds));
}

// Characters that have a meaning inside a PostgREST filter string.
function sanitizeSearch(term: string): string {
  return term
    .replace(/[%,()*\\"'`:;]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export type ShopParams = {
  q?: string;
  category?: string;
  sort?: SortKey;
  min?: number;
  max?: number;
  page?: number;
  /** Only products that are on sale. */
  deals?: boolean;
};

export type ShopResult = {
  products: StoreProduct[];
  categories: Category[];
  activeCategory: Category | null;
  total: number;
  page: number;
  pageCount: number;
};

export async function fetchShop(params: ShopParams): Promise<ShopResult> {
  const categories = await fetchCategories();
  const page = Math.max(1, params.page ?? 1);
  const activeCategory = params.category
    ? (categories.find((c) => c.slug === params.category) ?? null)
    : null;

  if (params.category && !activeCategory) {
    return { products: [], categories, activeCategory: null, total: 0, page: 1, pageCount: 1 };
  }

  let query = published();

  if (activeCategory) {
    const ids = [
      activeCategory.id,
      ...categories.filter((c) => c.parent_id === activeCategory.id).map((c) => c.id),
    ];
    const list = ids.join(",");
    query = query.or(`category_id.in.(${list}),subcategory_id.in.(${list})`);
  }

  const term = params.q ? sanitizeSearch(params.q) : "";
  if (term) {
    query = query.or(
      `name.ilike.%${term}%,name_ar.ilike.%${term}%,short_description.ilike.%${term}%,search_keywords.ilike.%${term}%`,
    );
  }
  if (params.min != null) query = query.gte("price", params.min);
  if (params.max != null) query = query.lte("price", params.max);

  switch (params.sort) {
    case "newest":
      query = query.order("created_at", { ascending: false });
      break;
    case "price-asc":
      query = query.order("price", { ascending: true });
      break;
    case "price-desc":
      query = query.order("price", { ascending: false });
      break;
    case "rating":
      query = query
        .order("rating", { ascending: false, nullsFirst: false })
        .order("review_count", { ascending: false });
      break;
    default:
      query = query
        .order("is_featured", { ascending: false })
        .order("created_at", { ascending: false });
  }

  if (params.deals) {
    // Sale prices are worked out in code (see pricing()), so fetch the products that could be on sale and filter here.
    query = query.or("sale_price.not.is.null,compare_at_price.not.is.null");
    const { data: all, error: dealsError } = await query.range(0, 499);
    if (dealsError) throw new Error(dealsError.message);
    let list = await hydrate((all ?? []) as unknown as ListRow[], categories);
    list = list.filter((p) => p.discountPct > 0);
    if (!params.sort || params.sort === "featured") list.sort((a, b) => b.discountPct - a.discountPct);
    const dealStart = (page - 1) * PAGE_SIZE;
    return {
      products: list.slice(dealStart, dealStart + PAGE_SIZE),
      categories,
      activeCategory,
      total: list.length,
      page,
      pageCount: Math.max(1, Math.ceil(list.length / PAGE_SIZE)),
    };
  }

  const from = (page - 1) * PAGE_SIZE;
  const { data, count, error } = await query.range(from, from + PAGE_SIZE - 1);
  if (error) throw new Error(error.message);

  const total = count ?? 0;
  return {
    products: await hydrate((data ?? []) as unknown as ListRow[], categories),
    categories,
    activeCategory,
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

/** Products for the homepage: best sellers, trending, featured, and highest rated first. */
export async function fetchFeatured(limit = 4): Promise<StoreProduct[]> {
  const categories = await fetchCategories();
  const { data, error } = await published()
    .order("is_best_seller", { ascending: false })
    .order("is_trending", { ascending: false })
    .order("is_featured", { ascending: false })
    .order("rating", { ascending: false, nullsFirst: false })
    .order("review_count", { ascending: false })
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(error.message);
  return hydrate((data ?? []) as unknown as ListRow[], categories);
}

/** Published products for a list of ids (used by the wishlist). */
export async function fetchProductsByIds(ids: string[]): Promise<StoreProduct[]> {
  if (ids.length === 0) return [];
  const categories = await fetchCategories();
  const { data, error } = await published().in("id", ids.slice(0, 100));
  if (error) throw new Error(error.message);
  return hydrate((data ?? []) as unknown as ListRow[], categories);
}

export async function fetchNewest(limit = 12): Promise<StoreProduct[]> {
  const categories = await fetchCategories();
  const { data, error } = await published().order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return hydrate((data ?? []) as unknown as ListRow[], categories);
}

/** In-stock recommended products for the cart cross-sell row, excluding items already in the cart. */
export async function fetchRecommendedProducts(
  excludeIds: string[],
  limit = 4,
): Promise<StoreProduct[]> {
  const exclude = new Set(excludeIds);
  const poolSize = Math.min(36, Math.max(limit * 4, exclude.size + limit + 6));
  const candidates = await fetchFeatured(poolSize);
  return candidates.filter((p) => p.inStock && !exclude.has(p.id)).slice(0, limit);
}

export type HomeRows = {
  bestSellers: StoreProduct[];
  newest: StoreProduct[];
  deals: StoreProduct[];
};

/** Product rows for the homepage. A row is simply left out when it has no products. */
export async function fetchHomeRows(): Promise<HomeRows> {
  const [categories, bestPoolRes, newestRes, dealRes] = await Promise.all([
    fetchCategories(),
    published()
      .order("is_best_seller", { ascending: false })
      .order("is_trending", { ascending: false })
      .order("is_featured", { ascending: false })
      .order("rating", { ascending: false, nullsFirst: false })
      .order("review_count", { ascending: false })
      .order("created_at", { ascending: true })
      .limit(36),
    published().order("created_at", { ascending: false }).limit(12),
    published().or("sale_price.not.is.null,compare_at_price.not.is.null").range(0, 499),
  ]);
  if (bestPoolRes.error) throw new Error(bestPoolRes.error.message);
  if (newestRes.error) throw new Error(newestRes.error.message);

  const bestRows = (bestPoolRes.data ?? []) as unknown as ListRow[];
  const newestRows = (newestRes.data ?? []) as unknown as ListRow[];
  const dealRows = (dealRes.data ?? []) as unknown as ListRow[];

  // Hydrate all unique homepage rows in a single batched stock + variants lookup.
  const uniqueRows = new Map<string, ListRow>();
  for (const r of [...bestRows, ...newestRows, ...dealRows]) {
    if (!uniqueRows.has(r.id)) uniqueRows.set(r.id, r);
  }
  const hydrated = await hydrate([...uniqueRows.values()], categories);
  const byId = new Map(hydrated.map((p) => [p.id, p]));

  const newest = newestRows.map((r) => byId.get(r.id)).filter((p): p is StoreProduct => Boolean(p));
  const deals = dealRows
    .map((r) => byId.get(r.id))
    .filter((p): p is StoreProduct => p != null && p.discountPct > 0)
    .sort((a, b) => b.discountPct - a.discountPct)
    .slice(0, 12);

  const bestPool = bestRows.map((r) => byId.get(r.id)).filter((p): p is StoreProduct => Boolean(p));
  const newestIds = new Set(newest.map((p) => p.id));
  const dealIds = new Set(deals.map((p) => p.id));

  // Keep Best Sellers genuinely distinct from New Arrivals (and prefer fresh items not already in Deals).
  const picked: StoreProduct[] = [];
  const pickedIds = new Set<string>();
  const addFrom = (list: StoreProduct[]) => {
    for (const p of list) {
      if (picked.length >= 12) break;
      if (pickedIds.has(p.id)) continue;
      picked.push(p);
      pickedIds.add(p.id);
    }
  };

  addFrom(bestPool.filter((p) => p.isBestSeller && !newestIds.has(p.id)));
  addFrom(bestPool.filter((p) => !newestIds.has(p.id) && !dealIds.has(p.id)));
  addFrom(bestPool.filter((p) => !newestIds.has(p.id)));
  // Only backfill with overlap if the total catalog is tiny (< 16 products).
  if (picked.length < 4) {
    addFrom(bestPool.filter((p) => p.isBestSeller));
    addFrom(bestPool);
  }

  return { bestSellers: picked, newest, deals };
}

export type Review = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  createdAt: string;
};

export type ProductDetail = StoreProduct & {
  description: string | null;
  features: string[];
  specs: Spec[];
  images: string[];
  variants: ProductVariant[];
  sku: string | null;
  warranty: string | null;
  metaTitle: string | null;
  metaDescription: string | null;
  availableUnits: number | null;
  lowStockThreshold: number;
  categorySlug: string | null;
  brandName: string | null;
};

export type ProductPageData = {
  product: ProductDetail;
  related: StoreProduct[];
  reviews: Review[];
};

const DETAIL_COLS = `${LIST_COLS}, description_ar, description, features, specs, sku, warranty, meta_title, meta_description, brand_id`;

type DetailRow = ListRow & {
  description_ar?: string | null;
  description: string | null;
  features: unknown;
  specs: unknown;
  sku: string | null;
  warranty: string | null;
  meta_title: string | null;
  meta_description: string | null;
  brand_id: string | null;
};

export async function fetchProductPage(slug: string): Promise<ProductPageData | null> {
  const { data, error } = await supabase
    .from("products")
    .select(DETAIL_COLS)
    .eq("slug", slug)
    .eq("is_active", true)
    .eq("status", "published")
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const row = data as unknown as DetailRow;

  const [categories, brandRes, stock, reviewsRes, variantsRes] = await Promise.all([
    fetchCategories(),
    row.brand_id
      ? supabase.from("brands").select("name").eq("id", row.brand_id).maybeSingle()
      : Promise.resolve({ data: null }),
    fetchStock([row.id]),
    supabase
      .from("reviews")
      .select("id, rating, title, body, created_at")
      .eq("product_id", row.id)
      .eq("is_approved", true)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("product_variants")
      .select("id, name, price, sale_price, stock, image_url")
      .eq("product_id", row.id)
      .eq("is_active", true)
      .order("position", { ascending: true }),
  ]);

  const variants: ProductVariant[] = (
    (variantsRes.data ?? []) as {
      id: string;
      name: string;
      price: number | null;
      sale_price: number | null;
      stock: number | null;
      image_url: string | null;
    }[]
  ).map((v) => ({
    id: v.id,
    name: v.name,
    price: v.price != null ? Number(v.price) : null,
    salePrice: v.sale_price != null ? Number(v.sale_price) : null,
    stock: v.stock ?? 0,
    image: v.image_url ? toImages([v.image_url])[0] ?? null : null,
  }));

  const category = categories.find((c) => c.id === row.category_id) ?? null;
  const ar = (await getLang()) === "ar";
  const base = toStoreProduct(
    row,
    new Map(categories.map((c) => [c.id, c.name])),
    stock,
    ar,
    variants.length > 0 ? new Set([row.id]) : undefined,
  );
  const info = stock.get(row.id);

  let related: StoreProduct[] = [];
  if (row.category_id) {
    const rel = await published()
      .eq("category_id", row.category_id)
      .neq("id", row.id)
      .order("is_featured", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(4);
    related = await hydrate((rel.data ?? []) as unknown as ListRow[], categories);
  }

  const product: ProductDetail = {
    ...base,
    description: (ar && row.description_ar) || row.description,
    features: toStringList(row.features),
    specs: toSpecs(row.specs),
    images: toImages(row.images),
    variants,
    sku: row.sku,
    warranty: row.warranty,
    metaTitle: row.meta_title,
    metaDescription: row.meta_description,
    availableUnits: info ? info.available : null,
    lowStockThreshold: info?.lowThreshold ?? 5,
    categorySlug: category?.slug ?? null,
    brandName: (brandRes.data as { name: string } | null)?.name ?? null,
  };

  const reviews = (
    (reviewsRes.data ?? []) as {
      id: string;
      rating: number;
      title: string | null;
      body: string | null;
      created_at: string;
    }[]
  ).map((r) => ({
    id: r.id,
    rating: r.rating,
    title: r.title,
    body: r.body,
    createdAt: r.created_at,
  }));

  return { product, related, reviews };
}
