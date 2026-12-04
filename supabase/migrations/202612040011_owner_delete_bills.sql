-- ============================================================================
-- Migration 0011: Owner-Only Delete Option for Bills (Invoices)
-- Enforces is_owner(p_business_id) server-side, reverses stock/customer totals
-- if applicable, excludes deleted bills from all reports/queries, and writes
-- an immutable audit_logs entry.
-- ============================================================================

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_invoices_not_deleted
  ON public.invoices(business_id, issued_at DESC)
  WHERE deleted_at IS NULL;

-- 1. Owner-only Delete Bill RPC
CREATE OR REPLACE FUNCTION public.owner_delete_invoice(
  p_business_id uuid,
  p_invoice_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices;
  v_order public.orders;
  v_mov record;
  v_stock public.inventory_items;
  v_new_balance numeric(12,3);
  v_remaining_inv_count integer;
  v_reason text := COALESCE(NULLIF(trim(COALESCE(p_reason, '')), ''), 'Deleted by Owner');
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete bills';
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bill not found or already deleted';
  END IF;

  -- Reverse automatic stock deductions linked to this invoice if any occurred
  IF v_inv.stock_deducted THEN
    FOR v_mov IN
      SELECT inventory_item_id, ABS(quantity_delta) AS qty
      FROM public.inventory_movements
      WHERE business_id = p_business_id
        AND reference_type = 'invoices'
        AND reference_id = v_inv.id
        AND movement_type = 'sale_deduction'
    LOOP
      SELECT * INTO v_stock
      FROM public.inventory_items
      WHERE id = v_mov.inventory_item_id
      FOR UPDATE;

      IF FOUND THEN
        v_new_balance := round(v_stock.current_stock + v_mov.qty, 3);
        UPDATE public.inventory_items
        SET current_stock = v_new_balance, updated_at = now()
        WHERE id = v_stock.id;

        INSERT INTO public.inventory_movements (
          business_id, inventory_item_id, movement_type, quantity_delta,
          balance_after, reference_type, reference_id, notes, idempotency_key, created_by
        ) VALUES (
          p_business_id, v_stock.id, 'reversal', v_mov.qty,
          v_new_balance, 'invoices', v_inv.id,
          format('Stock reversed on Owner deletion of bill %s', v_inv.invoice_number),
          format('rev-del-inv-%s-item-%s', v_inv.id, v_stock.id),
          auth.uid()
        )
        ON CONFLICT (business_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  -- Adjust customer cumulative stats if paid amount was recorded
  IF v_inv.customer_id IS NOT NULL AND v_inv.paid_amount > 0 THEN
    UPDATE public.customers
    SET
      total_spent = GREATEST(total_spent - v_inv.paid_amount, 0.00),
      total_visits = CASE WHEN v_inv.status = 'paid' THEN GREATEST(total_visits - 1, 0) ELSE total_visits END,
      updated_at = now()
    WHERE id = v_inv.customer_id;
  END IF;

  -- Soft-delete the invoice
  UPDATE public.invoices
  SET deleted_at = now(), updated_at = now()
  WHERE id = v_inv.id;

  -- Reconcile parent order payment_status if no other active non-deleted bills exist
  SELECT * INTO v_order FROM public.orders WHERE id = v_inv.order_id FOR UPDATE;
  IF FOUND THEN
    SELECT COUNT(*) INTO v_remaining_inv_count
    FROM public.invoices
    WHERE order_id = v_order.id
      AND deleted_at IS NULL
      AND status NOT IN ('cancelled', 'refunded');

    IF v_remaining_inv_count = 0 THEN
      UPDATE public.orders
      SET payment_status = 'unpaid', updated_by = auth.uid(), updated_at = now()
      WHERE id = v_order.id;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'invoice.deleted', 'invoices', v_inv.id,
    jsonb_build_object(
      'invoice_number', v_inv.invoice_number,
      'bill_scope', v_inv.bill_scope,
      'status', v_inv.status,
      'total_amount', v_inv.total_amount,
      'paid_amount', v_inv.paid_amount,
      'reason', v_reason
    )
  );

  RETURN true;
END;
$$;

-- 2. Update generate_invoice_from_order to ignore deleted invoices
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
        AND inv.deleted_at IS NULL
        AND inv.status NOT IN ('cancelled', 'refunded')
    );

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'No unbilled items available for % bill on this order', p_bill_scope;
  END IF;

  IF v_discount > v_items_total THEN
    RAISE EXCEPTION 'Discount (₹%) cannot exceed billable total (₹%)', v_discount, v_items_total;
  END IF;

  v_final_total := GREATEST(round(v_items_total - v_discount, 2), 0.00);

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
        AND inv.deleted_at IS NULL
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

