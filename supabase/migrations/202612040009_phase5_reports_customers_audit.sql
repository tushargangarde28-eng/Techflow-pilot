-- ============================================================================
-- Migration 0009: Phase 5 - Reports, Analytics, Customers & Audit History RPCs
-- Hotel New Onkar - Smart POS & Management System
-- ============================================================================

-- 1. Comprehensive Server-Calculated Reports RPC (IST Asia/Kolkata timezone)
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

  -- A. Sales & Profit Base Totals (excluding cancelled & refunded invoices)
  SELECT
    COALESCE(SUM(inv.subtotal + inv.tax_amount), 0.00),
    COALESCE(SUM(inv.subtotal), 0.00),
    COALESCE(SUM(inv.discount_amount), 0.00),
    COALESCE(SUM(inv.tax_amount), 0.00),
    COALESCE(SUM(inv.total_amount), 0.00)
  INTO v_gross_sales_incl_tax, v_subtotal_excl_tax, v_discounts, v_tax, v_net_billed
  FROM public.invoices inv
  WHERE inv.business_id = p_business_id
    AND inv.issued_at >= v_from_ts
    AND inv.issued_at < v_to_ts
    AND inv.status IN ('issued', 'partially_paid', 'paid');

  -- Food vs Liquor split + Configured COGS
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
    AND inv.issued_at >= v_from_ts
    AND inv.issued_at < v_to_ts
    AND inv.status IN ('issued', 'partially_paid', 'paid');

  -- B. Dine-in vs Takeaway vs Parcel Sales Split
  SELECT jsonb_build_object(
    'dine_in', COALESCE(SUM(inv.total_amount) FILTER (WHERE o.order_type = 'dine_in'), 0.00),
    'takeaway', COALESCE(SUM(inv.total_amount) FILTER (WHERE o.order_type = 'takeaway'), 0.00),
    'parcel', COALESCE(SUM(inv.total_amount) FILTER (WHERE o.order_type = 'parcel'), 0.00)
  ) INTO v_order_type_split
  FROM public.invoices inv
  JOIN public.orders o ON o.id = inv.order_id
  WHERE inv.business_id = p_business_id
    AND inv.issued_at >= v_from_ts
    AND inv.issued_at < v_to_ts
    AND inv.status IN ('issued', 'partially_paid', 'paid');

  -- C. Billing & Refunds Summary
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
    AND issued_at >= v_from_ts
    AND issued_at < v_to_ts;

  -- D. Payment Method Breakdown (Collections vs Refunds)
  SELECT jsonb_build_object(
    'cash', COALESCE(SUM(amount) FILTER (WHERE payment_method = 'cash' AND is_refund = false), 0.00),
    'upi', COALESCE(SUM(amount) FILTER (WHERE payment_method = 'upi' AND is_refund = false), 0.00),
    'card', COALESCE(SUM(amount) FILTER (WHERE payment_method = 'card' AND is_refund = false), 0.00),
    'other', COALESCE(SUM(amount) FILTER (WHERE payment_method = 'other' AND is_refund = false), 0.00),
    'refunds_out', COALESCE(SUM(amount) FILTER (WHERE is_refund = true), 0.00)
  ) INTO v_payment_methods
  FROM public.payments
  WHERE business_id = p_business_id
    AND paid_at >= v_from_ts
    AND paid_at < v_to_ts;

  -- E. Daily Sales Trend Series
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
      AND inv.issued_at >= v_from_ts
      AND inv.issued_at < v_to_ts
      AND inv.status IN ('issued', 'partially_paid', 'paid')
    GROUP BY 1
  ) ds ON ds.inv_date = d::date;

  -- F. Stock Report Summary & Period Usage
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

  -- G. Profit Summary (Strictly guarded by reports.view_financial)
  IF v_can_fin THEN
    SELECT COALESCE(SUM(amount), 0.00) INTO v_total_expenses
    FROM public.expenses
    WHERE business_id = p_business_id
      AND expense_date BETWEEN p_from_date AND p_to_date
      AND deleted_at IS NULL;

    -- Net Excl. Tax Sales after discount minus configured COGS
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

-- 2. Customer Upsert RPC
CREATE OR REPLACE FUNCTION public.upsert_customer(
  p_business_id uuid,
  p_customer_id uuid DEFAULT NULL,
  p_full_name text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.customers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.customers;
BEGIN
  IF NOT (public.has_permission(p_business_id, 'customers.manage') OR public.has_permission(p_business_id, 'orders.create')) THEN
    RAISE EXCEPTION 'Permission denied to manage customers';
  END IF;

  IF p_customer_id IS NULL THEN
    INSERT INTO public.customers (business_id, full_name, phone, notes)
    VALUES (
      p_business_id,
      trim(p_full_name),
      NULLIF(trim(COALESCE(p_phone, '')), ''),
      NULLIF(trim(COALESCE(p_notes, '')), '')
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.customers
    SET
      full_name = COALESCE(NULLIF(trim(p_full_name), ''), full_name),
      phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
      notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
      updated_at = now()
    WHERE id = p_customer_id AND business_id = p_business_id AND deleted_at IS NULL
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Customer not found';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_comprehensive_reports(uuid, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_customer(uuid, uuid, text, text, text) TO authenticated;
