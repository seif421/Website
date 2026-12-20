-- =============================================================================
-- Rivvo Voucher Fixes & Egypt COD Guardrails (READY FOR FOUNDER REVIEW)
-- Date: 2026-12-20
--
-- DO NOT APPLY BLINDLY — review and test in a rolled-back transaction first:
--   BEGIN;
--   ... paste this file ...
--   ROLLBACK;
-- Then apply in Supabase SQL Editor when approved.
--
-- What this migration fixes (CFO + COO P0):
--   1. Enforces `coupons.max_discount` cap on percentage vouchers.
--   2. Enforces `coupons.max_uses_per_user` (for signed-in users by user_id AND
--      for guest COD buyers by normalized email or phone).
--   3. Enforces `coupons.applies_to` ('all', 'products', 'categories', 'customers')
--      against the actual cart line items (products / categories / subcategories).
--   4. Evaluates `free_shipping_over` AFTER subtracting the voucher discount
--      (fixes the double-stacking trap where a pre-discount subtotal unlocked
--      free shipping even though the post-voucher net subtotal fell below threshold).
--   5. Preserves Guest Checkout (user_id NULL allowed, 3 pending/hr per phone & email)
--      and auto-tags high-value COD orders (>= 2,500 EGP) with 'high-value-cod'.
-- =============================================================================

-- Helper: compute Egypt governorate delivery fee against POST-DISCOUNT net subtotal.
CREATE OR REPLACE FUNCTION private.shipping_fee_eg(p_gov text, p_net_subtotal numeric)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_gov text := nullif(btrim(coalesce(p_gov, '')), '');
  v_fee numeric;
  v_free text;
BEGIN
  IF v_gov IS NOT NULL THEN
    SELECT fee INTO v_fee FROM private.delivery_zones WHERE governorate = v_gov;
    IF v_fee IS NULL THEN
      RAISE EXCEPTION 'Please choose your governorate.';
    END IF;
    v_free := private.cfg('free_shipping_over');
    IF v_free IS NOT NULL AND v_free <> '' AND greatest(0, coalesce(p_net_subtotal, 0)) >= v_free::numeric THEN
      v_fee := 0;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'shipping', coalesce(v_fee, 0),
    'shipping_known', v_fee IS NOT NULL
  );
END;
$$;

-- Remove old 2-arg signature so callers never hit overload ambiguity.
DROP FUNCTION IF EXISTS private.coupon_discount(text, numeric);