-- 3. Update record_invoice_payment to ignore deleted invoices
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

  SELECT * INTO v_existing_pay
  FROM public.payments
  WHERE business_id = p_business_id AND idempotency_key = v_idem;

  IF FOUND THEN
    SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id;
    RETURN jsonb_build_object('payment', to_jsonb(v_existing_pay), 'invoice', to_jsonb(v_inv), 'deduplicated', true);
  END IF;

  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id AND business_id = p_business_id AND deleted_at IS NULL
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

  IF v_new_status = 'paid'::public.invoice_status THEN
    PERFORM public.deduct_inventory_for_invoice(v_inv.id);
    SELECT * INTO v_inv FROM public.invoices WHERE id = v_inv.id;
  END IF;

  IF v_inv.customer_id IS NOT NULL THEN
    UPDATE public.customers
    SET
      total_spent = total_spent + v_amt,
      total_visits = total_visits + CASE WHEN v_new_status = 'paid' THEN 1 ELSE 0 END,
      last_visit_at = now(),
      updated_at = now()
    WHERE id = v_inv.customer_id;
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_inv.order_id FOR UPDATE;

  SELECT COUNT(*) INTO v_unbilled_count
  FROM public.order_items oi
  WHERE oi.order_id = v_order.id
    AND oi.is_cancelled = false
    AND NOT EXISTS (
      SELECT 1 FROM public.invoice_items ii
      JOIN public.invoices inv ON inv.id = ii.invoice_id
      WHERE ii.order_item_id = oi.id AND inv.deleted_at IS NULL AND inv.status NOT IN ('cancelled', 'refunded')
    );

  SELECT COUNT(*) INTO v_unpaid_inv_count
  FROM public.invoices
  WHERE order_id = v_order.id
    AND deleted_at IS NULL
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
      'invoice_status', v_inv.status,
      'stock_deducted', v_inv.stock_deducted
    )
  );

  RETURN jsonb_build_object('payment', to_jsonb(v_pay), 'invoice', to_jsonb(v_inv), 'deduplicated', false);
END;
$$;

