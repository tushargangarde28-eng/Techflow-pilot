-- ============================================================================
-- Migration 0008: Phase 4 - Inventory, Recipes, Purchases, Suppliers, Expenses
-- & Idempotent Auto-Deduction on Paid Invoices
-- Hotel New Onkar - Smart POS & Management System
-- ============================================================================

-- 1. Enable Realtime for expenses & inventory_movements
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['inventory_movements', 'expenses', 'purchases']
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END $$;

-- 2. Unit conversion helper (converts recipe ingredient quantity into inventory item's unit)
CREATE OR REPLACE FUNCTION public._convert_stock_unit(
  p_qty numeric,
  p_from_unit text,
  p_to_unit text
)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_from text := lower(trim(COALESCE(p_from_unit, '')));
  v_to text := lower(trim(COALESCE(p_to_unit, '')));
BEGIN
  IF v_from = v_to OR v_from = '' OR v_to = '' THEN
    RETURN round(p_qty, 3);
  END IF;

  -- Mass conversions (grams <-> kg)
  IF v_from IN ('g', 'gm', 'gms', 'gram', 'grams') AND v_to IN ('kg', 'kgs', 'kilogram', 'kilograms') THEN
    RETURN round(p_qty / 1000.0, 3);
  END IF;
  IF v_from IN ('kg', 'kgs', 'kilogram', 'kilograms') AND v_to IN ('g', 'gm', 'gms', 'gram', 'grams') THEN
    RETURN round(p_qty * 1000.0, 3);
  END IF;

  -- Volume conversions (ml <-> liter)
  IF v_from IN ('ml', 'milliliter', 'milliliters') AND v_to IN ('l', 'ltr', 'liter', 'liters', 'litre', 'litres') THEN
    RETURN round(p_qty / 1000.0, 3);
  END IF;
  IF v_from IN ('l', 'ltr', 'liter', 'liters', 'litre', 'litres') AND v_to IN ('ml', 'milliliter', 'milliliters') THEN
    RETURN round(p_qty * 1000.0, 3);
  END IF;

  -- Liquor bottle (750ml standard) <-> ml / liter
  IF v_from IN ('ml', 'milliliter', 'milliliters') AND v_to IN ('bottle_750ml', '750ml_bottle') THEN
    RETURN round(p_qty / 750.0, 3);
  END IF;
  IF v_from IN ('bottle_750ml', '750ml_bottle') AND v_to IN ('ml', 'milliliter', 'milliliters') THEN
    RETURN round(p_qty * 750.0, 3);
  END IF;

  -- Fallback 1:1 when units are custom/matched counts (pieces, bottles, plates)
  RETURN round(p_qty, 3);
END;
$$;

-- 3. Upsert Supplier
CREATE OR REPLACE FUNCTION public.upsert_supplier(
  p_business_id uuid,
  p_supplier_id uuid DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_contact_person text DEFAULT NULL,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_gstin text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_category_focus text DEFAULT 'general',
  p_is_active boolean DEFAULT true
)
RETURNS public.suppliers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.suppliers;
BEGIN
  IF NOT public.has_permission(p_business_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Permission denied to manage suppliers';
  END IF;

  IF p_supplier_id IS NULL THEN
    INSERT INTO public.suppliers (
      business_id, name, contact_person, phone, email, gstin, address, category_focus, is_active
    ) VALUES (
      p_business_id, trim(p_name), NULLIF(trim(COALESCE(p_contact_person, '')), ''),
      NULLIF(trim(COALESCE(p_phone, '')), ''), NULLIF(trim(COALESCE(p_email, '')), ''),
      NULLIF(trim(COALESCE(p_gstin, '')), ''), NULLIF(trim(COALESCE(p_address, '')), ''),
      COALESCE(NULLIF(trim(COALESCE(p_category_focus, '')), ''), 'general'), p_is_active
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.suppliers
    SET
      name = COALESCE(NULLIF(trim(p_name), ''), name),
      contact_person = NULLIF(trim(COALESCE(p_contact_person, '')), ''),
      phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
      email = NULLIF(trim(COALESCE(p_email, '')), ''),
      gstin = NULLIF(trim(COALESCE(p_gstin, '')), ''),
      address = NULLIF(trim(COALESCE(p_address, '')), ''),
      category_focus = COALESCE(NULLIF(trim(COALESCE(p_category_focus, '')), ''), category_focus),
      is_active = COALESCE(p_is_active, is_active),
      updated_at = now()
    WHERE id = p_supplier_id AND business_id = p_business_id AND deleted_at IS NULL
    RETURNING * INTO v_row;
  END IF;

  RETURN v_row;
END;
$$;

-- 4. Upsert Inventory Item (Creates initial 'opening' ledger movement on new item)
CREATE OR REPLACE FUNCTION public.upsert_inventory_item(
  p_business_id uuid,
  p_item_id uuid DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_sku text DEFAULT NULL,
  p_category_type public.billing_category DEFAULT 'food',
  p_sub_category text DEFAULT NULL,
  p_unit text DEFAULT 'kg',
  p_opening_stock numeric DEFAULT 0,
  p_minimum_stock numeric DEFAULT 0,
  p_last_purchase_rate numeric DEFAULT NULL,
  p_preferred_supplier_id uuid DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.inventory_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.inventory_items;
  v_open numeric(12,3) := round(COALESCE(p_opening_stock, 0), 3);
BEGIN
  IF NOT public.has_permission(p_business_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Permission denied to manage inventory items';
  END IF;

  IF p_item_id IS NULL THEN
    IF v_open < 0 THEN
      RAISE EXCEPTION 'Opening stock cannot be negative';
    END IF;

    INSERT INTO public.inventory_items (
      business_id, name, sku, category_type, sub_category, unit,
      opening_stock, current_stock, minimum_stock, last_purchase_rate,
      preferred_supplier_id, is_active
    ) VALUES (
      p_business_id, trim(p_name), NULLIF(trim(COALESCE(p_sku, '')), ''),
      p_category_type, NULLIF(trim(COALESCE(p_sub_category, '')), ''),
      COALESCE(NULLIF(trim(p_unit), ''), 'kg'),
      v_open, v_open, round(GREATEST(COALESCE(p_minimum_stock, 0), 0), 3),
      p_last_purchase_rate, p_preferred_supplier_id, p_is_active
    )
    RETURNING * INTO v_row;

    IF v_open <> 0 THEN
      INSERT INTO public.inventory_movements (
        business_id, inventory_item_id, movement_type, quantity_delta,
        balance_after, reference_type, reference_id, notes, created_by
      ) VALUES (
        p_business_id, v_row.id, 'opening', v_open, v_open,
        'inventory_items', v_row.id, 'Opening stock balance', auth.uid()
      );
    END IF;
  ELSE
    -- Never silently overwrite current_stock on edit; use adjust_inventory_stock for stock changes
    UPDATE public.inventory_items
    SET
      name = COALESCE(NULLIF(trim(p_name), ''), name),
      sku = NULLIF(trim(COALESCE(p_sku, '')), ''),
      category_type = COALESCE(p_category_type, category_type),
      sub_category = NULLIF(trim(COALESCE(p_sub_category, '')), ''),
      unit = COALESCE(NULLIF(trim(p_unit), ''), unit),
      minimum_stock = round(GREATEST(COALESCE(p_minimum_stock, minimum_stock), 0), 3),
      last_purchase_rate = COALESCE(p_last_purchase_rate, last_purchase_rate),
      preferred_supplier_id = p_preferred_supplier_id,
      is_active = COALESCE(p_is_active, is_active),
      updated_at = now()
    WHERE id = p_item_id AND business_id = p_business_id AND deleted_at IS NULL
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Inventory item not found';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

-- 5. Manual Stock Adjustment (Immutable movement ledger + audit log)
CREATE OR REPLACE FUNCTION public.adjust_inventory_stock(
  p_business_id uuid,
  p_inventory_item_id uuid,
  p_movement_type public.inventory_movement_type,
  p_quantity numeric,
  p_notes text
)
RETURNS public.inventory_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.inventory_items;
  v_delta numeric(12,3);
  v_new_balance numeric(12,3);
BEGIN
  IF NOT public.has_permission(p_business_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Permission denied to adjust inventory stock';
  END IF;

  IF p_movement_type NOT IN ('manual_addition', 'manual_reduction', 'wastage', 'reversal') THEN
    RAISE EXCEPTION 'Invalid manual adjustment type: %', p_movement_type;
  END IF;

  IF COALESCE(p_quantity, 0) <= 0 THEN
    RAISE EXCEPTION 'Adjustment quantity must be greater than zero';
  END IF;

  SELECT * INTO v_item
  FROM public.inventory_items
  WHERE id = p_inventory_item_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item not found';
  END IF;

  v_delta := CASE
    WHEN p_movement_type IN ('manual_addition', 'reversal') THEN round(p_quantity, 3)
    ELSE -round(p_quantity, 3)
  END;

  v_new_balance := round(v_item.current_stock + v_delta, 3);

  UPDATE public.inventory_items
  SET current_stock = v_new_balance, updated_at = now()
  WHERE id = v_item.id
  RETURNING * INTO v_item;

  INSERT INTO public.inventory_movements (
    business_id, inventory_item_id, movement_type, quantity_delta,
    balance_after, reference_type, reference_id, notes, created_by
  ) VALUES (
    p_business_id, v_item.id, p_movement_type, v_delta,
    v_new_balance, 'manual_adjustment', v_item.id,
    COALESCE(NULLIF(trim(COALESCE(p_notes, '')), ''), p_movement_type::text),
    auth.uid()
  );

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'inventory.adjusted', 'inventory_items', v_item.id,
    jsonb_build_object('item', v_item.name, 'type', p_movement_type, 'delta', v_delta, 'balance_after', v_new_balance, 'notes', p_notes)
  );

  RETURN v_item;
END;
$$;

-- 6. Upsert Recipe & Ingredients for a Menu Item
CREATE OR REPLACE FUNCTION public.upsert_menu_recipe(
  p_business_id uuid,
  p_menu_item_id uuid,
  p_ingredients jsonb,
  p_notes text DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.recipes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipe public.recipes;
  v_ing jsonb;
BEGIN
  IF NOT (public.has_permission(p_business_id, 'inventory.manage') OR public.has_permission(p_business_id, 'menu.manage')) THEN
    RAISE EXCEPTION 'Permission denied to manage recipes';
  END IF;

  INSERT INTO public.recipes (business_id, menu_item_id, notes, is_active)
  VALUES (p_business_id, p_menu_item_id, NULLIF(trim(COALESCE(p_notes, '')), ''), p_is_active)
  ON CONFLICT (menu_item_id)
  DO UPDATE SET
    notes = EXCLUDED.notes,
    is_active = EXCLUDED.is_active,
    updated_at = now()
  RETURNING * INTO v_recipe;

  DELETE FROM public.recipe_ingredients WHERE recipe_id = v_recipe.id;

  IF p_ingredients IS NOT NULL AND jsonb_typeof(p_ingredients) = 'array' THEN
    FOR v_ing IN SELECT * FROM jsonb_array_elements(p_ingredients)
    LOOP
      IF COALESCE((v_ing->>'quantity_required')::numeric, 0) <= 0 THEN
        RAISE EXCEPTION 'Ingredient quantity must be greater than zero';
      END IF;

      INSERT INTO public.recipe_ingredients (
        business_id, recipe_id, inventory_item_id, quantity_required, unit
      ) VALUES (
        p_business_id,
        v_recipe.id,
        (v_ing->>'inventory_item_id')::uuid,
        round((v_ing->>'quantity_required')::numeric, 3),
        trim(COALESCE(v_ing->>'unit', 'g'))
      );
    END LOOP;
  END IF;

  RETURN v_recipe;
END;
$$;

-- 7. Record Stock Purchase (Atomic purchase + inventory addition + movement ledger)
CREATE OR REPLACE FUNCTION public.record_purchase(
  p_business_id uuid,
  p_supplier_id uuid,
  p_invoice_reference text,
  p_purchase_date date,
  p_category_type public.billing_category,
  p_payment_method public.payment_method,
  p_items jsonb,
  p_notes text DEFAULT NULL
)
RETURNS public.purchases
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_purchase public.purchases;
  v_item jsonb;
  v_inv public.inventory_items;
  v_qty numeric(12,3);
  v_cost numeric(12,2);
  v_line_total numeric(12,2);
  v_total numeric(12,2) := 0.00;
  v_new_balance numeric(12,3);
BEGIN
  IF NOT public.has_permission(p_business_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Permission denied to record purchases';
  END IF;

  IF p_items IS NULL OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one purchase item is required';
  END IF;

  INSERT INTO public.purchases (
    business_id, supplier_id, invoice_reference, purchase_date,
    category_type, total_amount, payment_method, notes, created_by
  ) VALUES (
    p_business_id, p_supplier_id, NULLIF(trim(COALESCE(p_invoice_reference, '')), ''),
    COALESCE(p_purchase_date, CURRENT_DATE), p_category_type, 0.00, p_payment_method,
    NULLIF(trim(COALESCE(p_notes, '')), ''), auth.uid()
  )
  RETURNING * INTO v_purchase;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := round((v_item->>'quantity')::numeric, 3);
    v_cost := round((v_item->>'unit_cost')::numeric, 2);
    IF v_qty <= 0 OR v_cost < 0 THEN
      RAISE EXCEPTION 'Invalid purchase quantity or unit cost';
    END IF;
    v_line_total := round(v_qty * v_cost, 2);
    v_total := v_total + v_line_total;

    SELECT * INTO v_inv
    FROM public.inventory_items
    WHERE id = (v_item->>'inventory_item_id')::uuid AND business_id = p_business_id AND deleted_at IS NULL
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Inventory item not found';
    END IF;

    INSERT INTO public.purchase_items (
      business_id, purchase_id, inventory_item_id, quantity, unit_cost, line_total
    ) VALUES (
      p_business_id, v_purchase.id, v_inv.id, v_qty, v_cost, v_line_total
    );

    v_new_balance := round(v_inv.current_stock + v_qty, 3);

    UPDATE public.inventory_items
    SET
      current_stock = v_new_balance,
      last_purchase_rate = v_cost,
      updated_at = now()
    WHERE id = v_inv.id;

    INSERT INTO public.inventory_movements (
      business_id, inventory_item_id, movement_type, quantity_delta,
      balance_after, reference_type, reference_id, notes, created_by
    ) VALUES (
      p_business_id, v_inv.id, 'purchase', v_qty,
      v_new_balance, 'purchases', v_purchase.id,
      format('Purchase %s', COALESCE(NULLIF(trim(COALESCE(p_invoice_reference, '')), ''), v_purchase.id::text)),
      auth.uid()
    );
  END LOOP;

  UPDATE public.purchases
  SET total_amount = v_total, updated_at = now()
  WHERE id = v_purchase.id
  RETURNING * INTO v_purchase;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'purchase.recorded', 'purchases', v_purchase.id,
    jsonb_build_object('total_amount', v_total, 'category_type', p_category_type, 'invoice_reference', p_invoice_reference)
  );

  RETURN v_purchase;
END;
$$;

-- 8. Idempotent Automatic Stock Deduction for Paid Invoices (Never deducts twice!)
CREATE OR REPLACE FUNCTION public.deduct_inventory_for_invoice(p_invoice_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inv public.invoices;
  v_agg record;
  v_stock public.inventory_items;
  v_new_balance numeric(12,3);
  v_idem text;
  v_count integer := 0;
BEGIN
  SELECT * INTO v_inv
  FROM public.invoices
  WHERE id = p_invoice_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  -- Guard 1: already deducted or not paid
  IF v_inv.stock_deducted OR v_inv.status <> 'paid'::public.invoice_status THEN
    RETURN 0;
  END IF;

  -- Aggregate required quantities per inventory_item across all sold items + active recipes
  FOR v_agg IN
    SELECT
      ri.inventory_item_id,
      SUM(public._convert_stock_unit(ri.quantity_required * ii.quantity, ri.unit, inv_item.unit)) AS deduct_qty
    FROM public.invoice_items ii
    JOIN public.recipes r ON r.menu_item_id = ii.menu_item_id AND r.is_active = true
    JOIN public.recipe_ingredients ri ON ri.recipe_id = r.id
    JOIN public.inventory_items inv_item ON inv_item.id = ri.inventory_item_id AND inv_item.deleted_at IS NULL
    WHERE ii.invoice_id = p_invoice_id
    GROUP BY ri.inventory_item_id
  LOOP
    IF COALESCE(v_agg.deduct_qty, 0) <= 0 THEN
      CONTINUE;
    END IF;

    -- Guard 2: movement-level idempotency key prevents duplicate deduction
    v_idem := format('sale-inv-%s-item-%s', p_invoice_id, v_agg.inventory_item_id);
    IF EXISTS (
      SELECT 1 FROM public.inventory_movements
      WHERE business_id = v_inv.business_id AND idempotency_key = v_idem
    ) THEN
      CONTINUE;
    END IF;

    SELECT * INTO v_stock
    FROM public.inventory_items
    WHERE id = v_agg.inventory_item_id
    FOR UPDATE;

    v_new_balance := round(v_stock.current_stock - v_agg.deduct_qty, 3);

    UPDATE public.inventory_items
    SET current_stock = v_new_balance, updated_at = now()
    WHERE id = v_stock.id;

    INSERT INTO public.inventory_movements (
      business_id, inventory_item_id, movement_type, quantity_delta,
      balance_after, reference_type, reference_id, notes, idempotency_key, created_by
    ) VALUES (
      v_inv.business_id, v_stock.id, 'sale_deduction', -round(v_agg.deduct_qty, 3),
      v_new_balance, 'invoices', p_invoice_id,
      format('Auto deduction for invoice %s', v_inv.invoice_number),
      v_idem, COALESCE(auth.uid(), v_inv.issued_by)
    );

    v_count := v_count + 1;
  END LOOP;

  UPDATE public.invoices
  SET stock_deducted = true, updated_at = now()
  WHERE id = p_invoice_id;

  RETURN v_count;
END;
$$;

-- 9. Upgrade record_invoice_payment to automatically deduct recipe stock once invoice is paid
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

  -- Trigger idempotent recipe stock deduction when invoice reaches 'paid'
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
      'invoice_status', v_inv.status,
      'stock_deducted', v_inv.stock_deducted
    )
  );

  RETURN jsonb_build_object('payment', to_jsonb(v_pay), 'invoice', to_jsonb(v_inv), 'deduplicated', false);
END;
$$;

-- 10. Expense Management RPCs
CREATE OR REPLACE FUNCTION public.upsert_expense(
  p_business_id uuid,
  p_expense_id uuid DEFAULT NULL,
  p_category text DEFAULT 'Other Expenses',
  p_amount numeric DEFAULT 0,
  p_expense_date date DEFAULT CURRENT_DATE,
  p_payment_method public.payment_method DEFAULT 'cash',
  p_description text DEFAULT NULL
)
RETURNS public.expenses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.expenses;
  v_amt numeric(12,2) := round(COALESCE(p_amount, 0), 2);
BEGIN
  IF NOT public.has_permission(p_business_id, 'expenses.manage') THEN
    RAISE EXCEPTION 'Permission denied to manage expenses';
  END IF;

  IF v_amt <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be greater than zero';
  END IF;

  IF p_expense_id IS NULL THEN
    INSERT INTO public.expenses (
      business_id, category, amount, expense_date, payment_method, description, added_by
    ) VALUES (
      p_business_id, trim(p_category), v_amt, COALESCE(p_expense_date, CURRENT_DATE),
      p_payment_method, NULLIF(trim(COALESCE(p_description, '')), ''), auth.uid()
    )
    RETURNING * INTO v_row;

    INSERT INTO public.audit_logs (
      business_id, actor_id, actor_role, action, entity_type, entity_id, new_values
    ) VALUES (
      p_business_id, auth.uid(), public.current_user_role(p_business_id),
      'expense.created', 'expenses', v_row.id,
      jsonb_build_object('category', v_row.category, 'amount', v_row.amount, 'date', v_row.expense_date)
    );
  ELSE
    UPDATE public.expenses
    SET
      category = COALESCE(NULLIF(trim(p_category), ''), category),
      amount = v_amt,
      expense_date = COALESCE(p_expense_date, expense_date),
      payment_method = COALESCE(p_payment_method, payment_method),
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      updated_at = now()
    WHERE id = p_expense_id AND business_id = p_business_id AND deleted_at IS NULL
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Expense not found';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_expense(
  p_business_id uuid,
  p_expense_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.expenses;
BEGIN
  IF NOT public.has_permission(p_business_id, 'expenses.manage') THEN
    RAISE EXCEPTION 'Permission denied to delete expenses';
  END IF;

  UPDATE public.expenses
  SET deleted_at = now(), updated_at = now()
  WHERE id = p_expense_id AND business_id = p_business_id AND deleted_at IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Expense not found';
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), public.current_user_role(p_business_id),
    'expense.deleted', 'expenses', p_expense_id,
    jsonb_build_object('category', v_row.category, 'amount', v_row.amount, 'date', v_row.expense_date)
  );

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.upsert_supplier(uuid, uuid, text, text, text, text, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_inventory_item(uuid, uuid, text, text, public.billing_category, text, text, numeric, numeric, numeric, uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_inventory_stock(uuid, uuid, public.inventory_movement_type, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_menu_recipe(uuid, uuid, jsonb, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_purchase(uuid, uuid, text, date, public.billing_category, public.payment_method, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.deduct_inventory_for_invoice(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_expense(uuid, uuid, text, numeric, date, public.payment_method, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.soft_delete_expense(uuid, uuid) TO authenticated;
