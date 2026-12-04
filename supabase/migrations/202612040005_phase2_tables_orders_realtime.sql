-- ============================================================================
-- Migration 0005: Phase 2 - Realtime Tables, Atomic Orders, Table Operations & Dashboard RPC
-- Hotel New Onkar - Smart POS & Management System
-- ============================================================================

-- 1. Enable Supabase Realtime for live multi-device synchronization
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'restaurant_tables',
    'orders',
    'order_items',
    'menu_items',
    'invoices',
    'inventory_items'
  ]
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END $$;

-- 2. Atomic Order Number Generator
CREATE OR REPLACE FUNCTION public.generate_order_number(p_business_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seq integer;
  v_today text;
BEGIN
  UPDATE public.business_settings
  SET next_order_seq = next_order_seq + 1
  WHERE business_id = p_business_id
  RETURNING next_order_seq - 1 INTO v_seq;

  IF v_seq IS NULL THEN
    RAISE EXCEPTION 'Business settings not found for business %', p_business_id;
  END IF;

  v_today := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMMDD');
  RETURN format('ORD-%s-%s', v_today, lpad(v_seq::text, 4, '0'));
END;
$$;

-- 3. Helper: Recalculate Order Totals from non-cancelled order_items
CREATE OR REPLACE FUNCTION public.recalculate_order_totals(p_order_id uuid)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub numeric(12,2);
  v_tax numeric(12,2);
  v_items_total numeric(12,2);
  v_order public.orders;
BEGIN
  SELECT
    COALESCE(SUM(line_subtotal), 0.00),
    COALESCE(SUM(line_tax), 0.00),
    COALESCE(SUM(line_total), 0.00)
  INTO v_sub, v_tax, v_items_total
  FROM public.order_items
  WHERE order_id = p_order_id
    AND is_cancelled = false;

  UPDATE public.orders
  SET
    subtotal = v_sub,
    tax_amount = v_tax,
    total_amount = GREATEST(v_items_total - discount_amount, 0.00),
    updated_at = now()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN v_order;
END;
$$;

-- 4. Helper: Insert or increment order items using authoritative menu_items prices
CREATE OR REPLACE FUNCTION public._insert_order_items_internal(
  p_business_id uuid,
  p_order_id uuid,
  p_items jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_menu public.menu_items;
  v_qty numeric(10,3);
  v_notes text;
  v_prices_include_tax boolean;
  v_line_sub numeric(12,2);
  v_line_tax numeric(12,2);
  v_line_total numeric(12,2);
  v_existing public.order_items;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RETURN;
  END IF;

  SELECT prices_include_tax INTO v_prices_include_tax
  FROM public.business_settings
  WHERE business_id = p_business_id;
  v_prices_include_tax := COALESCE(v_prices_include_tax, false);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item->>'quantity')::numeric(10,3), 0);
    IF v_qty <= 0 THEN
      RAISE EXCEPTION 'Item quantity must be greater than zero';
    END IF;
    v_notes := NULLIF(trim(COALESCE(v_item->>'notes', '')), '');

    SELECT * INTO v_menu
    FROM public.menu_items
    WHERE id = (v_item->>'menu_item_id')::uuid
      AND business_id = p_business_id
      AND deleted_at IS NULL;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Menu item % not found', v_item->>'menu_item_id';
    END IF;

    IF NOT v_menu.is_available THEN
      RAISE EXCEPTION 'Menu item "%" is currently marked unavailable', v_menu.name;
    END IF;

    -- Check if identical un-noted item with same current price already exists on order
    SELECT * INTO v_existing
    FROM public.order_items
    WHERE order_id = p_order_id
      AND menu_item_id = v_menu.id
      AND unit_price = v_menu.selling_price
      AND COALESCE(notes, '') = COALESCE(v_notes, '')
      AND is_cancelled = false
    LIMIT 1;

    IF FOUND THEN
      v_qty := v_existing.quantity + v_qty;
      IF v_prices_include_tax THEN
        v_line_total := round(v_menu.selling_price * v_qty, 2);
        v_line_sub := round(v_line_total / (1 + (v_menu.tax_percent / 100.0)), 2);
        v_line_tax := v_line_total - v_line_sub;
      ELSE
        v_line_sub := round(v_menu.selling_price * v_qty, 2);
        v_line_tax := round(v_line_sub * (v_menu.tax_percent / 100.0), 2);
        v_line_total := v_line_sub + v_line_tax;
      END IF;

      UPDATE public.order_items
      SET
        quantity = v_qty,
        line_subtotal = v_line_sub,
        line_tax = v_line_tax,
        line_total = v_line_total,
        updated_at = now()
      WHERE id = v_existing.id;
    ELSE
      IF v_prices_include_tax THEN
        v_line_total := round(v_menu.selling_price * v_qty, 2);
        v_line_sub := round(v_line_total / (1 + (v_menu.tax_percent / 100.0)), 2);
        v_line_tax := v_line_total - v_line_sub;
      ELSE
        v_line_sub := round(v_menu.selling_price * v_qty, 2);
        v_line_tax := round(v_line_sub * (v_menu.tax_percent / 100.0), 2);
        v_line_total := v_line_sub + v_line_tax;
      END IF;

      INSERT INTO public.order_items (
        business_id, order_id, menu_item_id, item_name_snapshot, billing_category,
        unit_price, cost_price_snapshot, tax_percent, quantity,
        line_subtotal, line_tax, line_total, notes, added_by
      ) VALUES (
        p_business_id, p_order_id, v_menu.id, v_menu.name, v_menu.billing_category,
        v_menu.selling_price, v_menu.purchase_cost, v_menu.tax_percent, v_qty,
        v_line_sub, v_line_tax, v_line_total, v_notes, auth.uid()
      );
    END IF;
  END LOOP;
