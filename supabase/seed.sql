-- ============================================================================
-- Seed Data: Hotel New Onkar, Nimgaon Gangarda, Ahilyanagar, Maharashtra, India
-- Note: Contains business setup, role permissions matrix, tables & categories.
--       NO fake sales, invoices, or dashboard numbers are seeded.
-- ============================================================================

DO $$
DECLARE
  v_business_id uuid := '11111111-1111-4111-8111-111111111111';
  v_perm record;
BEGIN
  -- 1. Business record
  INSERT INTO public.businesses (
    id, name, legal_name, address_line, village_city, district, state, country,
    currency_code, timezone, is_active
  ) VALUES (
    v_business_id,
    'Hotel New Onkar',
    'Hotel New Onkar Family Restaurant & Bar',
    'Nimgaon Gangarda, Tal. Karjat',
    'Nimgaon Gangarda',
    'Ahilyanagar',
    'Maharashtra',
    'India',
    'INR',
    'Asia/Kolkata',
    true
  )
  ON CONFLICT (id) DO NOTHING;

  -- 2. Default Business Settings
  INSERT INTO public.business_settings (
    business_id,
    invoice_prefix_food,
    invoice_prefix_liquor,
    invoice_prefix_combined,
    default_food_tax_percent,
    default_liquor_tax_percent,
    prices_include_tax,
    allow_combined_food_liquor_bill,
    receipt_paper_width_mm,
    receipt_footer_note
  ) VALUES (
    v_business_id,
    'HNO-F',
    'HNO-L',
    'HNO',
    5.00,
    0.00,
    false,
    true,
    80,
    'Thank you for dining at Hotel New Onkar, Nimgaon Gangarda! Visit again.'
  )
  ON CONFLICT (business_id) DO NOTHING;

  -- 3. Granular Role Permissions Matrix
  FOR v_perm IN
    SELECT * FROM (VALUES
      -- Tables
      ('tables.view',                'View live tables and statuses',                 true,  true,  true),
      ('tables.configure',           'Add, rename, and resize tables',                true,  true,  false),
      ('tables.update_status',       'Open, close, merge, and transfer tables',       true,  true,  true),
      -- Orders
      ('orders.create',              'Create dine-in, takeaway, and parcel orders',   true,  true,  true),
      ('orders.update',              'Add items and modify active order quantities',  true,  true,  true),
      ('orders.remove_item',         'Remove items from active orders',               true,  true,  false),
      ('orders.cancel',              'Cancel active orders',                          true,  true,  false),
      -- Billing & Payments
      ('billing.view',               'View current and previous bills',               true,  true,  true),
      ('billing.generate',           'Generate food, liquor, and combined invoices',  true,  true,  true),
      ('billing.apply_discount',     'Apply discounts to bills',                      true,  true,  false),
      ('billing.accept_payment',     'Accept Cash, UPI, Card, and split payments',    true,  true,  true),
      ('billing.reprint',            'Print and reprint authorized invoices',         true,  true,  true),
      ('billing.cancel_or_refund',   'Authorize bill cancellations and refunds',      true,  false, false),
      -- Menu
      ('menu.view',                  'View food and liquor menu items',               true,  true,  true),
      ('menu.toggle_availability',   'Mark menu items available or out of stock',     true,  true,  false),
      ('menu.manage',                'Create/edit menu items and change prices',      true,  false, false),
      -- Inventory & Expenses
      ('inventory.view',             'View stock levels and low-stock alerts',        true,  true,  false),
      ('inventory.manage',           'Manage stock additions, purchases, recipes',    true,  false, false),
      ('expenses.view',              'View recorded business expenses',               true,  true,  false),
      ('expenses.manage',            'Add and edit daily expenses',                   true,  true,  false),
      -- Customers, Reports & Settings
      ('customers.manage',           'Create and edit customer records',              true,  true,  true),
      ('reports.view_operational',   'View daily sales and billing reports',          true,  true,  false),
      ('reports.view_financial',     'View profit, cost, and full financial reports', true,  false, false),
      ('audit.view',                 'View immutable financial & system audit logs',  true,  false, false),
      ('settings.manage',            'Manage business, tax, invoice, and staff',      true,  false, false)
    ) AS t(perm_key, descr, allow_owner, allow_manager, allow_cashier)
  LOOP
    INSERT INTO public.role_permissions (business_id, role, permission_key, description, is_allowed)
    VALUES
      (v_business_id, 'owner',   v_perm.perm_key, v_perm.descr, v_perm.allow_owner),
      (v_business_id, 'manager', v_perm.perm_key, v_perm.descr, v_perm.allow_manager),
      (v_business_id, 'cashier', v_perm.perm_key, v_perm.descr, v_perm.allow_cashier)
    ON CONFLICT (business_id, role, permission_key) DO NOTHING;
  END LOOP;

  -- 4. Default Menu Categories (Food & Liquor separated)
  INSERT INTO public.menu_categories (business_id, name, billing_category, sort_order) VALUES
    (v_business_id, 'Starters',     'food',   1),
    (v_business_id, 'Main Course',  'food',   2),
    (v_business_id, 'Rice & Breads','food',   3),
    (v_business_id, 'Snacks',       'food',   4),
    (v_business_id, 'Soft Drinks',  'food',   5),
    (v_business_id, 'Bar Items',    'liquor', 6)
  ON CONFLICT DO NOTHING;

  -- 5. Initial Dining Tables (Configurable by Owner/Manager in Phase 2)
  INSERT INTO public.restaurant_tables (business_id, table_number, table_name, section, seating_capacity, status, sort_order) VALUES
    (v_business_id, '01', 'Table 01', 'Main Hall', 4, 'available', 1),
    (v_business_id, '02', 'Table 02', 'Main Hall', 4, 'available', 2),
    (v_business_id, '03', 'Table 03', 'Main Hall', 4, 'available', 3),
    (v_business_id, '04', 'Table 04', 'Main Hall', 6, 'available', 4),
    (v_business_id, '05', 'Table 05', 'Family Section', 6, 'available', 5),
    (v_business_id, '06', 'Table 06', 'Family Section', 8, 'available', 6),
    (v_business_id, 'B1', 'Bar 01',   'Bar Lounge', 4, 'available', 7),
    (v_business_id, 'B2', 'Bar 02',   'Bar Lounge', 4, 'available', 8)
  ON CONFLICT DO NOTHING;
END $$;
