-- ============================================================================
-- Migration 0023: Baki (Bill is Pending) Option & Admin Toggle
-- Adds business_settings.baki_enabled (controlled from Admin Panel) and
-- invoices.is_baki so cashiers can mark bills as Baki (pending credit) during
-- generation, releasing the table when the full order is billed.
-- ============================================================================

ALTER TABLE public.business_settings
  ADD COLUMN IF NOT EXISTS baki_enabled boolean NOT NULL DEFAULT true;

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS is_baki boolean NOT NULL DEFAULT false;

-- 1. Update generate_invoice_from_order to accept p_is_baki
DROP FUNCTION IF EXISTS public.generate_invoice_from_order(
  uuid, uuid, text, numeric, text, text, text, uuid[], text
);
DROP FUNCTION IF EXISTS public.generate_invoice_from_order(
  uuid, uuid, text, numeric, text, text, text, uuid[], text, boolean
);

CREATE OR REPLACE FUNCTION public.generate_invoice_from_order(
  p_business_id uuid,
  p_order_id uuid,
  p_bill_scope text DEFAULT 'combined',
  p_discount_amount numeric DEFAULT 0,
  p_discount_reason text DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_order_item_ids uuid[] DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_is_baki boolean DEFAULT false
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_existing public.invoices;
  v_biz public.businesses;
  v_settings public.business_settings;
  v_table_number text;
  v_waiter_name text;
  v_customer_id uuid;
  v_inv_number text;
  v_inv public.invoices;
  v_sub numeric(12,2) := 0.00;
  v_tax numeric(12,2) := 0.00;
  v_items_total numeric(12,2) := 0.00;
  v_discount numeric(12,2) := round(COALESCE(p_discount_amount, 0), 2);
  v_service_charge numeric(12,2) := 0.00;
  v_final_total numeric(12,2);
  v_item_count integer := 0;
  v_remaining_unbilled integer := 0;
  v_biz_snapshot jsonb;
  v_gst_enabled boolean := true;
  v_discount_enabled boolean := true;
  v_baki_enabled boolean := true;
  v_is_baki boolean := COALESCE(p_is_baki, false);
BEGIN
  IF NOT public.has_permission(p_business_id, 'billing.generate') THEN
    RAISE EXCEPTION 'Permission denied to generate bills';
  END IF;

  IF p_bill_scope NOT IN ('food', 'liquor', 'combined') THEN
    RAISE EXCEPTION 'Invalid bill scope: %', p_bill_scope;
  END IF;

  IF v_discount < 0 THEN
    RAISE EXCEPTION 'Discount amount cannot be negative';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.invoices
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key AND deleted_at IS NULL;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Cannot bill a cancelled order';
  END IF;

  SELECT * INTO v_biz FROM public.businesses WHERE id = p_business_id;
  SELECT * INTO v_settings FROM public.business_settings WHERE business_id = p_business_id;

  v_gst_enabled := COALESCE(v_settings.gst_enabled, true);
  v_discount_enabled := COALESCE(v_settings.discount_enabled, true);
  v_baki_enabled := COALESCE(v_settings.baki_enabled, true);

  IF v_is_baki AND NOT v_baki_enabled THEN
    RAISE EXCEPTION 'Baki (pending bill) option is disabled for this hotel';
  END IF;

  IF v_discount > 0 AND NOT v_discount_enabled THEN
    RAISE EXCEPTION 'Discounts are disabled for this hotel';
  END IF;

  IF v_discount > 0 AND NOT public.has_permission(p_business_id, 'billing.apply_discount') THEN
    RAISE EXCEPTION 'Permission denied to apply discounts';
  END IF;

  IF p_bill_scope = 'combined' AND NOT COALESCE(v_settings.allow_combined_food_liquor_bill, true) THEN
    IF EXISTS (
      SELECT 1 FROM public.order_items oi
      WHERE oi.order_id = p_order_id AND oi.is_cancelled = false AND oi.billing_category = 'food'
        AND NOT EXISTS (
          SELECT 1 FROM public.invoice_items ii
          JOIN public.invoices inv ON inv.id = ii.invoice_id
          WHERE ii.order_item_id = oi.id AND inv.deleted_at IS NULL AND inv.status NOT IN ('cancelled', 'refunded')
        )
    ) AND EXISTS (
      SELECT 1 FROM public.order_items oi
      WHERE oi.order_id = p_order_id AND oi.is_cancelled = false AND oi.billing_category = 'liquor'
        AND NOT EXISTS (
          SELECT 1 FROM public.invoice_items ii
          JOIN public.invoices inv ON inv.id = ii.invoice_id
          WHERE ii.order_item_id = oi.id AND inv.deleted_at IS NULL AND inv.status NOT IN ('cancelled', 'refunded')
        )
    ) THEN
      RAISE EXCEPTION 'Combined Food & Liquor billing is disabled in Business Settings. Generate separate Food and Liquor bills.';
    END IF;
  END IF;

  SELECT
    COUNT(*),
    COALESCE(SUM(oi.line_subtotal), 0.00),
    CASE WHEN v_gst_enabled THEN COALESCE(SUM(oi.line_tax), 0.00) ELSE 0.00 END,
    CASE WHEN v_gst_enabled THEN COALESCE(SUM(oi.line_total), 0.00) ELSE COALESCE(SUM(oi.line_subtotal), 0.00) END
  INTO v_item_count, v_sub, v_tax, v_items_total
  FROM public.order_items oi
  WHERE oi.order_id = p_order_id
    AND oi.is_cancelled = false
    AND (p_bill_scope = 'combined' OR oi.billing_category::text = p_bill_scope)
    AND (p_order_item_ids IS NULL OR oi.id = ANY(p_order_item_ids))
    AND NOT EXISTS (
      SELECT 1
      FROM public.invoice_items ii
      JOIN public.invoices inv ON inv.id = ii.invoice_id
      WHERE ii.order_item_id = oi.id
        AND inv.deleted_at IS NULL
        AND inv.status NOT IN ('cancelled', 'refunded')
    );

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'No unbilled items available for % bill on this order', p_bill_scope;
  END IF;

  IF v_discount > v_items_total THEN
    RAISE EXCEPTION 'Discount (₹%) cannot exceed billable total (₹%)', v_discount, v_items_total;
  END IF;

  v_service_charge := round(
    GREATEST(v_sub - v_discount, 0.00) * (COALESCE(v_settings.service_charge_percent, 0) / 100.0),
    2
  );
  v_final_total := GREATEST(round(v_items_total - v_discount + v_service_charge, 2), 0.00);

  v_customer_id := v_order.customer_id;
  IF NULLIF(trim(COALESCE(p_customer_phone, '')), '') IS NOT NULL THEN
    INSERT INTO public.customers (business_id, full_name, phone)
    VALUES (
      p_business_id,
      COALESCE(NULLIF(trim(COALESCE(p_customer_name, '')), ''), 'Walk-in Guest'),
      trim(p_customer_phone)
    )
    ON CONFLICT (business_id, phone) WHERE phone IS NOT NULL AND deleted_at IS NULL
    DO UPDATE SET
      full_name = COALESCE(NULLIF(trim(EXCLUDED.full_name), ''), public.customers.full_name),
      updated_at = now()
    RETURNING id INTO v_customer_id;

    UPDATE public.orders SET customer_id = v_customer_id WHERE id = p_order_id;
  ELSIF NULLIF(trim(COALESCE(p_customer_name, '')), '') IS NOT NULL AND v_customer_id IS NULL THEN
    INSERT INTO public.customers (business_id, full_name)
    VALUES (p_business_id, trim(p_customer_name))
    RETURNING id INTO v_customer_id;
    UPDATE public.orders SET customer_id = v_customer_id WHERE id = p_order_id;
  END IF;

  IF v_order.table_id IS NOT NULL THEN
    SELECT table_number INTO v_table_number
    FROM public.restaurant_tables WHERE id = v_order.table_id;
  END IF;

  IF v_order.assigned_waiter_id IS NOT NULL THEN
    SELECT full_name INTO v_waiter_name
    FROM public.profiles WHERE id = v_order.assigned_waiter_id;
  END IF;

  v_inv_number := public.generate_invoice_number(p_business_id, p_bill_scope);

  v_biz_snapshot := jsonb_build_object(
    'name', v_biz.name,
    'legal_name', v_biz.legal_name,
    'logo_url', v_biz.logo_url,
    'address_line', v_biz.address_line,
    'village_city', v_biz.village_city,
    'district', v_biz.district,
    'state', v_biz.state,
    'pincode', v_biz.pincode,
    'phone', v_biz.phone,
    'gstin', CASE WHEN v_gst_enabled THEN v_biz.gstin ELSE NULL END,
    'fssai_license', v_biz.fssai_license,
    'excise_license', v_biz.excise_license,
    'paper_width_mm', v_settings.receipt_paper_width_mm,
    'prices_include_tax', CASE WHEN v_gst_enabled THEN COALESCE(v_settings.prices_include_tax, false) ELSE false END,
    'gst_enabled', v_gst_enabled,
    'discount_enabled', v_discount_enabled,
    'baki_enabled', v_baki_enabled,
    'service_charge_percent', COALESCE(v_settings.service_charge_percent, 0),
    'upi_id', v_settings.upi_id,
    'upi_payee_name', COALESCE(NULLIF(trim(COALESCE(v_settings.upi_payee_name, '')), ''), v_biz.name),
    'upi_qr_url', v_settings.upi_qr_url,
    'footer_note', v_settings.receipt_footer_note,
    'invoice_template', COALESCE(v_settings.invoice_template, '{}'::jsonb)
  );

  INSERT INTO public.invoices (
    business_id, order_id, customer_id, invoice_number, bill_scope, status, is_baki,
    subtotal, discount_amount, discount_reason, tax_amount, service_charge_amount,
    total_amount, paid_amount, table_number_snapshot, covers_snapshot,
    waiter_name_snapshot, order_type_snapshot, business_snapshot, idempotency_key, issued_by
  ) VALUES (
    p_business_id, p_order_id, v_customer_id, v_inv_number, p_bill_scope, 'issued', v_is_baki,
    v_sub, v_discount, NULLIF(trim(COALESCE(p_discount_reason, '')), ''), v_tax, v_service_charge,
    v_final_total, 0.00, v_table_number,
    CASE WHEN v_order.order_type = 'dine_in' THEN COALESCE(v_order.covers, 1) ELSE v_order.covers END,
    v_waiter_name, v_order.order_type::text, v_biz_snapshot, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_inv;

  INSERT INTO public.invoice_items (
    business_id, invoice_id, order_item_id, menu_item_id,
    item_name_snapshot, billing_category, category_name_snapshot, notes_snapshot,
    unit_snapshot, unit_price, cost_price_snapshot, tax_percent, quantity,
    line_subtotal, line_tax, line_total
  )
  SELECT
    p_business_id, v_inv.id, oi.id, oi.menu_item_id,
    oi.item_name_snapshot, oi.billing_category,
    COALESCE(mc.name, initcap(oi.billing_category::text)),
    oi.notes,
    COALESCE(mi.unit, 'plate'),
    oi.unit_price, oi.cost_price_snapshot,
    CASE WHEN v_gst_enabled THEN oi.tax_percent ELSE 0.00 END,
    oi.quantity,
    oi.line_subtotal,
    CASE WHEN v_gst_enabled THEN oi.line_tax ELSE 0.00 END,
    CASE WHEN v_gst_enabled THEN oi.line_total ELSE oi.line_subtotal END
  FROM public.order_items oi
  LEFT JOIN public.menu_items mi ON mi.id = oi.menu_item_id
  LEFT JOIN public.menu_categories mc ON mc.id = mi.category_id
  WHERE oi.order_id = p_order_id
    AND oi.is_cancelled = false
    AND (p_bill_scope = 'combined' OR oi.billing_category::text = p_bill_scope)
    AND (p_order_item_ids IS NULL OR oi.id = ANY(p_order_item_ids))
    AND NOT EXISTS (
      SELECT 1
      FROM public.invoice_items ii
      JOIN public.invoices inv ON inv.id = ii.invoice_id
      WHERE ii.order_item_id = oi.id
        AND inv.deleted_at IS NULL
        AND inv.status NOT IN ('cancelled', 'refunded')
    );

  -- Check if any unbilled items remain on this order
  SELECT COUNT(*) INTO v_remaining_unbilled
  FROM public.order_items oi
  WHERE oi.order_id = p_order_id
    AND oi.is_cancelled = false
    AND NOT EXISTS (
      SELECT 1
      FROM public.invoice_items ii
      JOIN public.invoices inv ON inv.id = ii.invoice_id
      WHERE ii.order_item_id = oi.id
        AND inv.deleted_at IS NULL
        AND inv.status NOT IN ('cancelled', 'refunded')
    );

  IF v_is_baki AND v_remaining_unbilled = 0 THEN
    -- Release the table & mark order completed (unpaid) so new guests can sit while bill stays in Pending/Baki
    UPDATE public.orders
    SET
      status = 'completed',
      completed_at = COALESCE(completed_at, now()),
      updated_by = auth.uid(),
      updated_at = now()
    WHERE id = p_order_id;

    IF v_order.table_id IS NOT NULL THEN
      UPDATE public.restaurant_tables
      SET status = 'available', updated_at = now()
      WHERE id = v_order.table_id;
    END IF;
  ELSIF v_order.table_id IS NOT NULL THEN
    UPDATE public.restaurant_tables
    SET status = 'bill_pending', updated_at = now()
    WHERE id = v_order.table_id AND status = 'occupied';
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'invoice.generated', 'invoices', v_inv.id,
    jsonb_build_object(
      'invoice_number', v_inv.invoice_number,
      'order_id', p_order_id,
      'bill_scope', p_bill_scope,
      'total_amount', v_inv.total_amount,
      'discount_amount', v_inv.discount_amount,
      'is_baki', v_is_baki,
      'gst_enabled', v_gst_enabled,
      'discount_enabled', v_discount_enabled,
      'baki_enabled', v_baki_enabled
    )
  );

  RETURN v_inv;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_invoice_from_order(
  uuid, uuid, text, numeric, text, text, text, uuid[], text, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_invoice_from_order(
  uuid, uuid, text, numeric, text, text, text, uuid[], text, boolean
) TO authenticated;

-- 1b. Mark an issued/unpaid invoice as Baki (bill payment pending) & release table if order fully billed
CREATE OR REPLACE FUNCTION public.mark_invoice_as_baki(
  p_business_id uuid,
  p_invoice_id uuid,
  p_notes text DEFAULT NULL
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices;
  v_order public.orders;
  v_settings public.business_settings;
  v_remaining_unbilled integer := 0;
BEGIN
  IF NOT (
    public.has_permission(p_business_id, 'billing.accept_payment')
    OR public.has_permission(p_business_id, 'billing.generate')
  ) THEN
    RAISE EXCEPTION 'Permission denied to mark invoice as Baki';
  END IF;

  SELECT * INTO v_settings
  FROM public.business_settings
  WHERE business_id = p_business_id;

  IF NOT COALESCE(v_settings.baki_enabled, true) THEN
    RAISE EXCEPTION 'Baki (pending bill) option is disabled for this hotel';
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;

  IF v_inv.status IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Cannot mark a % invoice as Baki', v_inv.status;
  END IF;

  IF v_inv.status = 'paid' OR v_inv.balance_amount <= 0 THEN
    RAISE EXCEPTION 'Invoice % is already fully paid', v_inv.invoice_number;
  END IF;

  UPDATE public.invoices
  SET
    is_baki = true,
    updated_at = now()
  WHERE id = v_inv.id
  RETURNING * INTO v_inv;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = v_inv.order_id AND deleted_at IS NULL
  FOR UPDATE;

  IF FOUND THEN
    SELECT COUNT(*) INTO v_remaining_unbilled
    FROM public.order_items oi
    WHERE oi.order_id = v_order.id
      AND oi.is_cancelled = false
      AND NOT EXISTS (
        SELECT 1
        FROM public.invoice_items ii
        JOIN public.invoices inv ON inv.id = ii.invoice_id
        WHERE ii.order_item_id = oi.id
          AND inv.deleted_at IS NULL
          AND inv.status NOT IN ('cancelled', 'refunded')
      );

    IF v_remaining_unbilled = 0 THEN
      UPDATE public.orders
      SET
        status = 'completed',
        completed_at = COALESCE(completed_at, now()),
        updated_by = auth.uid(),
        updated_at = now()
      WHERE id = v_order.id;

      IF v_order.table_id IS NOT NULL THEN
        UPDATE public.restaurant_tables
        SET status = 'available', updated_at = now()
        WHERE id = v_order.table_id;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    p_business_id,
    auth.uid(),
    public.current_user_role(p_business_id),
    'invoice.marked_baki',
    'invoices',
    v_inv.id,
    jsonb_build_object(
      'invoice_number', v_inv.invoice_number,
      'balance_amount', v_inv.balance_amount,
      'notes', NULLIF(trim(COALESCE(p_notes, '')), '')
    )
  );

  RETURN v_inv;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_invoice_as_baki(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_invoice_as_baki(uuid, uuid, text) TO authenticated;

-- 2. Update admin_update_business_invoice_config to accept p_baki_enabled
DROP FUNCTION IF EXISTS public.admin_update_business_invoice_config(
  uuid, text, text, text, text, text, text, text, text, text, text, text,
  text, text, text, numeric, numeric, boolean, boolean, integer, text, jsonb,
  text, text, text, text, numeric, boolean, boolean
);
DROP FUNCTION IF EXISTS public.admin_update_business_invoice_config(
  uuid, text, text, text, text, text, text, text, text, text, text, text,
  text, text, text, numeric, numeric, boolean, boolean, integer, text, jsonb,
  text, text, text, text, numeric, boolean, boolean, boolean
);

CREATE OR REPLACE FUNCTION public.admin_update_business_invoice_config(
  p_business_id uuid,
  p_name text,
  p_legal_name text DEFAULT NULL,
  p_address_line text DEFAULT NULL,
  p_village_city text DEFAULT NULL,
  p_district text DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_gstin text DEFAULT NULL,
  p_fssai_license text DEFAULT NULL,
  p_excise_license text DEFAULT NULL,
  p_logo_url text DEFAULT NULL,
  p_invoice_prefix_food text DEFAULT 'RP-F',
  p_invoice_prefix_liquor text DEFAULT 'RP-L',
  p_invoice_prefix_combined text DEFAULT 'RP',
  p_default_food_tax_percent numeric DEFAULT 5,
  p_default_liquor_tax_percent numeric DEFAULT 0,
  p_prices_include_tax boolean DEFAULT false,
  p_allow_combined_food_liquor_bill boolean DEFAULT true,
  p_receipt_paper_width_mm integer DEFAULT 80,
  p_receipt_footer_note text DEFAULT NULL,
  p_invoice_template jsonb DEFAULT '{}'::jsonb,
  p_pincode text DEFAULT NULL,
  p_upi_id text DEFAULT NULL,
  p_upi_payee_name text DEFAULT NULL,
  p_upi_qr_url text DEFAULT NULL,
  p_service_charge_percent numeric DEFAULT 0,
  p_gst_enabled boolean DEFAULT true,
  p_discount_enabled boolean DEFAULT true,
  p_baki_enabled boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz public.businesses;
  v_settings public.business_settings;
  v_width integer := CASE WHEN p_receipt_paper_width_mm = 58 THEN 58 ELSE 80 END;
  v_gst_on boolean := COALESCE(p_gst_enabled, true);
  v_discount_on boolean := COALESCE(p_discount_enabled, true);
  v_baki_on boolean := COALESCE(p_baki_enabled, true);
  v_food_tax numeric(5,2) := CASE WHEN v_gst_on THEN LEAST(GREATEST(round(COALESCE(p_default_food_tax_percent, 0), 2), 0), 100) ELSE 0.00 END;
  v_liquor_tax numeric(5,2) := CASE WHEN v_gst_on THEN LEAST(GREATEST(round(COALESCE(p_default_liquor_tax_percent, 0), 2), 0), 100) ELSE 0.00 END;
  v_service_pct numeric(5,2) := LEAST(GREATEST(round(COALESCE(p_service_charge_percent, 0), 2), 0), 100);
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'Business name is required';
  END IF;

  UPDATE public.businesses
  SET
    name = trim(p_name),
    legal_name = NULLIF(trim(COALESCE(p_legal_name, '')), ''),
    address_line = COALESCE(NULLIF(trim(COALESCE(p_address_line, '')), ''), address_line),
    village_city = COALESCE(NULLIF(trim(COALESCE(p_village_city, '')), ''), village_city),
    district = COALESCE(NULLIF(trim(COALESCE(p_district, '')), ''), district),
    state = COALESCE(NULLIF(trim(COALESCE(p_state, '')), ''), state),
    pincode = NULLIF(trim(COALESCE(p_pincode, '')), ''),
    phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
    gstin = NULLIF(trim(COALESCE(p_gstin, '')), ''),
    fssai_license = NULLIF(trim(COALESCE(p_fssai_license, '')), ''),
    excise_license = NULLIF(trim(COALESCE(p_excise_license, '')), ''),
    logo_url = NULLIF(trim(COALESCE(p_logo_url, '')), '')
  WHERE id = p_business_id
  RETURNING * INTO v_biz;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  INSERT INTO public.business_settings (
    business_id,
    invoice_prefix_food,
    invoice_prefix_liquor,
    invoice_prefix_combined,
    default_food_tax_percent,
    default_liquor_tax_percent,
    gst_enabled,
    discount_enabled,
    baki_enabled,
    service_charge_percent,
    prices_include_tax,
    allow_combined_food_liquor_bill,
    receipt_paper_width_mm,
    receipt_footer_note,
    upi_id,
    upi_payee_name,
    upi_qr_url,
    invoice_template,
    updated_by
  ) VALUES (
    p_business_id,
    COALESCE(NULLIF(trim(COALESCE(p_invoice_prefix_food, '')), ''), 'RP-F'),
    COALESCE(NULLIF(trim(COALESCE(p_invoice_prefix_liquor, '')), ''), 'RP-L'),
    COALESCE(NULLIF(trim(COALESCE(p_invoice_prefix_combined, '')), ''), 'RP'),
    v_food_tax,
    v_liquor_tax,
    v_gst_on,
    v_discount_on,
    v_baki_on,
    v_service_pct,
    COALESCE(p_prices_include_tax, false),
    COALESCE(p_allow_combined_food_liquor_bill, true),
    v_width,
    NULLIF(trim(COALESCE(p_receipt_footer_note, '')), ''),
    NULLIF(trim(COALESCE(p_upi_id, '')), ''),
    NULLIF(trim(COALESCE(p_upi_payee_name, '')), ''),
    NULLIF(trim(COALESCE(p_upi_qr_url, '')), ''),
    COALESCE(p_invoice_template, '{}'::jsonb),
    auth.uid()
  )
  ON CONFLICT (business_id) DO UPDATE SET
    invoice_prefix_food = EXCLUDED.invoice_prefix_food,
    invoice_prefix_liquor = EXCLUDED.invoice_prefix_liquor,
    invoice_prefix_combined = EXCLUDED.invoice_prefix_combined,
    default_food_tax_percent = EXCLUDED.default_food_tax_percent,
    default_liquor_tax_percent = EXCLUDED.default_liquor_tax_percent,
    gst_enabled = EXCLUDED.gst_enabled,
    discount_enabled = EXCLUDED.discount_enabled,
    baki_enabled = EXCLUDED.baki_enabled,
    service_charge_percent = EXCLUDED.service_charge_percent,
    prices_include_tax = EXCLUDED.prices_include_tax,
    allow_combined_food_liquor_bill = EXCLUDED.allow_combined_food_liquor_bill,
    receipt_paper_width_mm = EXCLUDED.receipt_paper_width_mm,
    receipt_footer_note = EXCLUDED.receipt_footer_note,
    upi_id = EXCLUDED.upi_id,
    upi_payee_name = EXCLUDED.upi_payee_name,
    upi_qr_url = EXCLUDED.upi_qr_url,
    invoice_template = EXCLUDED.invoice_template,
    updated_by = auth.uid()
  RETURNING * INTO v_settings;

  INSERT INTO public.platform_audit_logs (
    actor_id, business_id, action, entity_type, entity_id, new_values
  ) VALUES (
    auth.uid(),
    p_business_id,
    'invoice_config.updated',
    'business_settings',
    v_settings.id,
    jsonb_build_object(
      'business_name', v_biz.name,
      'paper_width_mm', v_settings.receipt_paper_width_mm,
      'gst_enabled', v_settings.gst_enabled,
      'discount_enabled', v_settings.discount_enabled,
      'baki_enabled', v_settings.baki_enabled
    )
  );

  RETURN jsonb_build_object(
    'business', to_jsonb(v_biz),
    'settings', to_jsonb(v_settings)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_business_invoice_config(
  uuid, text, text, text, text, text, text, text, text, text, text, text,
  text, text, text, numeric, numeric, boolean, boolean, integer, text, jsonb,
  text, text, text, text, numeric, boolean, boolean, boolean
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_business_invoice_config(
  uuid, text, text, text, text, text, text, text, text, text, text, text,
  text, text, text, numeric, numeric, boolean, boolean, integer, text, jsonb,
  text, text, text, text, numeric, boolean, boolean, boolean
) TO authenticated;

NOTIFY pgrst, 'reload schema';