END;
$$;

-- 5. Atomic Open Table + Create Dine-In Order (prevents race condition between 2 cashiers)
CREATE OR REPLACE FUNCTION public.open_table_with_order(
  p_business_id uuid,
  p_table_id uuid,
  p_items jsonb DEFAULT '[]'::jsonb,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_table public.restaurant_tables;
  v_existing public.orders;
  v_order public.orders;
  v_order_num text;
BEGIN
  IF NOT public.has_permission(p_business_id, 'orders.create')
     OR NOT public.has_permission(p_business_id, 'tables.update_status') THEN
    RAISE EXCEPTION 'Permission denied to open table and create order';
  END IF;

  -- Idempotency check first
  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  -- Lock table row to prevent two simultaneous cashiers opening the same table
  SELECT * INTO v_table
  FROM public.restaurant_tables
  WHERE id = p_table_id
    AND business_id = p_business_id
    AND deleted_at IS NULL
    AND is_active = true
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Table not found or inactive';
  END IF;

  -- Check if an active order already exists on this table
  SELECT * INTO v_existing
  FROM public.orders
  WHERE table_id = p_table_id
    AND status IN ('new', 'in_progress', 'ready')
    AND deleted_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Table % already has an active order (%)', v_table.table_number, v_existing.order_number;
  END IF;

  v_order_num := public.generate_order_number(p_business_id);

  INSERT INTO public.orders (
    business_id, order_number, order_type, table_id, assigned_waiter_id,
    status, payment_status, notes, idempotency_key, created_by, updated_by
  ) VALUES (
    p_business_id, v_order_num, 'dine_in', p_table_id, auth.uid(),
    'new', 'unpaid', NULLIF(trim(COALESCE(p_notes, '')), ''), p_idempotency_key, auth.uid(), auth.uid()
  )
  RETURNING * INTO v_order;

  PERFORM public._insert_order_items_internal(p_business_id, v_order.id, p_items);
  v_order := public.recalculate_order_totals(v_order.id);

  UPDATE public.restaurant_tables
  SET status = 'occupied', updated_at = now()
  WHERE id = p_table_id;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'order.opened_table', 'orders', v_order.id,
    jsonb_build_object('order_number', v_order.order_number, 'table_id', p_table_id, 'table_number', v_table.table_number)
  );

  RETURN v_order;