-- Validates a voucher and computes its discount against eligible cart lines.
-- Enforces: active window, max_uses, min_order_amount, max_discount, max_uses_per_user, applies_to.
CREATE OR REPLACE FUNCTION private.coupon_discount(
  p_code text,
  p_subtotal numeric,
  p_lines jsonb DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  c public.coupons%ROWTYPE;
  v_eligible numeric := 0;
  v_used_by_buyer int := 0;
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(regexp_replace(regexp_replace(coalesce(p_phone, ''), '[\s\-]', '', 'g'), '^(\+?20)', '0'), '');
  v_uid uuid := auth.uid();
  d numeric;
BEGIN
  SELECT * INTO c FROM public.coupons WHERE upper(code) = upper(btrim(coalesce(p_code, '')));
  IF NOT FOUND OR NOT c.is_active THEN
    RAISE EXCEPTION 'This voucher code is not valid.';
  END IF;
  IF c.starts_at IS NOT NULL AND c.starts_at > now() THEN
    RAISE EXCEPTION 'This voucher is not active yet.';
  END IF;
  IF c.expires_at IS NOT NULL AND c.expires_at < now() THEN
    RAISE EXCEPTION 'This voucher has expired.';
  END IF;
  IF c.max_uses IS NOT NULL AND c.used_count >= c.max_uses THEN
    RAISE EXCEPTION 'This voucher has already been used up.';
  END IF;

  -- Enforce per-customer usage limit (works for both signed-in and guest buyers).
  IF c.max_uses_per_user IS NOT NULL AND c.max_uses_per_user > 0 THEN
    IF v_uid IS NOT NULL OR v_email IS NOT NULL OR v_phone IS NOT NULL THEN
      SELECT count(*)::int INTO v_used_by_buyer
      FROM public.orders o
      WHERE upper(coalesce(o.coupon_code, '')) = upper(c.code)
        AND o.deleted_at IS NULL
        AND o.status::text NOT IN ('cancelled', 'failed_payment')
        AND (
          (v_uid IS NOT NULL AND o.user_id = v_uid)
          OR (v_email IS NOT NULL AND lower(o.email) = v_email)
          OR (v_phone IS NOT NULL AND o.phone = v_phone)
        );
      IF v_used_by_buyer >= c.max_uses_per_user THEN
        RAISE EXCEPTION 'You have already reached the usage limit for this voucher.';
      END IF;
    END IF;
  END IF;

  -- Enforce applies_to scope ('all', 'products', 'categories', 'customers').
  IF coalesce(c.applies_to, 'all') = 'all' THEN
    v_eligible := greatest(0, coalesce(p_subtotal, 0));
  ELSIF c.applies_to = 'customers' THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'Please sign in to use this customer-only voucher.';
    END IF;
    v_eligible := greatest(0, coalesce(p_subtotal, 0));
  ELSIF c.applies_to = 'products' THEN
    IF c.product_ids IS NULL OR cardinality(c.product_ids) = 0 OR p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
      RAISE EXCEPTION 'This voucher does not apply to the items in your cart.';
    END IF;
    SELECT coalesce(sum((l->>'unit_price')::numeric * (l->>'quantity')::int), 0)
    INTO v_eligible
    FROM jsonb_array_elements(p_lines) l
    WHERE (l->>'product_id')::uuid = ANY(c.product_ids);
    IF v_eligible <= 0 THEN
      RAISE EXCEPTION 'This voucher does not apply to the items in your cart.';
    END IF;
  ELSIF c.applies_to = 'categories' THEN
    IF c.category_ids IS NULL OR cardinality(c.category_ids) = 0 OR p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
      RAISE EXCEPTION 'This voucher does not apply to the categories in your cart.';
    END IF;
    SELECT coalesce(sum((l->>'unit_price')::numeric * (l->>'quantity')::int), 0)
    INTO v_eligible
    FROM jsonb_array_elements(p_lines) l
    JOIN public.products pr ON pr.id = (l->>'product_id')::uuid
    WHERE pr.category_id = ANY(c.category_ids)
       OR pr.subcategory_id = ANY(c.category_ids);
    IF v_eligible <= 0 THEN
      RAISE EXCEPTION 'This voucher does not apply to the categories in your cart.';
    END IF;
  ELSE
    RAISE EXCEPTION 'This voucher cannot be used at checkout.';
  END IF;

  -- Enforce minimum order threshold against eligible product subtotal.
  IF c.min_order_amount IS NOT NULL AND v_eligible < c.min_order_amount THEN
    RAISE EXCEPTION 'This voucher needs at least % EGP of eligible items.', c.min_order_amount;
  END IF;

  IF c.discount_type = 'percent' THEN
    d := round(v_eligible * least(greatest(c.discount_value, 0), 100) / 100, 2);
    -- Enforce optional max_discount cap on percentage vouchers.
    IF c.max_discount IS NOT NULL AND c.max_discount > 0 THEN
      d := least(d, c.max_discount);
    END IF;
  ELSIF c.discount_type = 'fixed' THEN
    d := least(greatest(c.discount_value, 0), v_eligible);
  ELSE
    RAISE EXCEPTION 'This voucher cannot be used at checkout.';
  END IF;

  d := least(greatest(round(coalesce(d, 0), 2), 0), greatest(0, coalesce(p_subtotal, 0)));
  RETURN jsonb_build_object('id', c.id, 'code', c.code, 'discount', d);
END;
$$;

-- Checkout quote: computes voucher discount FIRST, then evaluates free_shipping_over on (subtotal - discount).
CREATE OR REPLACE FUNCTION public.quote_order_coupon_eg(
  p_items jsonb,
  p_governorate text DEFAULT NULL,
  p_coupon text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  q jsonb;
  cd jsonb;
  v_sub numeric;
  v_disc numeric := 0;
  v_code text := NULL;
  v_net_sub numeric;
  v_ship jsonb;
BEGIN
  q := private.price_cart(p_items);
  v_sub := (q->>'subtotal')::numeric;

  IF coalesce(btrim(p_coupon), '') <> '' THEN
    cd := private.coupon_discount(p_coupon, v_sub, q->'lines', NULL, NULL);
    v_disc := (cd->>'discount')::numeric;
    v_code := cd->>'code';
  END IF;

  v_net_sub := greatest(0, v_sub - v_disc);
  -- Free shipping threshold is ALWAYS evaluated AFTER voucher discount.
  v_ship := private.shipping_fee_eg(p_governorate, v_net_sub);

  RETURN q || v_ship || jsonb_build_object(
    'tax', 0,
    'discount', v_disc,
    'coupon_code', v_code,
    'total', v_net_sub + (v_ship->>'shipping')::numeric
  );
END;
$$;

-- Guest-enabled COD order creation with fixed voucher validation, post-discount shipping,
-- per-phone/per-email hourly rate limits, cod_max_total check, and high-value COD tagging.
CREATE OR REPLACE FUNCTION public.create_cod_order(p_items jsonb, p_customer jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  q jsonb;
  v_ship jsonb;
  v_id uuid;
  v_number text;
  l jsonb;
  v_phone text;
  v_gov text;
  v_max text;
  v_email text;
  v_addr jsonb;
  v_coupon text;
  v_sub numeric;
  v_disc numeric := 0;
  v_code text := NULL;
  v_net_sub numeric;
  v_total numeric;
  v_tags text[];
  cd jsonb;
BEGIN
  v_phone := regexp_replace(coalesce(p_customer->>'phone', ''), '[\s\-]', '', 'g');
  v_phone := regexp_replace(v_phone, '^(\+?20)', '0');
  IF v_phone !~ '^01[0125][0-9]{8}$' THEN
    RAISE EXCEPTION 'Please enter a valid Egyptian mobile number, for example 01012345678.';
  END IF;
  IF char_length(btrim(coalesce(p_customer->>'full_name', ''))) < 3 THEN
    RAISE EXCEPTION 'Please enter your full name.';
  END IF;
  IF char_length(btrim(coalesce(p_customer->>'city', ''))) < 2 THEN
    RAISE EXCEPTION 'Please enter your city or area.';
  END IF;
  IF char_length(btrim(coalesce(p_customer->>'line1', ''))) < 6 THEN
    RAISE EXCEPTION 'Please enter your street, building and apartment.';
  END IF;
  IF char_length(p_customer::text) > 1500 THEN
    RAISE EXCEPTION 'Details are too long.';
  END IF;
  v_gov := btrim(coalesce(p_customer->>'governorate', ''));
  IF v_gov = '' THEN
    RAISE EXCEPTION 'Please choose your governorate.';
  END IF;
  v_email := lower(btrim(coalesce(p_customer->>'email', '')));
  IF v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Please enter a valid email address. We send your order confirmation there.';
  END IF;

  -- Anti-abuse guardrails for guest + signed-in COD orders (3 pending/hour per phone and per email).
  IF (SELECT count(*) FROM public.orders WHERE phone = v_phone AND status = 'pending' AND created_at > now() - interval '1 hour') >= 3 THEN
    RAISE EXCEPTION 'You already have orders waiting for confirmation. We will call you shortly.';
  END IF;
  IF (SELECT count(*) FROM public.orders WHERE lower(email) = v_email AND status = 'pending' AND created_at > now() - interval '1 hour') >= 3 THEN
    RAISE EXCEPTION 'You already have orders waiting for confirmation. We will call you shortly.';
  END IF;

  -- Step 1: Price cart products server-side.
  q := private.price_cart(p_items);
  v_sub := (q->>'subtotal')::numeric;

  -- Step 2: Validate and apply optional voucher (enforcing max_discount, max_uses_per_user, applies_to).
  v_coupon := nullif(btrim(coalesce(p_customer->>'coupon', '')), '');
  IF v_coupon IS NOT NULL THEN
    cd := private.coupon_discount(v_coupon, v_sub, q->'lines', v_email, v_phone);
    UPDATE public.coupons
    SET used_count = used_count + 1
    WHERE id = (cd->>'id')::uuid
      AND (max_uses IS NULL OR used_count < max_uses);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'This voucher has already been used up.';
    END IF;
    v_disc := (cd->>'discount')::numeric;
    v_code := cd->>'code';
  END IF;

  -- Step 3: Calculate delivery fee AFTER subtracting voucher discount (no double-stacking).
  v_net_sub := greatest(0, v_sub - v_disc);
  v_ship := private.shipping_fee_eg(v_gov, v_net_sub);
  v_total := v_net_sub + (v_ship->>'shipping')::numeric;

  -- Step 4: Enforce COD maximum order total guardrail.
  v_max := private.cfg('cod_max_total');
  IF v_max IS NOT NULL AND v_max <> '' AND v_total > v_max::numeric THEN
    RAISE EXCEPTION 'Cash on delivery is available for orders up to % EGP. Please reduce your cart or contact us.', v_max;
  END IF;

  v_addr := jsonb_build_object(
    'full_name', btrim(p_customer->>'full_name'),
    'phone', v_phone,
    'governorate', v_gov,
    'city', btrim(p_customer->>'city'),
    'line1', btrim(p_customer->>'line1'),
    'line2', nullif(btrim(coalesce(p_customer->>'line2', '')), ''),
    'country', 'EG'
  );

  v_tags := ARRAY['cod', 'needs-confirmation'];
  IF v_total >= 2500 THEN
    v_tags := array_append(v_tags, 'high-value-cod');
  END IF;

  INSERT INTO public.orders (
    user_id, email, phone, status, payment_status,
    subtotal, discount, coupon_code, tax, shipping, total,
    shipping_address, billing_address, payment_method, shipping_method, notes, tags
  )
  VALUES (
    auth.uid(), v_email, v_phone, 'pending', 'pending',
    v_sub, v_disc, v_code, 0, (v_ship->>'shipping')::numeric, v_total,
    v_addr, v_addr, 'cod', 'standard', nullif(btrim(coalesce(p_customer->>'notes', '')), ''), v_tags
  )
  RETURNING id, order_number INTO v_id, v_number;

  FOR l IN SELECT * FROM jsonb_array_elements(q->'lines') LOOP
    INSERT INTO public.order_items (order_id, product_id, product_name, product_sku, unit_price, quantity, subtotal)
    VALUES (
      v_id,
      (l->>'product_id')::uuid,
      l->>'name',
      l->>'sku',
      (l->>'unit_price')::numeric,
      (l->>'quantity')::int,
      (l->>'unit_price')::numeric * (l->>'quantity')::int
    );
  END LOOP;

  RETURN jsonb_build_object('order_number', v_number, 'total', v_total);
END;
$$;

-- Optional CFO/COO COD Risk Guardrail: uncomment the line below when ready to cap COD orders at 3,000 EGP
-- (or change it directly anytime in Admin > Delivery fees).
-- UPDATE private.store_config SET value = '3000' WHERE key = 'cod_max_total';

-- Helpful index for fast per-buyer voucher usage checks on guest + signed-in orders.
CREATE INDEX IF NOT EXISTS idx_orders_coupon_code_upper
  ON public.orders (upper(coupon_code))
  WHERE coupon_code IS NOT NULL AND deleted_at IS NULL;

-- Permissions: keep private helpers strictly locked down; expose public checkout RPCs to anon + authenticated.
REVOKE ALL ON FUNCTION private.shipping_fee_eg(text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.coupon_discount(text, numeric, jsonb, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.quote_order_coupon_eg(jsonb, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_cod_order(jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.quote_order_coupon_eg(jsonb, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_cod_order(jsonb, jsonb) TO anon, authenticated;