-- 4. Update get_dashboard_summary & get_comprehensive_reports to exclude deleted_at IS NOT NULL bills
CREATE OR REPLACE FUNCTION public.get_dashboard_summary(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today_start timestamptz;
  v_today_date date;
  v_week_start date;
  v_today_sales numeric(12,2);
  v_food_sales numeric(12,2);
  v_liquor_sales numeric(12,2);
  v_completed_bills bigint;
  v_pending_payments numeric(12,2);
  v_today_expenses numeric(12,2);
  v_est_cogs numeric(12,2);
  v_table_counts jsonb;
  v_low_stock jsonb;
  v_hourly_sales jsonb;
  v_weekly_sales jsonb;
  v_recent_bills jsonb;
  v_recent_orders jsonb;
BEGIN
  IF NOT public.is_business_member(p_business_id) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  v_today_date := (now() AT TIME ZONE 'Asia/Kolkata')::date;
  v_today_start := (v_today_date::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_week_start := v_today_date - 6;

  SELECT
    COALESCE(SUM(total_amount), 0.00),
    COUNT(*) FILTER (WHERE status = 'paid')
  INTO v_today_sales, v_completed_bills
  FROM public.invoices
  WHERE business_id = p_business_id
    AND deleted_at IS NULL
    AND issued_at >= v_today_start
    AND status IN ('issued', 'partially_paid', 'paid');

  SELECT COALESCE(SUM(balance_amount), 0.00)
  INTO v_pending_payments
  FROM public.invoices
  WHERE business_id = p_business_id
    AND deleted_at IS NULL
    AND status IN ('issued', 'partially_paid')
    AND balance_amount > 0;

  SELECT
    COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'food'), 0.00),
    COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'liquor'), 0.00),
    COALESCE(SUM(COALESCE(ii.cost_price_snapshot, 0) * ii.quantity), 0.00)
  INTO v_food_sales, v_liquor_sales, v_est_cogs
  FROM public.invoice_items ii
  JOIN public.invoices inv ON inv.id = ii.invoice_id
  WHERE inv.business_id = p_business_id
    AND inv.deleted_at IS NULL
    AND inv.issued_at >= v_today_start
    AND inv.status IN ('issued', 'partially_paid', 'paid');

  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_today_expenses
  FROM public.expenses
  WHERE business_id = p_business_id
    AND expense_date = v_today_date
    AND deleted_at IS NULL;

  SELECT jsonb_build_object(
    'total', COUNT(*),
    'available', COUNT(*) FILTER (WHERE status = 'available'),
    'occupied', COUNT(*) FILTER (WHERE status = 'occupied'),
    'bill_pending', COUNT(*) FILTER (WHERE status = 'bill_pending'),
    'reserved', COUNT(*) FILTER (WHERE status = 'reserved'),
    'cleaning', COUNT(*) FILTER (WHERE status = 'cleaning')
  ) INTO v_table_counts
  FROM public.restaurant_tables
  WHERE business_id = p_business_id AND is_active = true AND deleted_at IS NULL;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'current_stock', current_stock,
      'minimum_stock', minimum_stock, 'unit', unit, 'category_type', category_type
    ) ORDER BY (current_stock - minimum_stock) ASC),
    '[]'::jsonb
  ) INTO v_low_stock
  FROM (
    SELECT id, name, current_stock, minimum_stock, unit, category_type
    FROM public.inventory_items
    WHERE business_id = p_business_id
      AND is_active = true
      AND deleted_at IS NULL
      AND current_stock <= minimum_stock
    LIMIT 8
  ) ls;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'hour', to_char(hr, 'HH24:00'),
      'sales', COALESCE(s.total, 0.00)
    ) ORDER BY hr),
    '[]'::jsonb
  ) INTO v_hourly_sales
  FROM generate_series(
    v_today_start,
    v_today_start + interval '23 hours',
    interval '1 hour'
  ) AS hr
  LEFT JOIN (
    SELECT date_trunc('hour', issued_at AT TIME ZONE 'Asia/Kolkata') AS h_ist, SUM(total_amount) AS total
    FROM public.invoices
    WHERE business_id = p_business_id
      AND deleted_at IS NULL
      AND issued_at >= v_today_start
      AND status IN ('issued', 'partially_paid', 'paid')
    GROUP BY 1
  ) s ON s.h_ist = (hr AT TIME ZONE 'Asia/Kolkata');

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'date', to_char(d, 'DD Mon'),
      'food', COALESCE(w.food_amt, 0.00),
      'liquor', COALESCE(w.liquor_amt, 0.00),
      'total', COALESCE(w.food_amt, 0.00) + COALESCE(w.liquor_amt, 0.00)
    ) ORDER BY d),
    '[]'::jsonb
  ) INTO v_weekly_sales
  FROM generate_series(v_week_start::timestamp, v_today_date::timestamp, interval '1 day') AS d
  LEFT JOIN (
    SELECT
      (inv.issued_at AT TIME ZONE 'Asia/Kolkata')::date AS inv_date,
      COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'food'), 0.00) AS food_amt,
      COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'liquor'), 0.00) AS liquor_amt
    FROM public.invoices inv
    JOIN public.invoice_items ii ON ii.invoice_id = inv.id
    WHERE inv.business_id = p_business_id
      AND inv.deleted_at IS NULL
      AND (inv.issued_at AT TIME ZONE 'Asia/Kolkata')::date >= v_week_start
      AND inv.status IN ('issued', 'partially_paid', 'paid')
    GROUP BY 1
  ) w ON w.inv_date = d::date;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'id', id, 'invoice_number', invoice_number, 'bill_scope', bill_scope,
      'status', status, 'total_amount', total_amount, 'paid_amount', paid_amount,
      'table_number_snapshot', table_number_snapshot, 'issued_at', issued_at
    )),
    '[]'::jsonb
  ) INTO v_recent_bills
  FROM (
    SELECT id, invoice_number, bill_scope, status, total_amount, paid_amount, table_number_snapshot, issued_at
    FROM public.invoices
    WHERE business_id = p_business_id AND deleted_at IS NULL
    ORDER BY issued_at DESC
    LIMIT 6
  ) rb;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'id', o.id, 'order_number', o.order_number, 'order_type', o.order_type,
      'status', o.status, 'total_amount', o.total_amount, 'opened_at', o.opened_at,
      'table_number', rt.table_number
    )),
    '[]'::jsonb
  ) INTO v_recent_orders
  FROM (
    SELECT id, order_number, order_type, status, total_amount, opened_at, table_id
    FROM public.orders
    WHERE business_id = p_business_id AND deleted_at IS NULL
    ORDER BY opened_at DESC
    LIMIT 8
  ) o
  LEFT JOIN public.restaurant_tables rt ON rt.id = o.table_id;

  RETURN jsonb_build_object(
    'today_total_sales', v_today_sales,
    'food_sales', v_food_sales,
    'liquor_sales', v_liquor_sales,
    'completed_bills', v_completed_bills,
    'pending_payments', v_pending_payments,
    'today_expenses', v_today_expenses,
    'estimated_gross_profit', GREATEST(v_today_sales - v_est_cogs, 0.00),
    'table_counts', v_table_counts,
    'low_stock_items', v_low_stock,
    'hourly_sales', v_hourly_sales,
    'weekly_sales', v_weekly_sales,
    'recent_bills', v_recent_bills,
    'recent_orders', v_recent_orders
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_comprehensive_reports(
  p_business_id uuid,
  p_from_date date,
  p_to_date date
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_ops boolean := public.has_permission(p_business_id, 'reports.view_operational');
  v_can_fin boolean := public.has_permission(p_business_id, 'reports.view_financial');
  v_from_ts timestamptz;
  v_to_ts timestamptz;
  v_sales_summary jsonb;
  v_order_type_split jsonb;
  v_billing_summary jsonb;
  v_payment_methods jsonb;
  v_daily_series jsonb;
  v_stock_summary jsonb;
  v_stock_usage jsonb;
  v_profit_summary jsonb := NULL;
  v_total_expenses numeric(12,2);
  v_gross_sales_incl_tax numeric(12,2);
  v_subtotal_excl_tax numeric(12,2);
  v_discounts numeric(12,2);
  v_tax numeric(12,2);
  v_net_billed numeric(12,2);
  v_cogs numeric(12,2);
  v_est_gross_profit numeric(12,2);
BEGIN
  IF NOT (v_can_ops OR v_can_fin) THEN
    RAISE EXCEPTION 'Permission denied to view reports';
  END IF;

  IF p_to_date < p_from_date THEN
    RAISE EXCEPTION 'End date cannot be earlier than start date';
  END IF;

  v_from_ts := (p_from_date::timestamp AT TIME ZONE 'Asia/Kolkata');
  v_to_ts := ((p_to_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata');

  SELECT
    COALESCE(SUM(inv.subtotal + inv.tax_amount), 0.00),
    COALESCE(SUM(inv.subtotal), 0.00),
    COALESCE(SUM(inv.discount_amount), 0.00),
    COALESCE(SUM(inv.tax_amount), 0.00),
    COALESCE(SUM(inv.total_amount), 0.00)
  INTO v_gross_sales_incl_tax, v_subtotal_excl_tax, v_discounts, v_tax, v_net_billed
  FROM public.invoices inv
  WHERE inv.business_id = p_business_id
    AND inv.deleted_at IS NULL
    AND inv.issued_at >= v_from_ts
    AND inv.issued_at < v_to_ts
    AND inv.status IN ('issued', 'partially_paid', 'paid');

  SELECT jsonb_build_object(
    'gross_sales_incl_tax', v_gross_sales_incl_tax,
    'subtotal_excl_tax', v_subtotal_excl_tax,
    'total_discounts', v_discounts,
    'total_tax', v_tax,
    'net_billed_sales', v_net_billed,
    'food_sales', COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'food'), 0.00),
    'liquor_sales', COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'liquor'), 0.00),
    'food_tax', COALESCE(SUM(ii.line_tax) FILTER (WHERE ii.billing_category = 'food'), 0.00),
    'liquor_tax', COALESCE(SUM(ii.line_tax) FILTER (WHERE ii.billing_category = 'liquor'), 0.00)
  ),
  COALESCE(SUM(COALESCE(ii.cost_price_snapshot, 0.00) * ii.quantity), 0.00)
  INTO v_sales_summary, v_cogs
  FROM public.invoice_items ii
  JOIN public.invoices inv ON inv.id = ii.invoice_id
  WHERE inv.business_id = p_business_id
    AND inv.deleted_at IS NULL
    AND inv.issued_at >= v_from_ts
    AND inv.issued_at < v_to_ts
    AND inv.status IN ('issued', 'partially_paid', 'paid');

  SELECT jsonb_build_object(
    'dine_in', COALESCE(SUM(inv.total_amount) FILTER (WHERE o.order_type = 'dine_in'), 0.00),
    'takeaway', COALESCE(SUM(inv.total_amount) FILTER (WHERE o.order_type = 'takeaway'), 0.00),
    'parcel', COALESCE(SUM(inv.total_amount) FILTER (WHERE o.order_type = 'parcel'), 0.00)
  ) INTO v_order_type_split
  FROM public.invoices inv
  JOIN public.orders o ON o.id = inv.order_id
  WHERE inv.business_id = p_business_id
    AND inv.deleted_at IS NULL
    AND inv.issued_at >= v_from_ts
    AND inv.issued_at < v_to_ts
    AND inv.status IN ('issued', 'partially_paid', 'paid');

  SELECT jsonb_build_object(
    'total_bills', COUNT(*),
    'completed_bills', COUNT(*) FILTER (WHERE status = 'paid'),
    'pending_bills', COUNT(*) FILTER (WHERE status IN ('issued', 'partially_paid')),
    'pending_balance', COALESCE(SUM(balance_amount) FILTER (WHERE status IN ('issued', 'partially_paid')), 0.00),
    'cancelled_bills', COUNT(*) FILTER (WHERE status = 'cancelled'),
    'cancelled_amount', COALESCE(SUM(total_amount) FILTER (WHERE status = 'cancelled'), 0.00),
    'refunded_bills', COUNT(*) FILTER (WHERE status = 'refunded'),
    'refunded_amount', COALESCE(SUM(paid_amount) FILTER (WHERE status = 'refunded'), 0.00)
  ) INTO v_billing_summary
  FROM public.invoices
  WHERE business_id = p_business_id
    AND deleted_at IS NULL
    AND issued_at >= v_from_ts
    AND issued_at < v_to_ts;

  SELECT jsonb_build_object(
    'cash', COALESCE(SUM(p.amount) FILTER (WHERE p.payment_method = 'cash' AND p.is_refund = false), 0.00),
    'upi', COALESCE(SUM(p.amount) FILTER (WHERE p.payment_method = 'upi' AND p.is_refund = false), 0.00),
    'card', COALESCE(SUM(p.amount) FILTER (WHERE p.payment_method = 'card' AND p.is_refund = false), 0.00),
    'other', COALESCE(SUM(p.amount) FILTER (WHERE p.payment_method = 'other' AND p.is_refund = false), 0.00),
    'refunds_out', COALESCE(SUM(p.amount) FILTER (WHERE p.is_refund = true), 0.00)
  ) INTO v_payment_methods
  FROM public.payments p
  WHERE p.business_id = p_business_id
    AND p.paid_at >= v_from_ts
    AND p.paid_at < v_to_ts
    AND NOT EXISTS (
      SELECT 1
      FROM public.payment_allocations pa
      JOIN public.invoices inv ON inv.id = pa.invoice_id
      WHERE pa.payment_id = p.id AND inv.deleted_at IS NOT NULL
    );

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'date', to_char(d, 'YYYY-MM-DD'),
      'label', to_char(d, 'DD Mon'),
      'food', COALESCE(ds.food_amt, 0.00),
      'liquor', COALESCE(ds.liquor_amt, 0.00),
      'total', COALESCE(ds.total_amt, 0.00),
      'bills', COALESCE(ds.bill_cnt, 0)
    ) ORDER BY d),
    '[]'::jsonb
  ) INTO v_daily_series
  FROM generate_series(p_from_date::timestamp, p_to_date::timestamp, interval '1 day') AS d
  LEFT JOIN (
    SELECT
      (inv.issued_at AT TIME ZONE 'Asia/Kolkata')::date AS inv_date,
      COUNT(DISTINCT inv.id) AS bill_cnt,
      COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'food'), 0.00) AS food_amt,
      COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'liquor'), 0.00) AS liquor_amt,
      COALESCE(SUM(ii.line_total), 0.00) AS total_amt
    FROM public.invoices inv
    JOIN public.invoice_items ii ON ii.invoice_id = inv.id
    WHERE inv.business_id = p_business_id
      AND inv.deleted_at IS NULL
      AND inv.issued_at >= v_from_ts
      AND inv.issued_at < v_to_ts
      AND inv.status IN ('issued', 'partially_paid', 'paid')
    GROUP BY 1
  ) ds ON ds.inv_date = d::date;

  SELECT jsonb_build_object(
    'total_items', COUNT(*),
    'low_stock_count', COUNT(*) FILTER (WHERE current_stock <= minimum_stock),
    'estimated_stock_value', COALESCE(SUM(GREATEST(current_stock, 0) * COALESCE(last_purchase_rate, 0)), 0.00),
    'period_purchases_total', COALESCE((
      SELECT SUM(total_amount) FROM public.purchases
      WHERE business_id = p_business_id AND purchase_date BETWEEN p_from_date AND p_to_date
    ), 0.00)
  ) INTO v_stock_summary
  FROM public.inventory_items
  WHERE business_id = p_business_id AND is_active = true AND deleted_at IS NULL;

  SELECT COALESCE(
    jsonb_agg(jsonb_build_object(
      'item_id', u.id,
      'name', u.name,
      'unit', u.unit,
      'category_type', u.category_type,
      'current_stock', u.current_stock,
      'minimum_stock', u.minimum_stock,
      'purchased_qty', u.purchased_qty,
      'sold_deducted_qty', u.sold_deducted_qty,
      'adjusted_qty', u.adjusted_qty
    ) ORDER BY u.sold_deducted_qty DESC, u.name ASC),
    '[]'::jsonb
  ) INTO v_stock_usage
  FROM (
    SELECT
      ii.id, ii.name, ii.unit, ii.category_type, ii.current_stock, ii.minimum_stock,
      COALESCE(SUM(im.quantity_delta) FILTER (WHERE im.movement_type = 'purchase'), 0.000) AS purchased_qty,
      COALESCE(ABS(SUM(im.quantity_delta) FILTER (WHERE im.movement_type = 'sale_deduction')), 0.000) AS sold_deducted_qty,
      COALESCE(SUM(im.quantity_delta) FILTER (WHERE im.movement_type IN ('manual_addition', 'manual_reduction', 'wastage', 'reversal')), 0.000) AS adjusted_qty
    FROM public.inventory_items ii
    LEFT JOIN public.inventory_movements im
      ON im.inventory_item_id = ii.id
      AND im.created_at >= v_from_ts
      AND im.created_at < v_to_ts
    WHERE ii.business_id = p_business_id AND ii.is_active = true AND ii.deleted_at IS NULL
    GROUP BY ii.id, ii.name, ii.unit, ii.category_type, ii.current_stock, ii.minimum_stock
  ) u;

  IF v_can_fin THEN
    SELECT COALESCE(SUM(amount), 0.00) INTO v_total_expenses
    FROM public.expenses
    WHERE business_id = p_business_id
      AND expense_date BETWEEN p_from_date AND p_to_date
      AND deleted_at IS NULL;

    v_est_gross_profit := GREATEST(v_subtotal_excl_tax - v_discounts, 0.00) - v_cogs;

    v_profit_summary := jsonb_build_object(
      'net_sales_excl_tax', GREATEST(v_subtotal_excl_tax - v_discounts, 0.00),
      'tax_collected', v_tax,
      'discounts_given', v_discounts,
      'configured_cogs', v_cogs,
      'estimated_gross_profit', v_est_gross_profit,
      'recorded_expenses', v_total_expenses,
      'estimated_operating_result', v_est_gross_profit - v_total_expenses
    );
  END IF;

  RETURN jsonb_build_object(
    'from_date', p_from_date,
    'to_date', p_to_date,
    'sales_summary', v_sales_summary,
    'order_type_split', v_order_type_split,
    'billing_summary', v_billing_summary,
    'payment_methods', v_payment_methods,
    'daily_series', v_daily_series,
    'stock_summary', v_stock_summary,
    'stock_usage', v_stock_usage,
    'profit_summary', v_profit_summary
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.owner_delete_invoice(uuid, uuid, text) TO authenticated;