END;
$$;

-- 6. Atomic Counter Order (Takeaway / Parcel)
CREATE OR REPLACE FUNCTION public.create_counter_order(
  p_business_id uuid,
  p_order_type public.order_type,
  p_items jsonb,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.orders;
  v_order public.orders;
  v_order_num text;
BEGIN
  IF NOT public.has_permission(p_business_id, 'orders.create') THEN
    RAISE EXCEPTION 'Permission denied to create orders';
  END IF;

  IF p_order_type = 'dine_in'::public.order_type THEN
    RAISE EXCEPTION 'Use open_table_with_order for dine-in orders';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one menu item is required';
  END IF;

  IF p_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.orders
    WHERE business_id = p_business_id AND idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  v_order_num := public.generate_order_number(p_business_id);

  INSERT INTO public.orders (
    business_id, order_number, order_type, table_id, assigned_waiter_id,
    status, payment_status, notes, idempotency_key, created_by, updated_by
  ) VALUES (
    p_business_id, v_order_num, p_order_type, NULL, auth.uid(),
    'new', 'unpaid', NULLIF(trim(COALESCE(p_notes, '')), ''), p_idempotency_key, auth.uid(), auth.uid()
  )
  RETURNING * INTO v_order;

  PERFORM public._insert_order_items_internal(p_business_id, v_order.id, p_items);
  v_order := public.recalculate_order_totals(v_order.id);

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'order.created_counter', 'orders', v_order.id,
    jsonb_build_object('order_number', v_order.order_number, 'order_type', p_order_type)
  );

  RETURN v_order;
END;
$$;

