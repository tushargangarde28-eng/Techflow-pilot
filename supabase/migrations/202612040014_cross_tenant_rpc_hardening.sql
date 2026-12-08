-- ============================================================================
-- Migration 0014: Cross-Tenant Foreign Key Validation Inside RPCs
-- Ensures child IDs (category_id, menu_item_id, inventory_item_id, supplier_id)
-- supplied to RPCs strictly belong to p_business_id.
-- ============================================================================

-- 1. Harden upsert_menu_item: verify p_category_id belongs to p_business_id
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

  IF p_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.menu_categories
    WHERE id = p_category_id AND business_id = p_business_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Invalid category for this business';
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

-- 2. Harden upsert_menu_recipe: verify menu_item_id & every inventory_item_id belong to p_business_id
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
  v_ing_item_id uuid;
BEGIN
  IF NOT (public.has_permission(p_business_id, 'inventory.manage') OR public.has_permission(p_business_id, 'menu.manage')) THEN
    RAISE EXCEPTION 'Permission denied to manage recipes';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.menu_items
    WHERE id = p_menu_item_id AND business_id = p_business_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Menu item does not belong to this business';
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
      v_ing_item_id := (v_ing->>'inventory_item_id')::uuid;
      IF NOT EXISTS (
        SELECT 1 FROM public.inventory_items
        WHERE id = v_ing_item_id AND business_id = p_business_id AND deleted_at IS NULL
      ) THEN
        RAISE EXCEPTION 'Ingredient inventory item does not belong to this business';
      END IF;

      IF COALESCE((v_ing->>'quantity_required')::numeric, 0) <= 0 THEN
        RAISE EXCEPTION 'Ingredient quantity must be greater than zero';
      END IF;

      INSERT INTO public.recipe_ingredients (
        business_id, recipe_id, inventory_item_id, quantity_required, unit
      ) VALUES (
        p_business_id,
        v_recipe.id,
        v_ing_item_id,
        round((v_ing->>'quantity_required')::numeric, 3),
        trim(COALESCE(v_ing->>'unit', 'g'))
      );
    END LOOP;
  END IF;

  RETURN v_recipe;
END;
$$;

-- 3. Harden upsert_inventory_item & record_purchase supplier ownership check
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

  IF p_preferred_supplier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.suppliers
    WHERE id = p_preferred_supplier_id AND business_id = p_business_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Supplier does not belong to this business';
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

  IF p_supplier_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.suppliers
    WHERE id = p_supplier_id AND business_id = p_business_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Supplier does not belong to this business';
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
