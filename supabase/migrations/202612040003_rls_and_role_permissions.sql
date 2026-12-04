-- ============================================================================
-- Migration 0003: Row Level Security (RLS) on ALL Exposed Tables
-- Enforces Owner / Manager / Cashier security boundaries at database level.
-- ============================================================================

-- Enable RLS on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.restaurant_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recipe_ingredients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- profiles: users can read co-members in same business; update own non-privileged info
-- ----------------------------------------------------------------------------
CREATE POLICY "profiles_select_own_or_coworker"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.business_members bm1
      JOIN public.business_members bm2 ON bm1.business_id = bm2.business_id
      WHERE bm1.user_id = auth.uid()
        AND bm1.is_active = true
        AND bm2.user_id = profiles.id
    )
  );

CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- ----------------------------------------------------------------------------
-- businesses: members can read; only owner can update
-- ----------------------------------------------------------------------------
CREATE POLICY "businesses_select_member"
  ON public.businesses FOR SELECT TO authenticated
  USING (public.is_business_member(id));

CREATE POLICY "businesses_update_owner"
  ON public.businesses FOR UPDATE TO authenticated
  USING (public.is_owner(id))
  WITH CHECK (public.is_owner(id));

-- ----------------------------------------------------------------------------
-- business_members: members can read staff roster; ONLY owner can insert/update
-- ----------------------------------------------------------------------------
CREATE POLICY "business_members_select_member"
  ON public.business_members FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "business_members_insert_owner"
  ON public.business_members FOR INSERT TO authenticated
  WITH CHECK (public.is_owner(business_id));

CREATE POLICY "business_members_update_owner"
  ON public.business_members FOR UPDATE TO authenticated
  USING (public.is_owner(business_id))
  WITH CHECK (public.is_owner(business_id));

-- ----------------------------------------------------------------------------
-- role_permissions: members can read; ONLY owner can insert/update
-- ----------------------------------------------------------------------------
CREATE POLICY "role_permissions_select_member"
  ON public.role_permissions FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "role_permissions_insert_owner"
  ON public.role_permissions FOR INSERT TO authenticated
  WITH CHECK (public.is_owner(business_id));

CREATE POLICY "role_permissions_update_owner"
  ON public.role_permissions FOR UPDATE TO authenticated
  USING (public.is_owner(business_id))
  WITH CHECK (public.is_owner(business_id));

-- ----------------------------------------------------------------------------
-- business_settings: members can read; ONLY owner can update
-- ----------------------------------------------------------------------------
CREATE POLICY "business_settings_select_member"
  ON public.business_settings FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "business_settings_update_owner"
  ON public.business_settings FOR UPDATE TO authenticated
  USING (public.is_owner(business_id))
  WITH CHECK (public.is_owner(business_id));

-- ----------------------------------------------------------------------------
-- restaurant_tables: members can read; table management permission required for write
-- ----------------------------------------------------------------------------
CREATE POLICY "restaurant_tables_select_member"
  ON public.restaurant_tables FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "restaurant_tables_insert_perm"
  ON public.restaurant_tables FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'tables.configure'));

CREATE POLICY "restaurant_tables_update_perm"
  ON public.restaurant_tables FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'tables.update_status') OR public.has_permission(business_id, 'tables.configure'))
  WITH CHECK (public.has_permission(business_id, 'tables.update_status') OR public.has_permission(business_id, 'tables.configure'));

-- ----------------------------------------------------------------------------
-- menu_categories, menu_items, item_price_history
-- ----------------------------------------------------------------------------
CREATE POLICY "menu_categories_select_member"
  ON public.menu_categories FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "menu_categories_write_perm"
  ON public.menu_categories FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'menu.manage'))
  WITH CHECK (public.has_permission(business_id, 'menu.manage'));

CREATE POLICY "menu_items_select_member"
  ON public.menu_items FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "menu_items_insert_perm"
  ON public.menu_items FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'menu.manage'));

CREATE POLICY "menu_items_update_perm"
  ON public.menu_items FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'menu.manage') OR public.has_permission(business_id, 'menu.toggle_availability'))
  WITH CHECK (public.has_permission(business_id, 'menu.manage') OR public.has_permission(business_id, 'menu.toggle_availability'));

CREATE POLICY "item_price_history_select_member"
  ON public.item_price_history FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "item_price_history_insert_perm"
  ON public.item_price_history FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'menu.manage'));

-- ----------------------------------------------------------------------------
-- customers
-- ----------------------------------------------------------------------------
CREATE POLICY "customers_select_member"
  ON public.customers FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "customers_write_perm"
  ON public.customers FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'orders.create') OR public.has_permission(business_id, 'customers.manage'));

CREATE POLICY "customers_update_perm"
  ON public.customers FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'orders.create') OR public.has_permission(business_id, 'customers.manage'))
  WITH CHECK (public.has_permission(business_id, 'orders.create') OR public.has_permission(business_id, 'customers.manage'));

-- ----------------------------------------------------------------------------
-- orders & order_items
-- ----------------------------------------------------------------------------
CREATE POLICY "orders_select_member"
  ON public.orders FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "orders_insert_perm"
  ON public.orders FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'orders.create'));

CREATE POLICY "orders_update_perm"
  ON public.orders FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'orders.update'))
  WITH CHECK (public.has_permission(business_id, 'orders.update'));

