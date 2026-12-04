-- ============================================================================
-- Migration 0007: Phase 3 - Menu Management, Food/Liquor Billing, Payments & Refunds
-- Hotel New Onkar - Smart POS & Management System
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. MENU MANAGEMENT RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_menu_category(
  p_business_id uuid,
  p_category_id uuid DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_billing_category public.billing_category DEFAULT 'food',
  p_sort_order integer DEFAULT 0,
  p_is_active boolean DEFAULT true
)
RETURNS public.menu_categories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.menu_categories;
BEGIN
  IF NOT public.has_permission(p_business_id, 'menu.manage') THEN
    RAISE EXCEPTION 'Permission denied to manage menu categories';
  END IF;

  IF p_category_id IS NULL THEN
    INSERT INTO public.menu_categories (
      business_id, name, billing_category, sort_order, is_active
    ) VALUES (
      p_business_id, trim(p_name), p_billing_category, p_sort_order, p_is_active
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.menu_categories
    SET
      name = COALESCE(NULLIF(trim(p_name), ''), name),
      billing_category = COALESCE(p_billing_category, billing_category),
      sort_order = COALESCE(p_sort_order, sort_order),
      is_active = COALESCE(p_is_active, is_active),
      updated_at = now()
    WHERE id = p_category_id AND business_id = p_business_id AND deleted_at IS NULL
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Menu category not found';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_menu_item(
  p_business_id uuid,
  p_item_id uuid DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_billing_category public.billing_category DEFAULT 'food',
  p_name text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_image_url text DEFAULT NULL,
  p_selling_price numeric DEFAULT 0,
  p_purchase_cost numeric DEFAULT NULL,
  p_tax_percent numeric DEFAULT 0,
  p_unit text DEFAULT 'plate',
  p_is_veg boolean DEFAULT NULL,
  p_is_available boolean DEFAULT true,
  p_is_draft boolean DEFAULT false,
  p_price_change_reason text DEFAULT NULL
)
RETURNS public.menu_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.menu_items;
  v_row public.menu_items;
