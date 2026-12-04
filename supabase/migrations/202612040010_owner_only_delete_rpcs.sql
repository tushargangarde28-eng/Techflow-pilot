-- ============================================================================
-- Migration 0010: Owner-Only Delete RPCs Across All Operational & Master Data
-- Enforces is_owner(p_business_id) server-side, uses soft deletion to preserve
-- completed invoice/audit snapshots, and records every deletion in audit_logs.
-- ============================================================================

-- 1. Delete Table (Owner-only, blocks deleting table with active order)
CREATE OR REPLACE FUNCTION public.owner_delete_table(
  p_business_id uuid,
  p_table_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.restaurant_tables;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete tables';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.orders
    WHERE table_id = p_table_id
      AND status IN ('new', 'in_progress', 'ready')
      AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot delete a table while an active order is open';
  END IF;

  UPDATE public.restaurant_tables
  SET deleted_at = now(), is_active = false, updated_at = now()
  WHERE id = p_table_id AND business_id = p_business_id AND deleted_at IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Table not found';
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'table.deleted', 'restaurant_tables', p_table_id,
    jsonb_build_object('table_number', v_row.table_number, 'table_name', v_row.table_name)
  );

  RETURN true;
END;
$$;

-- 2. Delete Menu Item (Owner-only soft delete, preserves invoice snapshots)
CREATE OR REPLACE FUNCTION public.owner_delete_menu_item(
  p_business_id uuid,
  p_item_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.menu_items;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete menu items';
  END IF;

  UPDATE public.menu_items
  SET deleted_at = now(), is_available = false, updated_at = now()
  WHERE id = p_item_id AND business_id = p_business_id AND deleted_at IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Menu item not found';
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'menu.item_deleted', 'menu_items', p_item_id,
    jsonb_build_object('name', v_row.name, 'selling_price', v_row.selling_price)
  );

  RETURN true;
END;
$$;

-- 3. Delete Menu Category (Owner-only, requires no active menu items in category)
CREATE OR REPLACE FUNCTION public.owner_delete_menu_category(
  p_business_id uuid,
  p_category_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.menu_categories;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete menu categories';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.menu_items
    WHERE category_id = p_category_id AND deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Delete or move all menu items in this category before deleting the category';
  END IF;

  UPDATE public.menu_categories
  SET deleted_at = now(), is_active = false, updated_at = now()
  WHERE id = p_category_id AND business_id = p_business_id AND deleted_at IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Category not found';
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'menu.category_deleted', 'menu_categories', p_category_id,
    jsonb_build_object('name', v_row.name)
  );

  RETURN true;
END;
$$;

-- 4. Delete Order (Owner-only soft delete; blocks deleting if active non-cancelled invoice exists)
CREATE OR REPLACE FUNCTION public.owner_delete_order(
  p_business_id uuid,
  p_order_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete orders';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.invoices
    WHERE order_id = p_order_id AND status NOT IN ('cancelled', 'refunded')
  ) THEN
    RAISE EXCEPTION 'Order has an active or paid invoice. Cancel/refund the invoice first rather than deleting financial history.';
  END IF;

  UPDATE public.orders
  SET deleted_at = now(), updated_by = auth.uid(), updated_at = now()
  WHERE id = p_order_id;

  IF v_order.table_id IS NOT NULL THEN
    UPDATE public.restaurant_tables
    SET status = 'available', updated_at = now()
    WHERE id = v_order.table_id AND status IN ('occupied', 'bill_pending');
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'order.deleted', 'orders', p_order_id,
    jsonb_build_object('order_number', v_order.order_number, 'status', v_order.status, 'total_amount', v_order.total_amount)
  );

  RETURN true;
END;
$$;

-- 5. Delete Inventory Item (Owner-only soft delete, preserves movement ledger)
CREATE OR REPLACE FUNCTION public.owner_delete_inventory_item(
  p_business_id uuid,
  p_item_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.inventory_items;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete inventory items';
  END IF;

  DELETE FROM public.recipe_ingredients WHERE inventory_item_id = p_item_id;

  UPDATE public.inventory_items
  SET deleted_at = now(), is_active = false, updated_at = now()
  WHERE id = p_item_id AND business_id = p_business_id AND deleted_at IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item not found';
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'inventory.item_deleted', 'inventory_items', p_item_id,
    jsonb_build_object('name', v_row.name, 'current_stock', v_row.current_stock)
  );

  RETURN true;
END;
$$;

-- 6. Delete Supplier (Owner-only soft delete)
CREATE OR REPLACE FUNCTION public.owner_delete_supplier(
  p_business_id uuid,
  p_supplier_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.suppliers;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete suppliers';
  END IF;

  UPDATE public.suppliers
  SET deleted_at = now(), is_active = false, updated_at = now()
  WHERE id = p_supplier_id AND business_id = p_business_id AND deleted_at IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Supplier not found';
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'supplier.deleted', 'suppliers', p_supplier_id,
    jsonb_build_object('name', v_row.name)
  );

  RETURN true;
END;
$$;

-- 7. Delete Customer (Owner-only soft delete)
CREATE OR REPLACE FUNCTION public.owner_delete_customer(
  p_business_id uuid,
  p_customer_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.customers;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete customer records';
  END IF;

  UPDATE public.customers
  SET deleted_at = now(), updated_at = now()
  WHERE id = p_customer_id AND business_id = p_business_id AND deleted_at IS NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found';
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'customer.deleted', 'customers', p_customer_id,
    jsonb_build_object('full_name', v_row.full_name, 'phone', v_row.phone)
  );

  RETURN true;
END;
$$;

-- 8. Tighten soft_delete_expense to Owner-only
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
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete expense records';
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
    p_business_id, auth.uid(), 'owner', 'expense.deleted', 'expenses', p_expense_id,
    jsonb_build_object('category', v_row.category, 'amount', v_row.amount, 'date', v_row.expense_date)
  );

  RETURN true;
END;
$$;

-- 9. Remove Staff Membership (Owner-only, prevents self-removal)
CREATE OR REPLACE FUNCTION public.owner_remove_staff_member(
  p_business_id uuid,
  p_member_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.business_members;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can remove staff accounts';
  END IF;

  SELECT * INTO v_row
  FROM public.business_members
  WHERE id = p_member_id AND business_id = p_business_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff member not found';
  END IF;

  IF v_row.user_id = auth.uid() THEN
    RAISE EXCEPTION 'Owner cannot remove their own account';
  END IF;

  DELETE FROM public.business_members WHERE id = p_member_id;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'staff.removed', 'business_members', p_member_id,
    jsonb_build_object('user_id', v_row.user_id, 'role', v_row.role)
  );

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.owner_delete_table(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_menu_item(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_menu_category(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_order(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_inventory_item(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_supplier(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_delete_customer(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_remove_staff_member(uuid, uuid) TO authenticated;
