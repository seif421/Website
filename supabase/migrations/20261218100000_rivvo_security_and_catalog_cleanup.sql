-- 1. Security hardening: remove unused legacy US/PayPal order RPC & revoke anon access on admin/staff RPCs
DROP FUNCTION IF EXISTS public.create_order(jsonb, text, jsonb);

REVOKE EXECUTE ON FUNCTION public.admin_get_store_settings() FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_delivery_fee(text, numeric) FROM anon;
REVOKE EXECUTE ON FUNCTION public.admin_set_store_setting(text, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.claim_support_reply(uuid, text) FROM anon;
REVOKE EXECUTE ON FUNCTION public.release_support_reply(uuid) FROM anon;
REVOKE EXECUTE ON FUNCTION public.claim_welcome_email() FROM anon;
REVOKE EXECUTE ON FUNCTION public.release_welcome_email() FROM anon;

ALTER FUNCTION private.tg_site_content_touch() SET search_path = '';

-- Ensure storefront visitors can read active variants (RLS enforces is_active = true)
GRANT SELECT ON public.product_variants TO anon, authenticated;

-- 2. Drop duplicate indexes
DROP INDEX IF EXISTS public.page_views_created_idx;
DROP INDEX IF EXISTS public.idx_products_brand;
DROP INDEX IF EXISTS public.idx_products_category;

-- 3. Deactivate the literal "test" category
UPDATE public.categories
SET is_active = false
WHERE slug = 't' AND lower(name) = 'test';

-- 4. Clean raw hyphenated Dropzawy product names
UPDATE public.products SET name = 'Anti-Theft Waterproof Crossbody Sling Backpack'
WHERE slug = 'anti-theft-waterproof-crossbody-sling-backpack-2-de57f' AND name = 'Anti theft-waterproof-crossbody-sling-backpack-2';

UPDATE public.products SET name = 'Standard GM-06 Gaming Headphone - Black'
WHERE slug = 'standard-gm-06-gaming-headphone-black-syhx9' AND name = 'Standard-gm-06-gaming-headphone-black';

UPDATE public.products SET name = 'Standard GM-08 Gaming Headphone - Black'
WHERE slug = 'standard-gm-08-gaming-headphone-black-jo7t8' AND name = 'Standard-gm-08-gaming-headphone-black';

UPDATE public.products SET name = 'Two-Tier Leather Jewelry Organizer Box with Lock'
WHERE slug = 'two-tier-leather-jewelry-organizer-box-with-lock-mdzav' AND name = 'Two-tier-leather-jewelry-organizer-box-with-lock';

-- 5. Remove watermarked stock promo images from homepage promo cards so clean branded cards render
UPDATE public.site_content
SET value = jsonb_set(
  jsonb_set(value, '{promos,0,image}', '""'::jsonb, false),
  '{promos,1,image}', '""'::jsonb, false
)
WHERE key = 'home'
  AND value->'promos'->0->>'image' = 'site/ba010a9c-04c4-4614-95ec-77e30306df65.webp'
  AND value->'promos'->1->>'image' = 'site/f8d3e14a-af1d-44f2-bb86-30eda146c99f.webp';

-- 6. Populate size variants for Dropzawy hoodies whose description lists explicit sizes
INSERT INTO public.product_variants (product_id, name, options, stock, is_active, position)
SELECT p.id, s.sz, jsonb_build_object('Size', s.sz), 10, true, s.pos
FROM public.products p
CROSS JOIN (VALUES ('M', 1), ('L', 2), ('XL', 3), ('2XL', 4), ('3XL', 5)) AS s(sz, pos)
WHERE p.slug IN (
  'mens-hoodie-with-slanted-zipper-summer-melton-fabric-mml26',
  'milton-mens-zip-hoodie-fjnrs'
)
AND NOT EXISTS (
  SELECT 1 FROM public.product_variants pv WHERE pv.product_id = p.id
);

INSERT INTO public.product_variants (product_id, name, options, stock, is_active, position)
SELECT p.id, s.sz, jsonb_build_object('Size', s.sz), 10, true, s.pos
FROM public.products p
CROSS JOIN (VALUES ('M', 1), ('L', 2), ('XL', 3), ('2XL', 4), ('3XL', 5), ('4XL', 6)) AS s(sz, pos)
WHERE p.slug IN (
  'hoodie-milton-cotton-cy3wm',
  'men-s-melton-cotton-hoodie-jy39n',
  'men-s-padded-faux-leather-hoodie-with-fur-bmlij'
)
AND NOT EXISTS (
  SELECT 1 FROM public.product_variants pv WHERE pv.product_id = p.id
);
