-- ============================================================================
-- Migration 0006: Starter Menu Items for Hotel New Onkar (Food & Bar)
-- Enables immediate table ordering & testing in Phase 2 (editable in Phase 3)
-- ============================================================================

DO $$
DECLARE
  v_business_id uuid := '11111111-1111-4111-8111-111111111111';
  v_cat_starters uuid;
  v_cat_main uuid;
  v_cat_rice uuid;
  v_cat_snacks uuid;
  v_cat_soft uuid;
  v_cat_bar uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.businesses WHERE id = v_business_id) THEN
    RETURN;
  END IF;

  SELECT id INTO v_cat_starters FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'starters' LIMIT 1;
  SELECT id INTO v_cat_main     FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'main course' LIMIT 1;
  SELECT id INTO v_cat_rice     FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'rice & breads' LIMIT 1;
  SELECT id INTO v_cat_snacks   FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'snacks' LIMIT 1;
  SELECT id INTO v_cat_soft     FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'soft drinks' LIMIT 1;
  SELECT id INTO v_cat_bar      FROM public.menu_categories WHERE business_id = v_business_id AND lower(name) = 'bar items' LIMIT 1;

  -- Only insert starter items if menu_items is currently empty for this business
  IF NOT EXISTS (SELECT 1 FROM public.menu_items WHERE business_id = v_business_id) THEN
    INSERT INTO public.menu_items (business_id, category_id, billing_category, name, selling_price, purchase_cost, tax_percent, unit, is_veg, is_available)
    VALUES
      (v_business_id, v_cat_starters, 'food', 'Paneer Tikka',           220.00,  95.00, 5.00, 'plate', true,  true),
      (v_business_id, v_cat_starters, 'food', 'Chicken Tandoori Half',  280.00, 130.00, 5.00, 'plate', false, true),
      (v_business_id, v_cat_starters, 'food', 'Veg Crispy',             180.00,  65.00, 5.00, 'plate', true,  true),
      (v_business_id, v_cat_main,     'food', 'Paneer Butter Masala',   240.00,  90.00, 5.00, 'plate', true,  true),
      (v_business_id, v_cat_main,     'food', 'Mutton Handi Half',      380.00, 195.00, 5.00, 'handi', false, true),
      (v_business_id, v_cat_main,     'food', 'Chicken Sukka',          260.00, 120.00, 5.00, 'plate', false, true),
      (v_business_id, v_cat_main,     'food', 'Dal Tadka',              160.00,  45.00, 5.00, 'plate', true,  true),
      (v_business_id, v_cat_rice,     'food', 'Butter Roti',             30.00,   8.00, 5.00, 'piece', true,  true),
      (v_business_id, v_cat_rice,     'food', 'Jeera Rice',             140.00,  35.00, 5.00, 'plate', true,  true),
      (v_business_id, v_cat_snacks,   'food', 'Masala Papad',            45.00,  12.00, 5.00, 'piece', true,  true),
      (v_business_id, v_cat_soft,     'food', 'Mineral Water 1L',        25.00,  12.00, 5.00, 'bottle', true, true),
      (v_business_id, v_cat_soft,     'food', 'Fresh Lime Soda',         60.00,  15.00, 5.00, 'glass', true,  true),
      (v_business_id, v_cat_bar,      'liquor', 'Kingfisher Strong 650ml', 220.00, 135.00, 0.00, 'bottle', NULL, true),
      (v_business_id, v_cat_bar,      'liquor', 'Royal Stag 60ml Peg',     140.00,  65.00, 0.00, '60ml',   NULL, true),
      (v_business_id, v_cat_bar,      'liquor', 'Blenders Pride 60ml Peg', 190.00,  90.00, 0.00, '60ml',   NULL, true),
      (v_business_id, v_cat_bar,      'liquor', 'Old Monk Rum 60ml Peg',   120.00,  55.00, 0.00, '60ml',   NULL, true);
  END IF;
END $$;
