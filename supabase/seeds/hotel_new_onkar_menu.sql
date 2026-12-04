-- ============================================================================
-- Hotel New Onkar (Nimgaon Gangarda, Ahilyanagar) - Full Restaurant & Bar Menu
-- Idempotent SQL script: safe to run in Supabase SQL Editor even if starter
-- items were already inserted.
-- ============================================================================

DO $$
DECLARE
  v_business_id uuid := '11111111-1111-4111-8111-111111111111';
  v_cat_starters uuid;
  v_cat_main     uuid;
  v_cat_thali    uuid;
  v_cat_rice     uuid;
  v_cat_snacks   uuid;
  v_cat_soft     uuid;
  v_cat_bar      uuid;
BEGIN
  -- 1. Ensure Menu Categories exist
  INSERT INTO public.menu_categories (business_id, name, billing_category, sort_order) VALUES
    (v_business_id, 'Starters',      'food',   1),
    (v_business_id, 'Main Course',   'food',   2),
    (v_business_id, 'Special Thalis','food',   3),
    (v_business_id, 'Rice & Breads', 'food',   4),
    (v_business_id, 'Snacks',        'food',   5),
    (v_business_id, 'Soft Drinks',   'food',   6),
    (v_business_id, 'Bar Items',     'liquor', 7)
  ON CONFLICT DO NOTHING;

  SELECT id INTO v_cat_starters FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'starters' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_cat_main     FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'main course' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_cat_thali    FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'special thalis' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_cat_rice     FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'rice & breads' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_cat_snacks   FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'snacks' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_cat_soft     FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'soft drinks' AND deleted_at IS NULL LIMIT 1;
  SELECT id INTO v_cat_bar      FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'bar items' AND deleted_at IS NULL LIMIT 1;

  -- 2. Insert Menu Items (skips any item name that already exists)
  INSERT INTO public.menu_items (
    business_id, category_id, billing_category, name, selling_price, purchase_cost,
    tax_percent, unit, is_veg, is_available, is_draft
  )
  SELECT
    v_business_id, v.cat_id, v.b_cat::public.billing_category, v.item_name,
    v.price, v.cost, v.tax_pct, v.unit_name, v.veg, true, false
  FROM (
    VALUES
      -- Starters (Veg & Non-Veg)
      (v_cat_starters, 'food', 'Paneer Tikka',              220.00,  95.00, 5.00, 'plate', true),
      (v_cat_starters, 'food', 'Paneer Chilli Dry',         210.00,  85.00, 5.00, 'plate', true),
      (v_cat_starters, 'food', 'Veg Manchurian Dry',        160.00,  55.00, 5.00, 'plate', true),
      (v_cat_starters, 'food', 'Veg Crispy',                180.00,  65.00, 5.00, 'plate', true),
      (v_cat_starters, 'food', 'Hara Bhara Kabab',          170.00,  60.00, 5.00, 'plate', true),
      (v_cat_starters, 'food', 'Chicken Tandoori Half',     280.00, 130.00, 5.00, 'plate', false),
      (v_cat_starters, 'food', 'Chicken Tandoori Full',     480.00, 230.00, 5.00, 'plate', false),
      (v_cat_starters, 'food', 'Chicken Chilli Dry',        240.00, 105.00, 5.00, 'plate', false),
      (v_cat_starters, 'food', 'Chicken 65',                250.00, 110.00, 5.00, 'plate', false),
      (v_cat_starters, 'food', 'Chicken Lollipop (6 pcs)',  230.00, 100.00, 5.00, 'plate', false),
      (v_cat_starters, 'food', 'Fish Fry',                  290.00, 140.00, 5.00, 'plate', false),

      -- Main Course (Veg & Non-Veg)
      (v_cat_main,     'food', 'Paneer Butter Masala',      240.00,  90.00, 5.00, 'plate', true),
      (v_cat_main,     'food', 'Kaju Paneer Masala',        270.00, 110.00, 5.00, 'plate', true),
      (v_cat_main,     'food', 'Shev Bhaji (Khandeshi)',    160.00,  50.00, 5.00, 'plate', true),
      (v_cat_main,     'food', 'Veg Kolhapuri',             190.00,  65.00, 5.00, 'plate', true),
      (v_cat_main,     'food', 'Dal Tadka',                 160.00,  45.00, 5.00, 'plate', true),
      (v_cat_main,     'food', 'Dal Fry',                   140.00,  40.00, 5.00, 'plate', true),
      (v_cat_main,     'food', 'Chicken Sukka',             260.00, 120.00, 5.00, 'plate', false),
      (v_cat_main,     'food', 'Chicken Masala',            240.00, 110.00, 5.00, 'plate', false),
      (v_cat_main,     'food', 'Chicken Handi Half',        340.00, 165.00, 5.00, 'handi', false),
      (v_cat_main,     'food', 'Chicken Handi Full',        580.00, 290.00, 5.00, 'handi', false),
      (v_cat_main,     'food', 'Mutton Sukka',              340.00, 175.00, 5.00, 'plate', false),
      (v_cat_main,     'food', 'Mutton Handi Half',         380.00, 195.00, 5.00, 'handi', false),
      (v_cat_main,     'food', 'Mutton Handi Full',         680.00, 360.00, 5.00, 'handi', false),
      (v_cat_main,     'food', 'Egg Curry',                 170.00,  65.00, 5.00, 'plate', false),

      -- Special Thalis
      (v_cat_thali,    'food', 'Special Veg Thali',         210.00,  85.00, 5.00, 'thali', true),
      (v_cat_thali,    'food', 'Special Chicken Thali',     290.00, 135.00, 5.00, 'thali', false),
      (v_cat_thali,    'food', 'Special Mutton Thali',      390.00, 195.00, 5.00, 'thali', false),
      (v_cat_thali,    'food', 'Special Fish Thali',        340.00, 160.00, 5.00, 'thali', false),

      -- Rice & Breads
      (v_cat_rice,     'food', 'Plain Chapati',              20.00,   6.00, 5.00, 'piece', true),
      (v_cat_rice,     'food', 'Tandoori Roti',              25.00,   7.00, 5.00, 'piece', true),
      (v_cat_rice,     'food', 'Butter Roti',                30.00,   8.00, 5.00, 'piece', true),
      (v_cat_rice,     'food', 'Butter Naan',                50.00,  14.00, 5.00, 'piece', true),
      (v_cat_rice,     'food', 'Garlic Naan',                65.00,  18.00, 5.00, 'piece', true),
      (v_cat_rice,     'food', 'Jowar / Bajri Bhakari',      35.00,  10.00, 5.00, 'piece', true),
      (v_cat_rice,     'food', 'Jeera Rice',                140.00,  35.00, 5.00, 'plate', true),
      (v_cat_rice,     'food', 'Veg Pulav',                 180.00,  55.00, 5.00, 'plate', true),
      (v_cat_rice,     'food', 'Chicken Biryani',           240.00, 105.00, 5.00, 'plate', false),
      (v_cat_rice,     'food', 'Mutton Biryani',            320.00, 155.00, 5.00, 'plate', false),
      (v_cat_rice,     'food', 'Indrayani Steam Rice',      120.00,  30.00, 5.00, 'plate', true),

      -- Snacks & Chakna
      (v_cat_snacks,   'food', 'Roasted Papad',              25.00,   6.00, 5.00, 'piece', true),
      (v_cat_snacks,   'food', 'Masala Papad',               45.00,  12.00, 5.00, 'piece', true),
      (v_cat_snacks,   'food', 'Peanut Masala',              90.00,  30.00, 5.00, 'plate', true),
      (v_cat_snacks,   'food', 'Green Salad',                70.00,  20.00, 5.00, 'plate', true),
      (v_cat_snacks,   'food', 'Boiled Egg Bhurji',         110.00,  40.00, 5.00, 'plate', false),
      (v_cat_snacks,   'food', 'French Fries',              120.00,  38.00, 5.00, 'plate', true),

      -- Soft Drinks & Mixers
      (v_cat_soft,     'food', 'Mineral Water 1L',           25.00,  12.00, 5.00, 'bottle', true),
      (v_cat_soft,     'food', 'Soda 750ml',                 35.00,  16.00, 5.00, 'bottle', true),
      (v_cat_soft,     'food', 'Fresh Lime Soda',            60.00,  15.00, 5.00, 'glass',  true),
      (v_cat_soft,     'food', 'Cold Drink 500ml',           50.00,  28.00, 5.00, 'bottle', true),
      (v_cat_soft,     'food', 'Masala Chaas / Buttermilk',  45.00,  12.00, 5.00, 'glass',  true),
      (v_cat_soft,     'food', 'Red Bull 250ml',            150.00,  95.00, 5.00, 'can',    true),

      -- Bar / Liquor Items
      (v_cat_bar,      'liquor', 'Kingfisher Strong 650ml',   220.00, 135.00, 0.00, 'bottle', NULL),
      (v_cat_bar,      'liquor', 'Kingfisher Ultra 650ml',    260.00, 165.00, 0.00, 'bottle', NULL),
      (v_cat_bar,      'liquor', 'Budweiser Magnum 650ml',    290.00, 185.00, 0.00, 'bottle', NULL),
      (v_cat_bar,      'liquor', 'Tuborg Strong 650ml',       210.00, 130.00, 0.00, 'bottle', NULL),
      (v_cat_bar,      'liquor', 'Royal Stag 30ml Peg',        80.00,  35.00, 0.00, '30ml',   NULL),
      (v_cat_bar,      'liquor', 'Royal Stag 60ml Peg',       140.00,  65.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'Imperial Blue 60ml Peg',    130.00,  60.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'McDowells No.1 60ml Peg',   120.00,  55.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'Blenders Pride 60ml Peg',   190.00,  90.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'Signature Rare 60ml Peg',   210.00, 100.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'Antiquity Blue 60ml Peg',   240.00, 115.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', '100 Pipers 60ml Peg',       320.00, 160.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'Old Monk Rum 60ml Peg',     120.00,  55.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'Bacardi White Rum 60ml',    180.00,  85.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'Magic Moments Vodka 60ml',  150.00,  70.00, 0.00, '60ml',   NULL),
      (v_cat_bar,      'liquor', 'Smirnoff Vodka 60ml',       200.00,  95.00, 0.00, '60ml',   NULL)
  ) AS v(cat_id, b_cat, item_name, price, cost, tax_pct, unit_name, veg)
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.menu_items mi
    WHERE mi.business_id = v_business_id
      AND lower(mi.name) = lower(v.item_name)
      AND mi.deleted_at IS NULL
  );
END $$;