BEGIN
  IF NOT public.has_permission(p_business_id, 'menu.manage') THEN
    RAISE EXCEPTION 'Permission denied to manage menu items';
  END IF;

  IF p_selling_price < 0 THEN
    RAISE EXCEPTION 'Selling price cannot be negative';
  END IF;

  IF p_item_id IS NULL THEN
    INSERT INTO public.menu_items (
      business_id, category_id, billing_category, name, description, image_url,
      selling_price, purchase_cost, tax_percent, unit, is_veg, is_available, is_draft
    ) VALUES (
      p_business_id, p_category_id, p_billing_category, trim(p_name),
      NULLIF(trim(COALESCE(p_description, '')), ''),
      NULLIF(trim(COALESCE(p_image_url, '')), ''),
      round(p_selling_price, 2),
      CASE WHEN p_purchase_cost IS NULL THEN NULL ELSE round(p_purchase_cost, 2) END,
      round(COALESCE(p_tax_percent, 0), 2),
      COALESCE(NULLIF(trim(p_unit), ''), 'plate'),
      p_is_veg, p_is_available, p_is_draft
    )
    RETURNING * INTO v_row;

    INSERT INTO public.audit_logs (
      business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
    ) VALUES (
      p_business_id, auth.uid(), public.current_user_role(p_business_id),
      'menu.item_created', 'menu_items', v_row.id,
      jsonb_build_object('name', v_row.name, 'selling_price', v_row.selling_price, 'billing_category', v_row.billing_category)
    );
  ELSE
    SELECT * INTO v_existing
    FROM public.menu_items
    WHERE id = p_item_id AND business_id = p_business_id AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Menu item not found';
    END IF;

    UPDATE public.menu_items
    SET
      category_id = COALESCE(p_category_id, category_id),
      billing_category = COALESCE(p_billing_category, billing_category),
      name = COALESCE(NULLIF(trim(p_name), ''), name),
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      image_url = NULLIF(trim(COALESCE(p_image_url, '')), ''),
      selling_price = round(p_selling_price, 2),
      purchase_cost = CASE WHEN p_purchase_cost IS NULL THEN NULL ELSE round(p_purchase_cost, 2) END,
      tax_percent = round(COALESCE(p_tax_percent, tax_percent), 2),
      unit = COALESCE(NULLIF(trim(p_unit), ''), unit),
      is_veg = p_is_veg,
      is_available = COALESCE(p_is_available, is_available),
      is_draft = COALESCE(p_is_draft, is_draft),
      updated_at = now()
    WHERE id = p_item_id
    RETURNING * INTO v_row;

    IF v_existing.selling_price <> v_row.selling_price THEN
      INSERT INTO public.item_price_history (
        business_id, menu_item_id, old_price, new_price, changed_by, reason
      ) VALUES (
        p_business_id, v_row.id, v_existing.selling_price, v_row.selling_price, auth.uid(),
        NULLIF(trim(COALESCE(p_price_change_reason, '')), '')
      );

      INSERT INTO public.audit_logs (
        business_id, actor_id, actor_role, action, entity_type, entity_id, old_values, new_values
      ) VALUES (
        p_business_id, auth.uid(), public.current_user_role(p_business_id),
        'menu.price_updated', 'menu_items', v_row.id,
        jsonb_build_object('selling_price', v_existing.selling_price),
        jsonb_build_object('selling_price', v_row.selling_price, 'reason', p_price_change_reason)
      );
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_menu_item_availability(
  p_business_id uuid,
  p_item_id uuid,
  p_is_available boolean
)
RETURNS public.menu_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.menu_items;
BEGIN
  IF NOT (public.has_permission(p_business_id, 'menu.toggle_availability') OR public.has_permission(p_business_id, 'menu.manage')) THEN
    RAISE EXCEPTION 'Permission denied to change menu availability';
  END IF;

  UPDATE public.menu_items
  SET is_available = p_is_available, updated_at = now()
  WHERE id = p_item_id AND business_id = p_business_id AND deleted_at IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Menu item not found';
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.bulk_update_menu_prices(
  p_business_id uuid,
  p_updates jsonb,
  p_reason text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_u jsonb;
  v_item public.menu_items;
  v_new_price numeric(12,2);
  v_count integer := 0;
BEGIN
  IF NOT public.has_permission(p_business_id, 'menu.manage') THEN
    RAISE EXCEPTION 'Permission denied to update menu prices';
  END IF;

  FOR v_u IN SELECT * FROM jsonb_array_elements(p_updates)
  LOOP
    v_new_price := round((v_u->>'selling_price')::numeric, 2);
    IF v_new_price < 0 THEN
      RAISE EXCEPTION 'Price cannot be negative';
    END IF;

    SELECT * INTO v_item
    FROM public.menu_items
    WHERE id = (v_u->>'id')::uuid AND business_id = p_business_id AND deleted_at IS NULL
    FOR UPDATE;

    IF FOUND AND v_item.selling_price <> v_new_price THEN
      UPDATE public.menu_items
      SET selling_price = v_new_price, updated_at = now()
      WHERE id = v_item.id;

      INSERT INTO public.item_price_history (
        business_id, menu_item_id, old_price, new_price, changed_by, reason
      ) VALUES (
        p_business_id, v_item.id, v_item.selling_price, v_new_price, auth.uid(),
        COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Bulk price update')
      );
      v_count := v_count + 1;
    END IF;
  END LOOP;

  IF v_count > 0 THEN
    INSERT INTO public.audit_logs (
      business_id, actor_id, actor_role, action, entity_type, new_values
    ) VALUES (
      p_business_id, auth.uid(), public.current_user_role(p_business_id),
      'menu.bulk_price_update', 'menu_items',
      jsonb_build_object('updated_count', v_count, 'reason', p_reason)
    );
  END IF;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_draft_menu_item(
  p_business_id uuid,
  p_item_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.menu_items;
  v_used boolean;
BEGIN
  IF NOT public.has_permission(p_business_id, 'menu.manage') THEN
    RAISE EXCEPTION 'Permission denied to delete menu items';
  END IF;

  SELECT * INTO v_item
  FROM public.menu_items
  WHERE id = p_item_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Menu item not found';
  END IF;

  IF NOT v_item.is_draft THEN
    RAISE EXCEPTION 'Only unused draft items can be deleted. Disable active menu items instead.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.order_items WHERE menu_item_id = p_item_id
  ) OR EXISTS (
    SELECT 1 FROM public.invoice_items WHERE menu_item_id = p_item_id
  ) INTO v_used;

  IF v_used THEN
    RAISE EXCEPTION 'This item has already been used in orders or invoices and cannot be deleted.';
  END IF;

  DELETE FROM public.menu_items WHERE id = p_item_id;
  RETURN true;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. ATOMIC INVOICE NUMBER GENERATOR (Food / Liquor / Combined)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_invoice_number(
  p_business_id uuid,
  p_bill_scope text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prefix text;
  v_seq integer;
  v_ym text;
BEGIN
  v_ym := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMM');

  IF p_bill_scope = 'food' THEN
    UPDATE public.business_settings
    SET next_food_invoice_seq = next_food_invoice_seq + 1
    WHERE business_id = p_business_id
    RETURNING invoice_prefix_food, next_food_invoice_seq - 1 INTO v_prefix, v_seq;
  ELSIF p_bill_scope = 'liquor' THEN
    UPDATE public.business_settings
    SET next_liquor_invoice_seq = next_liquor_invoice_seq + 1
    WHERE business_id = p_business_id
    RETURNING invoice_prefix_liquor, next_liquor_invoice_seq - 1 INTO v_prefix, v_seq;
  ELSE
    UPDATE public.business_settings
    SET next_combined_invoice_seq = next_combined_invoice_seq + 1
    WHERE business_id = p_business_id
    RETURNING invoice_prefix_combined, next_combined_invoice_seq - 1 INTO v_prefix, v_seq;
  END IF;

  IF v_seq IS NULL THEN
    RAISE EXCEPTION 'Business settings not found';
  END IF;

  RETURN format('%s-%s-%s', v_prefix, v_ym, lpad(v_seq::text, 4, '0'));
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. ATOMIC INVOICE GENERATION FROM ORDER (Prevents duplicate billing + supports split bills)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_invoice_from_order(
  p_business_id uuid,
  p_order_id uuid,
  p_bill_scope text DEFAULT 'combined',
  p_discount_amount numeric DEFAULT 0,
  p_discount_reason text DEFAULT NULL,
  p_customer_name text DEFAULT NULL,
  p_customer_phone text DEFAULT NULL,
  p_order_item_ids uuid[] DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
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
  v_customer_id uuid;
  v_inv_number text;
  v_inv public.invoices;
  v_sub numeric(12,2) := 0.00;
  v_tax numeric(12,2) := 0.00;
  v_items_total numeric(12,2) := 0.00;
  v_discount numeric(12,2) := round(COALESCE(p_discount_amount, 0), 2);
  v_final_total numeric(12,2);
  v_item_count integer := 0;
  v_biz_snapshot jsonb;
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

  IF v_discount > 0 AND NOT public.has_permission(p_business_id, 'billing.apply_discount') THEN
    RAISE EXCEPTION 'Permission denied to apply discounts';
  END IF;

  -- Idempotency check (prevents duplicate invoice on network retry or double click)
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.invoices
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  -- Lock order row to serialize concurrent billing requests on the same order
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

  IF p_bill_scope = 'combined' AND NOT COALESCE(v_settings.allow_combined_food_liquor_bill, true) THEN
    -- Allow combined only if all unbilled items share one category
    IF EXISTS (
      SELECT 1 FROM public.order_items oi
      WHERE oi.order_id = p_order_id AND oi.is_cancelled = false AND oi.billing_category = 'food'
        AND NOT EXISTS (
          SELECT 1 FROM public.invoice_items ii
          JOIN public.invoices inv ON inv.id = ii.invoice_id
          WHERE ii.order_item_id = oi.id AND inv.status NOT IN ('cancelled', 'refunded')
        )
    ) AND EXISTS (
      SELECT 1 FROM public.order_items oi
      WHERE oi.order_id = p_order_id AND oi.is_cancelled = false AND oi.billing_category = 'liquor'
        AND NOT EXISTS (
          SELECT 1 FROM public.invoice_items ii
          JOIN public.invoices inv ON inv.id = ii.invoice_id
          WHERE ii.order_item_id = oi.id AND inv.status NOT IN ('cancelled', 'refunded')
        )
    ) THEN
      RAISE EXCEPTION 'Combined Food & Liquor billing is disabled in Business Settings. Generate separate Food and Liquor bills.';
    END IF;
  END IF;

  -- Compute totals ONLY from unbilled, non-cancelled order items matching scope
  SELECT
    COUNT(*),
    COALESCE(SUM(oi.line_subtotal), 0.00),
    COALESCE(SUM(oi.line_tax), 0.00),
    COALESCE(SUM(oi.line_total), 0.00)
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
        AND inv.status NOT IN ('cancelled', 'refunded')
    );

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'No unbilled items available for % bill on this order', p_bill_scope;
  END IF;

  IF v_discount > v_items_total THEN
    RAISE EXCEPTION 'Discount (₹%) cannot exceed billable total (₹%)', v_discount, v_items_total;
  END IF;

  v_final_total := GREATEST(round(v_items_total - v_discount, 2), 0.00);

  -- Optional customer upsert/attach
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

    UPDATE public.restaurant_tables
    SET status = 'bill_pending', updated_at = now()
    WHERE id = v_order.table_id AND status = 'occupied';
  END IF;

  v_inv_number := public.generate_invoice_number(p_business_id, p_bill_scope);

  v_biz_snapshot := jsonb_build_object(
    'name', v_biz.name,
    'legal_name', v_biz.legal_name,
    'address_line', v_biz.address_line,
    'village_city', v_biz.village_city,
    'district', v_biz.district,
    'state', v_biz.state,
    'phone', v_biz.phone,
    'gstin', v_biz.gstin,
    'fssai_license', v_biz.fssai_license,
    'excise_license', v_biz.excise_license,
    'paper_width_mm', v_settings.receipt_paper_width_mm,
    'footer_note', v_settings.receipt_footer_note
  );

  INSERT INTO public.invoices (
    business_id, order_id, customer_id, invoice_number, bill_scope, status,
    subtotal, discount_amount, discount_reason, tax_amount, total_amount, paid_amount,
    table_number_snapshot, business_snapshot, idempotency_key, issued_by
  ) VALUES (
    p_business_id, p_order_id, v_customer_id, v_inv_number, p_bill_scope, 'issued',
    v_sub, v_discount, NULLIF(trim(COALESCE(p_discount_reason, '')), ''), v_tax, v_final_total, 0.00,
    v_table_number, v_biz_snapshot, p_idempotency_key, auth.uid()
  )
  RETURNING * INTO v_inv;

  -- Snapshot invoice items immutably
  INSERT INTO public.invoice_items (
    business_id, invoice_id, order_item_id, menu_item_id,
    item_name_snapshot, billing_category, unit_snapshot,
    unit_price, cost_price_snapshot, tax_percent, quantity,
    line_subtotal, line_tax, line_total
  )
  SELECT
    p_business_id, v_inv.id, oi.id, oi.menu_item_id,
    oi.item_name_snapshot, oi.billing_category, COALESCE(mi.unit, 'plate'),
    oi.unit_price, oi.cost_price_snapshot, oi.tax_percent, oi.quantity,
    oi.line_subtotal, oi.line_tax, oi.line_total
  FROM public.order_items oi
  LEFT JOIN public.menu_items mi ON mi.id = oi.menu_item_id
  WHERE oi.order_id = p_order_id
    AND oi.is_cancelled = false
    AND (p_bill_scope = 'combined' OR oi.billing_category::text = p_bill_scope)
    AND (p_order_item_ids IS NULL OR oi.id = ANY(p_order_item_ids))
    AND NOT EXISTS (
      SELECT 1
      FROM public.invoice_items ii
      JOIN public.invoices inv ON inv.id = ii.invoice_id
      WHERE ii.order_item_id = oi.id
        AND inv.status NOT IN ('cancelled', 'refunded')
    );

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
      'discount_amount', v_inv.discount_amount
    )
  );

  RETURN v_inv;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. ATOMIC PAYMENT PROCESSING (Idempotent, Partial & Full, Auto-Close Table)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_invoice_payment(
  p_business_id uuid,
  p_invoice_id uuid,
  p_payment_method public.payment_method,
  p_amount numeric,
  p_reference_number text DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_close_table_if_paid boolean DEFAULT true
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices;
  v_order public.orders;
  v_existing_pay public.payments;
  v_pay public.payments;
  v_amt numeric(12,2) := round(COALESCE(p_amount, 0), 2);
  v_new_paid numeric(12,2);
  v_new_status public.invoice_status;
  v_unbilled_count integer;
  v_unpaid_inv_count integer;
  v_idem text := COALESCE(NULLIF(trim(COALESCE(p_idempotency_key, '')), ''), gen_random_uuid()::text);
BEGIN
  IF NOT public.has_permission(p_business_id, 'billing.accept_payment') THEN
    RAISE EXCEPTION 'Permission denied to accept payments';
  END IF;

  -- Idempotency check BEFORE locking/charging
  SELECT * INTO v_existing_pay
  FROM public.payments
  WHERE business_id = p_business_id AND idempotency_key = v_idem;

  IF FOUND THEN
    SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id;
    RETURN jsonb_build_object('payment', to_jsonb(v_existing_pay), 'invoice', to_jsonb(v_inv), 'deduplicated', true);
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;

  IF v_inv.status IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Cannot accept payment on a % invoice', v_inv.status;
  END IF;

  IF v_inv.status = 'paid' OR v_inv.balance_amount <= 0 THEN
    RAISE EXCEPTION 'Invoice % is already fully paid', v_inv.invoice_number;
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero';
  END IF;

  IF v_amt > v_inv.balance_amount THEN
    RAISE EXCEPTION 'Payment (₹%) exceeds remaining balance (₹%)', v_amt, v_inv.balance_amount;
  END IF;

  INSERT INTO public.payments (
    business_id, customer_id, payment_method, amount, is_refund,
    reference_number, notes, idempotency_key, received_by
  ) VALUES (
    p_business_id, v_inv.customer_id, p_payment_method, v_amt, false,
    NULLIF(trim(COALESCE(p_reference_number, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    v_idem, auth.uid()
  )
  RETURNING * INTO v_pay;

  INSERT INTO public.payment_allocations (
    business_id, payment_id, invoice_id, allocated_amount
  ) VALUES (
    p_business_id, v_pay.id, v_inv.id, v_amt
  );

  v_new_paid := round(v_inv.paid_amount + v_amt, 2);
  v_new_status := CASE
    WHEN v_new_paid >= v_inv.total_amount THEN 'paid'::public.invoice_status
    ELSE 'partially_paid'::public.invoice_status
  END;

  UPDATE public.invoices
  SET
    paid_amount = v_new_paid,
    status = v_new_status,
    updated_at = now()
  WHERE id = v_inv.id
  RETURNING * INTO v_inv;

  -- Update customer cumulative spend if linked
  IF v_inv.customer_id IS NOT NULL THEN
    UPDATE public.customers
    SET
      total_spent = total_spent + v_amt,
      total_visits = total_visits + CASE WHEN v_new_status = 'paid' THEN 1 ELSE 0 END,
      last_visit_at = now(),
      updated_at = now()
    WHERE id = v_inv.customer_id;
  END IF;

  -- Check order completion & table auto-release
  SELECT * INTO v_order FROM public.orders WHERE id = v_inv.order_id FOR UPDATE;

  SELECT COUNT(*) INTO v_unbilled_count
  FROM public.order_items oi
  WHERE oi.order_id = v_order.id
    AND oi.is_cancelled = false
    AND NOT EXISTS (
      SELECT 1 FROM public.invoice_items ii
      JOIN public.invoices inv ON inv.id = ii.invoice_id
      WHERE ii.order_item_id = oi.id AND inv.status NOT IN ('cancelled', 'refunded')
    );

  SELECT COUNT(*) INTO v_unpaid_inv_count
  FROM public.invoices
  WHERE order_id = v_order.id
    AND status IN ('draft', 'issued', 'partially_paid');

  IF v_unbilled_count = 0 AND v_unpaid_inv_count = 0 THEN
    UPDATE public.orders
    SET
      payment_status = 'paid',
      status = 'completed',
      completed_at = now(),
      updated_by = auth.uid()
    WHERE id = v_order.id;

    IF p_close_table_if_paid AND v_order.table_id IS NOT NULL THEN
      UPDATE public.restaurant_tables
      SET status = 'available', updated_at = now()
      WHERE id = v_order.table_id;
    END IF;
  ELSE
    UPDATE public.orders
    SET payment_status = 'partial', updated_by = auth.uid()
    WHERE id = v_order.id;
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'payment.recorded', 'payments', v_pay.id,
    jsonb_build_object(
      'invoice_number', v_inv.invoice_number,
      'method', p_payment_method,
      'amount', v_amt,
      'invoice_status', v_inv.status
    )
  );

  RETURN jsonb_build_object('payment', to_jsonb(v_pay), 'invoice', to_jsonb(v_inv), 'deduplicated', false);
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. AUTHORIZED INVOICE CANCELLATION & REFUND (Never deletes financial rows)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_or_refund_invoice(
  p_business_id uuid,
  p_invoice_id uuid,
  p_reason text,
  p_refund_method public.payment_method DEFAULT 'cash'
)
RETURNS public.invoices
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices;
  v_new_status public.invoice_status;
  v_reason text := NULLIF(trim(COALESCE(p_reason, '')), '');
BEGIN
  IF NOT public.has_permission(p_business_id, 'billing.cancel_or_refund') THEN
    RAISE EXCEPTION 'Authorization denied: only Owner or authorized roles can cancel or refund invoices';
  END IF;

  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'A reason is required for invoice cancellation or refund';
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found';
  END IF;

  IF v_inv.status IN ('cancelled', 'refunded') THEN
    RAISE EXCEPTION 'Invoice % is already %', v_inv.invoice_number, v_inv.status;
  END IF;

  IF v_inv.paid_amount > 0 THEN
    v_new_status := 'refunded'::public.invoice_status;

    INSERT INTO public.payments (
      business_id, customer_id, payment_method, amount, is_refund,
      notes, idempotency_key, received_by, authorized_by
    ) VALUES (
      p_business_id, v_inv.customer_id, p_refund_method, v_inv.paid_amount, true,
      format('Refund for %s: %s', v_inv.invoice_number, v_reason),
      format('refund-%s', v_inv.id),
      auth.uid(), auth.uid()
    )
    ON CONFLICT (business_id, idempotency_key) DO NOTHING;

    UPDATE public.orders
    SET payment_status = 'refunded', updated_by = auth.uid()
    WHERE id = v_inv.order_id;
  ELSE
    v_new_status := 'cancelled'::public.invoice_status;
  END IF;

  UPDATE public.invoices
  SET
    status = v_new_status,
    cancelled_at = now(),
    cancelled_by = auth.uid(),
    cancellation_reason = v_reason,
    updated_at = now()
  WHERE id = v_inv.id
  RETURNING * INTO v_inv;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    CASE WHEN v_new_status = 'refunded' THEN 'invoice.refunded' ELSE 'invoice.cancelled' END,
    'invoices', v_inv.id,
    jsonb_build_object(
      'invoice_number', v_inv.invoice_number,
      'status', v_new_status,
      'paid_amount', v_inv.paid_amount,
      'reason', v_reason
    )
  );

  RETURN v_inv;
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_menu_category(uuid, uuid, text, public.billing_category, integer, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_menu_item(uuid, uuid, uuid, public.billing_category, text, text, text, numeric, numeric, numeric, text, boolean, boolean, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_menu_item_availability(uuid, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bulk_update_menu_prices(uuid, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_draft_menu_item(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.generate_invoice_from_order(uuid, uuid, text, numeric, text, text, text, uuid[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_invoice_payment(uuid, uuid, public.payment_method, numeric, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_or_refund_invoice(uuid, uuid, text, public.payment_method) TO authenticated;