-- 7. Add items to an active order
CREATE OR REPLACE FUNCTION public.add_items_to_order(
  p_business_id uuid,
  p_order_id uuid,
  p_items jsonb
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
BEGIN
  IF NOT public.has_permission(p_business_id, 'orders.update') THEN
    RAISE EXCEPTION 'Permission denied to update orders';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot add items to a % order', v_order.status;
  END IF;

  PERFORM public._insert_order_items_internal(p_business_id, p_order_id, p_items);
  v_order := public.recalculate_order_totals(p_order_id);

  UPDATE public.orders SET updated_by = auth.uid() WHERE id = p_order_id;
  RETURN v_order;
END;
$$;

-- 8. Update order item quantity (or remove item when qty <= 0)
CREATE OR REPLACE FUNCTION public.update_order_item_quantity(
  p_business_id uuid,
  p_order_id uuid,
  p_order_item_id uuid,
  p_quantity numeric
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_item public.order_items;
  v_prices_include_tax boolean;
  v_line_sub numeric(12,2);
  v_line_tax numeric(12,2);
  v_line_total numeric(12,2);
BEGIN
  IF NOT public.has_permission(p_business_id, 'orders.update') THEN
    RAISE EXCEPTION 'Permission denied to modify order items';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND OR v_order.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Active order not found';
  END IF;

  SELECT * INTO v_item
  FROM public.order_items
  WHERE id = p_order_item_id AND order_id = p_order_id AND is_cancelled = false
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order item not found';
  END IF;

  IF p_quantity <= 0 THEN
    IF NOT public.has_permission(p_business_id, 'orders.remove_item') THEN
      RAISE EXCEPTION 'Permission denied: you are not authorized to remove order items';
    END IF;

    UPDATE public.order_items
    SET is_cancelled = true, updated_at = now()
    WHERE id = p_order_item_id;

    INSERT INTO public.audit_logs (
      business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
    ) VALUES (
      p_business_id, auth.uid(), public.current_user_role(p_business_id),
      'order.item_removed', 'order_items', p_order_item_id,
      jsonb_build_object('order_id', p_order_id, 'item', v_item.item_name_snapshot, 'quantity', v_item.quantity)
    );
  ELSE
    SELECT prices_include_tax INTO v_prices_include_tax
    FROM public.business_settings WHERE business_id = p_business_id;
    v_prices_include_tax := COALESCE(v_prices_include_tax, false);

    IF v_prices_include_tax THEN
      v_line_total := round(v_item.unit_price * p_quantity, 2);
      v_line_sub := round(v_line_total / (1 + (v_item.tax_percent / 100.0)), 2);
      v_line_tax := v_line_total - v_line_sub;
    ELSE
      v_line_sub := round(v_item.unit_price * p_quantity, 2);
      v_line_tax := round(v_line_sub * (v_item.tax_percent / 100.0), 2);
      v_line_total := v_line_sub + v_line_tax;
    END IF;

    UPDATE public.order_items
    SET
      quantity = p_quantity,
      line_subtotal = v_line_sub,
      line_tax = v_line_tax,
      line_total = v_line_total,
      updated_at = now()
    WHERE id = p_order_item_id;
  END IF;

  RETURN public.recalculate_order_totals(p_order_id);
END;
$$;

-- 9. Update Order Status (with Cancel permission check & auto-freeing table)
CREATE OR REPLACE FUNCTION public.update_order_status(
  p_business_id uuid,
  p_order_id uuid,
  p_status public.order_status,
  p_reason text DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
  v_updated public.orders;
BEGIN
  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Order is already %', v_order.status;
  END IF;

  IF p_status = 'cancelled'::public.order_status THEN
    IF NOT public.has_permission(p_business_id, 'orders.cancel') THEN
      RAISE EXCEPTION 'Permission denied to cancel orders';
    END IF;

    UPDATE public.orders
    SET
      status = 'cancelled',
      cancelled_at = now(),
      cancellation_reason = NULLIF(trim(COALESCE(p_reason, '')), ''),
      updated_by = auth.uid()
    WHERE id = p_order_id
    RETURNING * INTO v_updated;

    IF v_order.table_id IS NOT NULL THEN
      UPDATE public.restaurant_tables
      SET status = 'available', updated_at = now()
      WHERE id = v_order.table_id;
    END IF;

    INSERT INTO public.audit_logs (
      business_id, actor_id, actor_role, action, entity_type, entity_id, old_values, new_values
    ) VALUES (
      p_business_id, auth.uid(), public.current_user_role(p_business_id),
      'order.cancelled', 'orders', p_order_id,
      jsonb_build_object('status', v_order.status),
      jsonb_build_object('status', 'cancelled', 'reason', p_reason)
    );
  ELSE
    IF NOT public.has_permission(p_business_id, 'orders.update') THEN
      RAISE EXCEPTION 'Permission denied to update order status';
    END IF;

    UPDATE public.orders
    SET
      status = p_status,
      completed_at = CASE WHEN p_status = 'completed'::public.order_status THEN now() ELSE completed_at END,
      updated_by = auth.uid()
    WHERE id = p_order_id
    RETURNING * INTO v_updated;

    IF p_status = 'completed'::public.order_status AND v_order.table_id IS NOT NULL THEN
      UPDATE public.restaurant_tables
      SET status = 'available', updated_at = now()
      WHERE id = v_order.table_id;
    END IF;
  END IF;

  RETURN v_updated;
END;
$$;

-- 10. Set Table Status safely (Reserve, Cleaning, Bill Pending, Available)
CREATE OR REPLACE FUNCTION public.set_table_status(
  p_business_id uuid,
  p_table_id uuid,
  p_status public.table_status
)
RETURNS public.restaurant_tables
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_table public.restaurant_tables;
  v_has_active boolean;
BEGIN
  IF NOT public.has_permission(p_business_id, 'tables.update_status') THEN
    RAISE EXCEPTION 'Permission denied to update table status';
  END IF;

  SELECT * INTO v_table
  FROM public.restaurant_tables
  WHERE id = p_table_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Table not found';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.orders
    WHERE table_id = p_table_id
      AND status IN ('new', 'in_progress', 'ready')
      AND deleted_at IS NULL
  ) INTO v_has_active;

  IF v_has_active AND p_status IN ('available', 'reserved', 'cleaning') THEN
    RAISE EXCEPTION 'Cannot mark table % as % while an active order is open', v_table.table_number, p_status;
  END IF;

  IF NOT v_has_active AND p_status IN ('occupied', 'bill_pending') THEN
    RAISE EXCEPTION 'Cannot mark table % as % without an active order', v_table.table_number, p_status;
  END IF;

  UPDATE public.restaurant_tables
  SET status = p_status, updated_at = now()
  WHERE id = p_table_id
  RETURNING * INTO v_table;

  RETURN v_table;
END;
$$;

-- 11. Transfer Active Order Between Tables (deadlock-safe ordered locking)
CREATE OR REPLACE FUNCTION public.transfer_table_order(
  p_business_id uuid,
  p_source_table_id uuid,
  p_target_table_id uuid
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_first uuid := LEAST(p_source_table_id, p_target_table_id);
  v_second uuid := GREATEST(p_source_table_id, p_target_table_id);
  v_source public.restaurant_tables;
  v_target public.restaurant_tables;
  v_order public.orders;
  v_target_active boolean;
BEGIN
  IF NOT public.has_permission(p_business_id, 'tables.update_status') THEN
    RAISE EXCEPTION 'Permission denied to transfer tables';
  END IF;

  IF p_source_table_id = p_target_table_id THEN
    RAISE EXCEPTION 'Source and target tables must be different';
  END IF;

  -- Lock in deterministic UUID order
  PERFORM 1 FROM public.restaurant_tables WHERE id = v_first AND business_id = p_business_id FOR UPDATE;
  PERFORM 1 FROM public.restaurant_tables WHERE id = v_second AND business_id = p_business_id FOR UPDATE;

  SELECT * INTO v_source FROM public.restaurant_tables WHERE id = p_source_table_id AND deleted_at IS NULL;
  SELECT * INTO v_target FROM public.restaurant_tables WHERE id = p_target_table_id AND deleted_at IS NULL AND is_active = true;

  IF v_source.id IS NULL OR v_target.id IS NULL THEN
    RAISE EXCEPTION 'Invalid source or target table';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE table_id = p_source_table_id
    AND status IN ('new', 'in_progress', 'ready')
    AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active order found on source table %', v_source.table_number;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.orders
    WHERE table_id = p_target_table_id
      AND status IN ('new', 'in_progress', 'ready')
      AND deleted_at IS NULL
  ) INTO v_target_active;

  IF v_target_active OR v_target.status NOT IN ('available', 'reserved') THEN
    RAISE EXCEPTION 'Target table % is not available for transfer', v_target.table_number;
  END IF;

  UPDATE public.orders
  SET table_id = p_target_table_id, updated_by = auth.uid(), updated_at = now()
  WHERE id = v_order.id
  RETURNING * INTO v_order;

  UPDATE public.restaurant_tables
  SET status = CASE WHEN v_source.status = 'bill_pending' THEN 'bill_pending'::public.table_status ELSE 'occupied'::public.table_status END
  WHERE id = p_target_table_id;

  UPDATE public.restaurant_tables
  SET status = 'available'
  WHERE id = p_source_table_id;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'table.order_transferred', 'orders', v_order.id,
    jsonb_build_object('table_id', p_source_table_id, 'table_number', v_source.table_number),
    jsonb_build_object('table_id', p_target_table_id, 'table_number', v_target.table_number)
  );

  RETURN v_order;
END;
$$;

-- 12. Merge Source Table Order into Target Table Order
CREATE OR REPLACE FUNCTION public.merge_table_orders(
  p_business_id uuid,
  p_source_table_id uuid,
  p_target_table_id uuid
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_first uuid := LEAST(p_source_table_id, p_target_table_id);
  v_second uuid := GREATEST(p_source_table_id, p_target_table_id);
  v_source public.restaurant_tables;
  v_target public.restaurant_tables;
  v_source_order public.orders;
  v_target_order public.orders;
BEGIN
  IF NOT public.has_permission(p_business_id, 'tables.update_status') THEN
    RAISE EXCEPTION 'Permission denied to merge tables';
  END IF;

  IF p_source_table_id = p_target_table_id THEN
    RAISE EXCEPTION 'Source and target tables must be different';
  END IF;

  PERFORM 1 FROM public.restaurant_tables WHERE id = v_first AND business_id = p_business_id FOR UPDATE;
  PERFORM 1 FROM public.restaurant_tables WHERE id = v_second AND business_id = p_business_id FOR UPDATE;

  SELECT * INTO v_source FROM public.restaurant_tables WHERE id = p_source_table_id AND deleted_at IS NULL;
  SELECT * INTO v_target FROM public.restaurant_tables WHERE id = p_target_table_id AND deleted_at IS NULL;

  SELECT * INTO v_source_order
  FROM public.orders
  WHERE table_id = p_source_table_id AND status IN ('new', 'in_progress', 'ready') AND deleted_at IS NULL
  FOR UPDATE;

  SELECT * INTO v_target_order
  FROM public.orders
  WHERE table_id = p_target_table_id AND status IN ('new', 'in_progress', 'ready') AND deleted_at IS NULL
  FOR UPDATE;

  IF v_source_order.id IS NULL OR v_target_order.id IS NULL THEN
    RAISE EXCEPTION 'Both tables must have active orders to merge';
  END IF;

  UPDATE public.order_items
  SET order_id = v_target_order.id, updated_at = now()
  WHERE order_id = v_source_order.id AND is_cancelled = false;

  UPDATE public.orders
  SET
    status = 'cancelled',
    cancelled_at = now(),
    cancellation_reason = format('Merged into Table %s (%s)', v_target.table_number, v_target_order.order_number),
    updated_by = auth.uid()
  WHERE id = v_source_order.id;

  UPDATE public.restaurant_tables SET status = 'available' WHERE id = p_source_table_id;

  v_target_order := public.recalculate_order_totals(v_target_order.id);

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'table.orders_merged', 'orders', v_target_order.id,
    jsonb_build_object('merged_from_order', v_source_order.order_number, 'source_table', v_source.table_number),
    jsonb_build_object('target_order', v_target_order.order_number, 'target_table', v_target.table_number)
  );

  RETURN v_target_order;
END;
$$;

-- 13. Configure Table (Create or Update by Owner/Manager)
CREATE OR REPLACE FUNCTION public.upsert_restaurant_table(
  p_business_id uuid,
  p_table_id uuid DEFAULT NULL,
  p_table_number text DEFAULT NULL,
  p_table_name text DEFAULT NULL,
  p_section text DEFAULT 'Main Hall',
  p_seating_capacity integer DEFAULT 4,
  p_sort_order integer DEFAULT 0,
  p_is_active boolean DEFAULT true
)
RETURNS public.restaurant_tables
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.restaurant_tables;
BEGIN
  IF NOT public.has_permission(p_business_id, 'tables.configure') THEN
    RAISE EXCEPTION 'Permission denied to configure tables';
  END IF;

  IF p_table_id IS NULL THEN
    INSERT INTO public.restaurant_tables (
      business_id, table_number, table_name, section, seating_capacity, sort_order, is_active
    ) VALUES (
      p_business_id, trim(p_table_number), trim(p_table_name), COALESCE(NULLIF(trim(p_section), ''), 'Main Hall'),
      p_seating_capacity, p_sort_order, p_is_active
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.restaurant_tables
    SET
      table_number = COALESCE(NULLIF(trim(p_table_number), ''), table_number),
      table_name = COALESCE(NULLIF(trim(p_table_name), ''), table_name),
      section = COALESCE(NULLIF(trim(p_section), ''), section),
      seating_capacity = COALESCE(p_seating_capacity, seating_capacity),
      sort_order = COALESCE(p_sort_order, sort_order),
      is_active = COALESCE(p_is_active, is_active),
      updated_at = now()
    WHERE id = p_table_id AND business_id = p_business_id AND deleted_at IS NULL
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Table not found';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- 14. Live Dashboard Summary RPC (100% real database aggregates, Asia/Kolkata timezone)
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

  -- Today's valid invoice totals
  SELECT
    COALESCE(SUM(total_amount), 0.00),
    COUNT(*) FILTER (WHERE status = 'paid')
  INTO v_today_sales, v_completed_bills
  FROM public.invoices
  WHERE business_id = p_business_id
    AND issued_at >= v_today_start
    AND status IN ('issued', 'partially_paid', 'paid');

  -- Pending payment balance across all unpaid/partial invoices
  SELECT COALESCE(SUM(balance_amount), 0.00)
  INTO v_pending_payments
  FROM public.invoices
  WHERE business_id = p_business_id
    AND status IN ('issued', 'partially_paid')
    AND balance_amount > 0;

  -- Food vs Liquor sales + Estimated COGS today
  SELECT
    COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'food'), 0.00),
    COALESCE(SUM(ii.line_total) FILTER (WHERE ii.billing_category = 'liquor'), 0.00),
    COALESCE(SUM(COALESCE(ii.cost_price_snapshot, 0) * ii.quantity), 0.00)
  INTO v_food_sales, v_liquor_sales, v_est_cogs
  FROM public.invoice_items ii
  JOIN public.invoices inv ON inv.id = ii.invoice_id
  WHERE inv.business_id = p_business_id
    AND inv.issued_at >= v_today_start
    AND inv.status IN ('issued', 'partially_paid', 'paid');

  -- Today's expenses
  SELECT COALESCE(SUM(amount), 0.00)
  INTO v_today_expenses
  FROM public.expenses
  WHERE business_id = p_business_id
    AND expense_date = v_today_date
    AND deleted_at IS NULL;

  -- Live Table counts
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

  -- Low stock items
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

  -- Today's hourly sales chart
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
      AND issued_at >= v_today_start
      AND status IN ('issued', 'partially_paid', 'paid')
    GROUP BY 1
  ) s ON s.h_ist = (hr AT TIME ZONE 'Asia/Kolkata');

  -- 7-day weekly sales chart (Food vs Liquor)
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
      AND (inv.issued_at AT TIME ZONE 'Asia/Kolkata')::date >= v_week_start
      AND inv.status IN ('issued', 'partially_paid', 'paid')
    GROUP BY 1
  ) w ON w.inv_date = d::date;

  -- Recent Bills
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
    WHERE business_id = p_business_id
    ORDER BY issued_at DESC
    LIMIT 6
  ) rb;

  -- Recent Orders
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

GRANT EXECUTE ON FUNCTION public.open_table_with_order(uuid, uuid, jsonb, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_counter_order(uuid, public.order_type, jsonb, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_items_to_order(uuid, uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_order_item_quantity(uuid, uuid, uuid, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_order_status(uuid, uuid, public.order_status, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_table_status(uuid, uuid, public.table_status) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_table_order(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.merge_table_orders(uuid, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_restaurant_table(uuid, uuid, text, text, text, integer, integer, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_dashboard_summary(uuid) TO authenticated;
