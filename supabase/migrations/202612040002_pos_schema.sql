-- ============================================================================
-- Migration 0002: Complete Normalized POS, Menu, Billing, Inventory & Audit Schema
-- Hotel New Onkar - Smart POS & Management System
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 6. restaurant_tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.restaurant_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  table_number text NOT NULL,
  table_name text NOT NULL,
  section text NOT NULL DEFAULT 'Main Hall',
  seating_capacity integer NOT NULL DEFAULT 4 CHECK (seating_capacity > 0 AND seating_capacity <= 50),
  status public.table_status NOT NULL DEFAULT 'available',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_restaurant_tables_number
  ON public.restaurant_tables(business_id, table_number)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_restaurant_tables_status
  ON public.restaurant_tables(business_id, status)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_restaurant_tables_updated_at
  BEFORE UPDATE ON public.restaurant_tables
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. menu_categories
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.menu_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  billing_category public.billing_category NOT NULL DEFAULT 'food',
  sort_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_menu_categories_name
  ON public.menu_categories(business_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_menu_categories_updated_at
  BEFORE UPDATE ON public.menu_categories
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. menu_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.menu_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.menu_categories(id) ON DELETE RESTRICT,
  billing_category public.billing_category NOT NULL DEFAULT 'food',
  name text NOT NULL,
  description text,
  image_url text,
  selling_price numeric(12,2) NOT NULL CHECK (selling_price >= 0),
  purchase_cost numeric(12,2) CHECK (purchase_cost IS NULL OR purchase_cost >= 0),
  tax_percent numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (tax_percent >= 0 AND tax_percent <= 100),
  unit text NOT NULL DEFAULT 'plate',
  is_veg boolean,
  is_available boolean NOT NULL DEFAULT true,
  is_draft boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_menu_items_business_cat
  ON public.menu_items(business_id, category_id, billing_category)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_menu_items_updated_at
  BEFORE UPDATE ON public.menu_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. item_price_history
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.item_price_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE CASCADE,
  old_price numeric(12,2) NOT NULL,
  new_price numeric(12,2) NOT NULL,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reason text,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_item_price_history_item
  ON public.item_price_history(menu_item_id, changed_at DESC);

-- ----------------------------------------------------------------------------
-- 10. customers
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  phone text,
  notes text,
  total_visits integer NOT NULL DEFAULT 0 CHECK (total_visits >= 0),
  total_spent numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (total_spent >= 0),
  last_visit_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_phone
  ON public.customers(business_id, phone)
  WHERE phone IS NOT NULL AND deleted_at IS NULL;

CREATE TRIGGER trg_customers_updated_at
  BEFORE UPDATE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. orders & 12. order_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_number text NOT NULL,
  order_type public.order_type NOT NULL DEFAULT 'dine_in',
  table_id uuid REFERENCES public.restaurant_tables(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  assigned_waiter_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status public.order_status NOT NULL DEFAULT 'new',
  payment_status public.payment_status NOT NULL DEFAULT 'unpaid',
  subtotal numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (subtotal >= 0),
  discount_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
  tax_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
  total_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (total_amount >= 0),
  notes text,
  idempotency_key text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_number
  ON public.orders(business_id, order_number);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_idempotency
  ON public.orders(business_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- CRITICAL CONCURRENCY GUARD: Prevent two simultaneous active orders on the same table
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_order_per_table
  ON public.orders(table_id)
  WHERE table_id IS NOT NULL
    AND status IN ('new', 'in_progress', 'ready')
    AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_orders_business_status_created
  ON public.orders(business_id, status, created_at DESC);

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE RESTRICT,
  item_name_snapshot text NOT NULL,
  billing_category public.billing_category NOT NULL,
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  cost_price_snapshot numeric(12,2) CHECK (cost_price_snapshot IS NULL OR cost_price_snapshot >= 0),
  tax_percent numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (tax_percent >= 0),
  quantity numeric(10,3) NOT NULL CHECK (quantity > 0),
  line_subtotal numeric(12,2) NOT NULL CHECK (line_subtotal >= 0),
  line_tax numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (line_tax >= 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  notes text,
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  is_cancelled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON public.order_items(order_id);

CREATE TRIGGER trg_order_items_updated_at
  BEFORE UPDATE ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 13. invoices & 14. invoice_items (Immutable Financial Snapshots)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  invoice_number text NOT NULL,
  bill_scope text NOT NULL CHECK (bill_scope IN ('food', 'liquor', 'combined')),
  status public.invoice_status NOT NULL DEFAULT 'issued',
  subtotal numeric(12,2) NOT NULL CHECK (subtotal >= 0),
  discount_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
  discount_reason text,
  tax_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount >= 0),
  paid_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
  balance_amount numeric(12,2) GENERATED ALWAYS AS (GREATEST(total_amount - paid_amount, 0.00)) STORED,
  table_number_snapshot text,
  business_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text,
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancellation_reason text,
  stock_deducted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_number
  ON public.invoices(business_id, invoice_number);

CREATE UNIQUE INDEX IF NOT EXISTS uq_invoices_idempotency
  ON public.invoices(business_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_order_id ON public.invoices(order_id);
CREATE INDEX IF NOT EXISTS idx_invoices_issued_at ON public.invoices(business_id, issued_at DESC);

CREATE TRIGGER trg_invoices_updated_at
  BEFORE UPDATE ON public.invoices
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  order_item_id uuid REFERENCES public.order_items(id) ON DELETE SET NULL,
  menu_item_id uuid NOT NULL REFERENCES public.menu_items(id) ON DELETE RESTRICT,
  item_name_snapshot text NOT NULL,
  billing_category public.billing_category NOT NULL,
  unit_snapshot text NOT NULL DEFAULT 'plate',
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0),
  cost_price_snapshot numeric(12,2) CHECK (cost_price_snapshot IS NULL OR cost_price_snapshot >= 0),
  tax_percent numeric(5,2) NOT NULL DEFAULT 0.00 CHECK (tax_percent >= 0),
  quantity numeric(10,3) NOT NULL CHECK (quantity > 0),
  line_subtotal numeric(12,2) NOT NULL CHECK (line_subtotal >= 0),
  line_tax numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (line_tax >= 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice_id ON public.invoice_items(invoice_id);

-- ----------------------------------------------------------------------------
-- 15. payments & 16. payment_allocations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  payment_method public.payment_method NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  is_refund boolean NOT NULL DEFAULT false,
  reference_number text,
  notes text,
  idempotency_key text NOT NULL,
  received_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  authorized_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_idempotency
  ON public.payments(business_id, idempotency_key);

CREATE INDEX IF NOT EXISTS idx_payments_business_paid_at
  ON public.payments(business_id, paid_at DESC);

CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  allocated_amount numeric(12,2) NOT NULL CHECK (allocated_amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payment_id, invoice_id)
);

-- ----------------------------------------------------------------------------
-- 17. suppliers, 18. inventory_items, 19. inventory_movements
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  contact_person text,
  phone text,
  email text,
  gstin text,
  address text,
  category_focus text DEFAULT 'general',
  is_active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_suppliers_updated_at
  BEFORE UPDATE ON public.suppliers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  sku text,
  category_type public.billing_category NOT NULL DEFAULT 'food',
  sub_category text,
  unit text NOT NULL DEFAULT 'kg',
  opening_stock numeric(12,3) NOT NULL DEFAULT 0.000 CHECK (opening_stock >= 0),
  current_stock numeric(12,3) NOT NULL DEFAULT 0.000,
  minimum_stock numeric(12,3) NOT NULL DEFAULT 0.000 CHECK (minimum_stock >= 0),
  last_purchase_rate numeric(12,2) CHECK (last_purchase_rate IS NULL OR last_purchase_rate >= 0),
  preferred_supplier_id uuid REFERENCES public.suppliers(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_items_name
  ON public.inventory_items(business_id, lower(name))
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_inventory_items_updated_at
  BEFORE UPDATE ON public.inventory_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.inventory_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  inventory_item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  movement_type public.inventory_movement_type NOT NULL,
  quantity_delta numeric(12,3) NOT NULL,
  balance_after numeric(12,3) NOT NULL,
  reference_type text,
  reference_id uuid,
  notes text,
  idempotency_key text,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_inventory_movements_idempotency
  ON public.inventory_movements(business_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inventory_movements_item
  ON public.inventory_movements(inventory_item_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 20. recipes & 21. recipe_ingredients
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  menu_item_id uuid NOT NULL UNIQUE REFERENCES public.menu_items(id) ON DELETE CASCADE,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_recipes_updated_at
  BEFORE UPDATE ON public.recipes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.recipe_ingredients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  recipe_id uuid NOT NULL REFERENCES public.recipes(id) ON DELETE CASCADE,
  inventory_item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  quantity_required numeric(12,3) NOT NULL CHECK (quantity_required > 0),
  unit text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipe_id, inventory_item_id)
);

-- ----------------------------------------------------------------------------
-- 22. purchases & 23. purchase_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  invoice_reference text,
  purchase_date date NOT NULL DEFAULT CURRENT_DATE,
  category_type public.billing_category NOT NULL DEFAULT 'food',
  total_amount numeric(12,2) NOT NULL DEFAULT 0.00 CHECK (total_amount >= 0),
  payment_method public.payment_method NOT NULL DEFAULT 'cash',
  notes text,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_purchases_updated_at
  BEFORE UPDATE ON public.purchases
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  purchase_id uuid NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  inventory_item_id uuid NOT NULL REFERENCES public.inventory_items(id) ON DELETE RESTRICT,
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit_cost numeric(12,2) NOT NULL CHECK (unit_cost >= 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 24. expenses
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  category text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  expense_date date NOT NULL DEFAULT CURRENT_DATE,
  payment_method public.payment_method NOT NULL DEFAULT 'cash',
  description text,
  added_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_business_date
  ON public.expenses(business_id, expense_date DESC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER trg_expenses_updated_at
  BEFORE UPDATE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 25. audit_logs (Append-only immutable audit history)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role public.app_role,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  old_values jsonb,
  new_values jsonb,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_business_created
  ON public.audit_logs(business_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_entity
  ON public.audit_logs(entity_type, entity_id);