CREATE POLICY "order_items_select_member"
  ON public.order_items FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "order_items_insert_perm"
  ON public.order_items FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'orders.update'));

CREATE POLICY "order_items_update_perm"
  ON public.order_items FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'orders.update'))
  WITH CHECK (public.has_permission(business_id, 'orders.update'));

-- ----------------------------------------------------------------------------
-- invoices, invoice_items, payments, payment_allocations
-- NO DELETE allowed on financial tables for any authenticated user!
-- ----------------------------------------------------------------------------
CREATE POLICY "invoices_select_perm"
  ON public.invoices FOR SELECT TO authenticated
  USING (public.has_permission(business_id, 'billing.view') OR public.is_business_member(business_id));

CREATE POLICY "invoices_insert_perm"
  ON public.invoices FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'billing.generate'));

CREATE POLICY "invoices_update_perm"
  ON public.invoices FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'billing.cancel_or_refund'))
  WITH CHECK (public.has_permission(business_id, 'billing.cancel_or_refund'));

CREATE POLICY "invoice_items_select_member"
  ON public.invoice_items FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "invoice_items_insert_perm"
  ON public.invoice_items FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'billing.generate'));

CREATE POLICY "payments_select_member"
  ON public.payments FOR SELECT TO authenticated
  USING (public.has_permission(business_id, 'billing.view') OR public.is_business_member(business_id));

CREATE POLICY "payments_insert_perm"
  ON public.payments FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'billing.accept_payment'));

CREATE POLICY "payment_allocations_select_member"
  ON public.payment_allocations FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "payment_allocations_insert_perm"
  ON public.payment_allocations FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'billing.accept_payment'));

-- ----------------------------------------------------------------------------
-- Inventory, Recipes, Suppliers, Purchases
-- ----------------------------------------------------------------------------
CREATE POLICY "suppliers_select_member"
  ON public.suppliers FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "suppliers_write_perm"
  ON public.suppliers FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'inventory.manage'))
  WITH CHECK (public.has_permission(business_id, 'inventory.manage'));

CREATE POLICY "inventory_items_select_member"
  ON public.inventory_items FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "inventory_items_write_perm"
  ON public.inventory_items FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'inventory.manage'))
  WITH CHECK (public.has_permission(business_id, 'inventory.manage'));

CREATE POLICY "inventory_movements_select_member"
  ON public.inventory_movements FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "inventory_movements_insert_perm"
  ON public.inventory_movements FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'inventory.manage'));

CREATE POLICY "recipes_select_member"
  ON public.recipes FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "recipes_write_perm"
  ON public.recipes FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'menu.manage') OR public.has_permission(business_id, 'inventory.manage'))
  WITH CHECK (public.has_permission(business_id, 'menu.manage') OR public.has_permission(business_id, 'inventory.manage'));

CREATE POLICY "recipe_ingredients_select_member"
  ON public.recipe_ingredients FOR SELECT TO authenticated
  USING (public.is_business_member(business_id));

CREATE POLICY "recipe_ingredients_write_perm"
  ON public.recipe_ingredients FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'menu.manage') OR public.has_permission(business_id, 'inventory.manage'))
  WITH CHECK (public.has_permission(business_id, 'menu.manage') OR public.has_permission(business_id, 'inventory.manage'));

CREATE POLICY "purchases_select_perm"
  ON public.purchases FOR SELECT TO authenticated
  USING (public.has_permission(business_id, 'inventory.manage') OR public.has_permission(business_id, 'reports.view_operational'));

CREATE POLICY "purchases_write_perm"
  ON public.purchases FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'inventory.manage'))
  WITH CHECK (public.has_permission(business_id, 'inventory.manage'));

CREATE POLICY "purchase_items_select_perm"
  ON public.purchase_items FOR SELECT TO authenticated
  USING (public.has_permission(business_id, 'inventory.manage') OR public.has_permission(business_id, 'reports.view_operational'));

CREATE POLICY "purchase_items_write_perm"
  ON public.purchase_items FOR ALL TO authenticated
  USING (public.has_permission(business_id, 'inventory.manage'))
  WITH CHECK (public.has_permission(business_id, 'inventory.manage'));

-- ----------------------------------------------------------------------------
-- expenses
-- ----------------------------------------------------------------------------
CREATE POLICY "expenses_select_perm"
  ON public.expenses FOR SELECT TO authenticated
  USING (public.has_permission(business_id, 'expenses.view'));

CREATE POLICY "expenses_insert_perm"
  ON public.expenses FOR INSERT TO authenticated
  WITH CHECK (public.has_permission(business_id, 'expenses.manage'));

CREATE POLICY "expenses_update_perm"
  ON public.expenses FOR UPDATE TO authenticated
  USING (public.has_permission(business_id, 'expenses.manage'))
  WITH CHECK (public.has_permission(business_id, 'expenses.manage'));

-- ----------------------------------------------------------------------------
-- audit_logs: Append-only; readable only with audit.view (Owner by default)
-- ----------------------------------------------------------------------------
CREATE POLICY "audit_logs_select_perm"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (public.has_permission(business_id, 'audit.view'));

CREATE POLICY "audit_logs_insert_member"
  ON public.audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.is_business_member(business_id));
