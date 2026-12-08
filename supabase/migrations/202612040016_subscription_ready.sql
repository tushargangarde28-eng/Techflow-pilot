-- ============================================================================
-- Migration 0016: RestoPilot Subscription-Ready Architecture (Pre-Billing Mode)
-- Prepares plans, business_subscriptions, and business_entitlements WITHOUT
-- activating live payment collection or blocking any tenant POS workflows.
-- ============================================================================

-- 1. Subscription Enums
DO $$ BEGIN
  CREATE TYPE public.subscription_status_enum AS ENUM (
    'free_access',
    'trialing',
    'active',
    'past_due',
    'paused',
    'cancelled',
    'expired'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.billing_interval_enum AS ENUM (
    'free',
    'monthly',
    'yearly',
    'custom'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Subscription Plans Catalog (Platform-level catalog)
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  billing_interval public.billing_interval_enum NOT NULL DEFAULT 'monthly',
  price_inr numeric(10,2) NOT NULL DEFAULT 0 CHECK (price_inr >= 0),
  is_billing_enabled boolean NOT NULL DEFAULT false,
  is_public boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  default_limits jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_subscription_plans_updated_at
  BEFORE UPDATE ON public.subscription_plans
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Seed baseline plans (all with is_billing_enabled = false in pre-billing phase)
INSERT INTO public.subscription_plans (
  plan_code, name, description, billing_interval, price_inr, is_billing_enabled, is_public, sort_order, default_limits
) VALUES
  (
    'early_access',
    'RestoPilot Early Access (Free)',
    'Full Restaurant & Bar POS capabilities with zero subscription charges during early access.',
    'free',
    0.00,
    false,
    true,
    1,
    jsonb_build_object(
      'max_tables', NULL,
      'max_staff_users', NULL,
      'max_menu_items', NULL,
      'feature.liquor_billing', true,
      'feature.inventory', true,
      'feature.reports_financial', true,
      'feature.audit_logs', true
    )
  ),
  (
    'starter',
    'Starter POS',
    'Single-outlet dining & takeaway POS with table management and GST billing.',
    'monthly',
    999.00,
    false,
    true,
    2,
    jsonb_build_object(
      'max_tables', 25,
      'max_staff_users', 8,
      'max_menu_items', 250,
      'feature.liquor_billing', false,
      'feature.inventory', true,
      'feature.reports_financial', true,
      'feature.audit_logs', true
    )
  ),
  (
    'growth_bar',
    'Growth Restaurant & Bar',
    'Complete Restaurant + Bar / Permit Room split billing, recipe inventory, and full analytics.',
    'monthly',
    1999.00,
    false,
    true,
    3,
    jsonb_build_object(
      'max_tables', 80,
      'max_staff_users', 25,
      'max_menu_items', 1000,
      'feature.liquor_billing', true,
      'feature.inventory', true,
      'feature.reports_financial', true,
      'feature.audit_logs', true
    )
  ),
  (
    'enterprise',
    'Multi-Outlet Pro',
    'Custom capacity, multi-branch readiness, and dedicated onboarding support.',
    'monthly',
    3999.00,
    false,
    true,
    4,
    jsonb_build_object(
      'max_tables', NULL,
      'max_staff_users', NULL,
      'max_menu_items', NULL,
      'feature.liquor_billing', true,
      'feature.inventory', true,
      'feature.reports_financial', true,
      'feature.audit_logs', true
    )
  )
ON CONFLICT (plan_code) DO NOTHING;

-- 3. Business Subscriptions (One active subscription record per business)
CREATE TABLE IF NOT EXISTS public.business_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES public.subscription_plans(id) ON DELETE RESTRICT,
  status public.subscription_status_enum NOT NULL DEFAULT 'free_access',
  billing_enabled boolean NOT NULL DEFAULT false,
  is_grandfathered boolean NOT NULL DEFAULT false,
  trial_starts_at timestamptz,
  trial_ends_at timestamptz,
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_period_ends_at timestamptz,
  notes text,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_business_subscriptions_updated_at
  BEFORE UPDATE ON public.business_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Business Entitlements (Feature flags & numeric quotas per tenant)
CREATE TABLE IF NOT EXISTS public.business_entitlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  entitlement_key text NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  limit_value integer CHECK (limit_value IS NULL OR limit_value >= 0),
  source text NOT NULL DEFAULT 'plan' CHECK (source IN ('plan', 'override')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, entitlement_key)
);

CREATE INDEX IF NOT EXISTS idx_business_entitlements_biz
  ON public.business_entitlements(business_id);

CREATE TRIGGER trg_business_entitlements_updated_at
  BEFORE UPDATE ON public.business_entitlements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Helper: initialize or sync default subscription + baseline entitlements for a business
CREATE OR REPLACE FUNCTION public.provision_business_subscription_defaults(p_business_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_early_plan_id uuid;
  v_is_hno boolean := (p_business_id = '11111111-1111-4111-8111-111111111111'::uuid);
  v_key text;
BEGIN
  SELECT id INTO v_early_plan_id
  FROM public.subscription_plans
  WHERE plan_code = 'early_access'
  LIMIT 1;

  IF v_early_plan_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.business_subscriptions (
    business_id,
    plan_id,
    status,
    billing_enabled,
    is_grandfathered,
    current_period_start,
    notes
  ) VALUES (
    p_business_id,
    v_early_plan_id,
    'free_access'::public.subscription_status_enum,
    false,
    v_is_hno,
    now(),
    CASE
      WHEN v_is_hno THEN 'Founding Hotel New Onkar account — Pre-billing Free Access'
      ELSE 'Early Access Pre-billing Mode — No live charges'
    END
  )
  ON CONFLICT (business_id) DO NOTHING;

  FOREACH v_key IN ARRAY ARRAY[
    'max_tables',
    'max_staff_users',
    'max_menu_items',
    'feature.liquor_billing',
    'feature.inventory',
    'feature.reports_financial',
    'feature.audit_logs'
  ]
  LOOP
    INSERT INTO public.business_entitlements (
      business_id, entitlement_key, is_enabled, limit_value, source
    ) VALUES (
      p_business_id, v_key, true, NULL, 'plan'
    )
    ON CONFLICT (business_id, entitlement_key) DO NOTHING;
  END LOOP;
END;
$$;

-- Backfill subscriptions & entitlements for all existing businesses (including Hotel New Onkar)
DO $$
DECLARE
  v_biz record;
BEGIN
  FOR v_biz IN SELECT id FROM public.businesses
  LOOP
    PERFORM public.provision_business_subscription_defaults(v_biz.id);
  END LOOP;
END $$;

-- 5. Update provision_tenant_defaults so every newly added business gets subscription & entitlements
CREATE OR REPLACE FUNCTION public.provision_tenant_defaults(
  p_business_id uuid,
  p_prefix_code text DEFAULT 'RP'
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean_prefix text := upper(regexp_replace(COALESCE(p_prefix_code, 'RP'), '[^A-Za-z0-9]', '', 'g'));
  v_biz_name text;
  v_perm record;
BEGIN
  IF v_clean_prefix = '' THEN
    v_clean_prefix := 'RP';
  END IF;
  v_clean_prefix := left(v_clean_prefix, 6);

  SELECT name INTO v_biz_name FROM public.businesses WHERE id = p_business_id;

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
    p_business_id,
    v_clean_prefix || '-F',
    v_clean_prefix || '-L',
    v_clean_prefix,
    5.00,
    0.00,
    false,
    true,
    80,
    format('Thank you for visiting %s! Visit again.', COALESCE(v_biz_name, 'us'))
  )
  ON CONFLICT (business_id) DO NOTHING;

  FOR v_perm IN
    SELECT * FROM (VALUES
      ('tables.view',                'View live tables and statuses',                 true,  true,  true),
      ('tables.configure',           'Add, rename, and resize tables',                true,  true,  false),
      ('tables.update_status',       'Open, close, merge, and transfer tables',       true,  true,  true),
      ('orders.create',              'Create dine-in, takeaway, and parcel orders',   true,  true,  true),
      ('orders.update',              'Add items and modify active order quantities',  true,  true,  true),
      ('orders.remove_item',         'Remove items from active orders',               true,  true,  false),
      ('orders.cancel',              'Cancel active orders',                          true,  true,  false),
      ('billing.view',               'View current and previous bills',               true,  true,  true),
      ('billing.generate',           'Generate food, liquor, and combined invoices',  true,  true,  true),
      ('billing.apply_discount',     'Apply discounts to bills',                      true,  true,  false),
      ('billing.accept_payment',     'Accept Cash, UPI, Card, and split payments',    true,  true,  true),
      ('billing.reprint',            'Print and reprint authorized invoices',         true,  true,  true),
      ('billing.cancel_or_refund',   'Authorize bill cancellations and refunds',      true,  false, false),
      ('menu.view',                  'View food and liquor menu items',               true,  true,  true),
      ('menu.toggle_availability',   'Mark menu items available or out of stock',     true,  true,  false),
      ('menu.manage',                'Create/edit menu items and change prices',      true,  false, false),
      ('inventory.view',             'View stock levels and low-stock alerts',        true,  true,  false),
      ('inventory.manage',           'Manage stock additions, purchases, recipes',    true,  false, false),
      ('expenses.view',              'View recorded business expenses',               true,  true,  false),
      ('expenses.manage',            'Add and edit daily expenses',                   true,  true,  false),
      ('customers.manage',           'Create and edit customer records',              true,  true,  true),
      ('reports.view_operational',   'View daily sales and billing reports',          true,  true,  false),
      ('reports.view_financial',     'View profit, cost, and full financial reports', true,  false, false),
      ('audit.view',                 'View immutable financial & system audit logs',  true,  false, false),
      ('settings.manage',            'Manage business, tax, invoice, and staff',      true,  false, false)
    ) AS t(perm_key, descr, allow_owner, allow_manager, allow_cashier)
  LOOP
    INSERT INTO public.role_permissions (business_id, role, permission_key, description, is_allowed)
    VALUES
      (p_business_id, 'owner',   v_perm.perm_key, v_perm.descr, v_perm.allow_owner),
      (p_business_id, 'manager', v_perm.perm_key, v_perm.descr, v_perm.allow_manager),
      (p_business_id, 'cashier', v_perm.perm_key, v_perm.descr, v_perm.allow_cashier)
    ON CONFLICT (business_id, role, permission_key) DO NOTHING;
  END LOOP;

  INSERT INTO public.menu_categories (business_id, name, billing_category, sort_order) VALUES
    (p_business_id, 'Starters',     'food',   1),
    (p_business_id, 'Main Course',  'food',   2),
    (p_business_id, 'Rice & Breads','food',   3),
    (p_business_id, 'Soft Drinks',  'food',   4),
    (p_business_id, 'Bar Items',    'liquor', 5)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.restaurant_tables (business_id, table_number, table_name, section, seating_capacity, status, sort_order) VALUES
    (p_business_id, '01', 'Table 01', 'Main Hall', 4, 'available', 1),
    (p_business_id, '02', 'Table 02', 'Main Hall', 4, 'available', 2),
    (p_business_id, '03', 'Table 03', 'Main Hall', 4, 'available', 3),
    (p_business_id, '04', 'Table 04', 'Main Hall', 6, 'available', 4)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.onboarding_status (
    business_id, tables_configured, menu_configured, staff_added, tax_configured
  ) VALUES (
    p_business_id, true, false, true, true
  )
  ON CONFLICT (business_id) DO NOTHING;

  PERFORM public.provision_business_subscription_defaults(p_business_id);
END;
$$;

-- 6. RLS on Subscription & Entitlement Tables
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_entitlements ENABLE ROW LEVEL SECURITY;

-- subscription_plans: catalog readable by authenticated users, managed only by Super Admin
DROP POLICY IF EXISTS "subscription_plans_select" ON public.subscription_plans;
CREATE POLICY "subscription_plans_select"
  ON public.subscription_plans FOR SELECT TO authenticated
  USING (is_active = true OR public.is_platform_admin());

DROP POLICY IF EXISTS "subscription_plans_admin_all" ON public.subscription_plans;
CREATE POLICY "subscription_plans_admin_all"
  ON public.subscription_plans FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- business_subscriptions: readable by Super Admin or member of that business; writable only by Super Admin
DROP POLICY IF EXISTS "business_subscriptions_select" ON public.business_subscriptions;
CREATE POLICY "business_subscriptions_select"
  ON public.business_subscriptions FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR public.is_business_member(business_id));

DROP POLICY IF EXISTS "business_subscriptions_admin_all" ON public.business_subscriptions;
CREATE POLICY "business_subscriptions_admin_all"
  ON public.business_subscriptions FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- business_entitlements: readable by Super Admin or member of that business; writable only by Super Admin
DROP POLICY IF EXISTS "business_entitlements_select" ON public.business_entitlements;
CREATE POLICY "business_entitlements_select"
  ON public.business_entitlements FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR public.is_business_member(business_id));

DROP POLICY IF EXISTS "business_entitlements_admin_all" ON public.business_entitlements;
CREATE POLICY "business_entitlements_admin_all"
  ON public.business_entitlements FOR ALL TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- 7. Upgrade get_my_business_context to include subscription & entitlements summary
CREATE OR REPLACE FUNCTION public.get_my_business_context(p_business_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile jsonb;
  v_is_admin boolean := false;
  v_memberships jsonb := '[]'::jsonb;
  v_member public.business_members;
  v_business public.businesses;
  v_settings jsonb := NULL;
  v_permissions jsonb := '{}'::jsonb;
  v_subscription jsonb := NULL;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT to_jsonb(p.*) INTO v_profile
  FROM public.profiles p
  WHERE p.id = v_user_id;

  v_is_admin := public.is_platform_admin();

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'membership_id', bm.id,
        'business_id', b.id,
        'business_name', b.name,
        'business_slug', b.business_slug,
        'business_type', b.business_type,
        'business_status', b.status,
        'logo_url', b.logo_url,
        'role', bm.role,
        'display_title', bm.display_title
      )
      ORDER BY (b.status = 'active') DESC, bm.created_at ASC
    ),
    '[]'::jsonb
  ) INTO v_memberships
  FROM public.business_members bm
  JOIN public.businesses b ON b.id = bm.business_id
  WHERE bm.user_id = v_user_id
    AND bm.is_active = true;

  IF p_business_id IS NOT NULL THEN
    SELECT bm.* INTO v_member
    FROM public.business_members bm
    WHERE bm.user_id = v_user_id
      AND bm.business_id = p_business_id
      AND bm.is_active = true
    LIMIT 1;
  END IF;

  IF v_member.id IS NULL THEN
    SELECT bm.* INTO v_member
    FROM public.business_members bm
    JOIN public.businesses b ON b.id = bm.business_id
    WHERE bm.user_id = v_user_id
      AND bm.is_active = true
    ORDER BY (b.status = 'active') DESC, bm.created_at ASC
    LIMIT 1;
  END IF;

  IF v_member.id IS NULL THEN
    RETURN jsonb_build_object(
      'is_platform_admin', v_is_admin,
      'profile', v_profile,
      'memberships', v_memberships,
      'membership', NULL,
      'business', NULL,
      'settings', NULL,
      'permissions', '{}'::jsonb,
      'subscription', NULL
    );
  END IF;

  SELECT * INTO v_business
  FROM public.businesses b
  WHERE b.id = v_member.business_id;

  IF v_business.status = 'active'::public.business_status_enum AND v_business.is_active THEN
    SELECT to_jsonb(bs.*) INTO v_settings
    FROM public.business_settings bs
    WHERE bs.business_id = v_member.business_id;

    IF v_member.role = 'owner'::public.app_role THEN
      SELECT COALESCE(jsonb_object_agg(rp.permission_key, true), '{}'::jsonb)
      INTO v_permissions
      FROM (
        SELECT DISTINCT permission_key
        FROM public.role_permissions
        WHERE business_id = v_member.business_id
      ) rp;
    ELSE
      SELECT COALESCE(jsonb_object_agg(rp.permission_key, rp.is_allowed), '{}'::jsonb)
      INTO v_permissions
      FROM public.role_permissions rp
      WHERE rp.business_id = v_member.business_id
        AND rp.role = v_member.role;
    END IF;

    SELECT jsonb_build_object(
      'plan_code', sp.plan_code,
      'plan_name', sp.name,
      'status', bs_sub.status,
      'billing_enabled', bs_sub.billing_enabled,
      'is_grandfathered', bs_sub.is_grandfathered,
      'trial_ends_at', bs_sub.trial_ends_at,
      'current_period_end', bs_sub.current_period_end,
      'entitlements', COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'entitlement_key', be.entitlement_key,
              'is_enabled', be.is_enabled,
              'limit_value', be.limit_value,
              'source', be.source
            )
            ORDER BY be.entitlement_key
          )
          FROM public.business_entitlements be
          WHERE be.business_id = v_member.business_id
        ),
        '[]'::jsonb
      )
    ) INTO v_subscription
    FROM public.business_subscriptions bs_sub
    JOIN public.subscription_plans sp ON sp.id = bs_sub.plan_id
    WHERE bs_sub.business_id = v_member.business_id;
  END IF;

  RETURN jsonb_build_object(
    'is_platform_admin', v_is_admin,
    'profile', v_profile,
    'memberships', v_memberships,
    'membership', to_jsonb(v_member),
    'business', to_jsonb(v_business),
    'settings', v_settings,
    'permissions', COALESCE(v_permissions, '{}'::jsonb),
    'subscription', v_subscription
  );
END;
$$;

-- 8. Update Super Admin Business List & Detail RPCs to surface live Plan Status & Entitlements
CREATE OR REPLACE FUNCTION public.admin_list_businesses()
RETURNS TABLE (
  id uuid,
  name text,
  business_slug text,
  business_type public.business_type_enum,
  owner_name text,
  owner_email text,
  phone text,
  email text,
  address_line text,
  village_city text,
  district text,
  state text,
  country text,
  pincode text,
  logo_url text,
  status public.business_status_enum,
  onboarding_status public.onboarding_stage_enum,
  is_active boolean,
  created_at timestamptz,
  updated_at timestamptz,
  activated_at timestamptz,
  deactivated_at timestamptz,
  suspended_at timestamptz,
  archived_at timestamptz,
  user_count bigint,
  plan_status text,
  tables_configured boolean,
  menu_configured boolean,
  staff_added boolean,
  tax_configured boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  RETURN QUERY
  SELECT
    b.id,
    b.name,
    b.business_slug,
    b.business_type,
    COALESCE(b.owner_name, owner_p.full_name) AS owner_name,
    COALESCE(b.owner_email, owner_p.email) AS owner_email,
    b.phone,
    b.email,
    b.address_line,
    b.village_city,
    b.district,
    b.state,
    b.country,
    b.pincode,
    b.logo_url,
    b.status,
    b.onboarding_status,
    b.is_active,
    b.created_at,
    b.updated_at,
    b.activated_at,
    b.deactivated_at,
    b.suspended_at,
    b.archived_at,
    COALESCE(mc.active_users, 0) AS user_count,
    COALESCE(
      sp.name || ' (' || replace(bs_sub.status::text, '_', ' ') || ')',
      'Free Access (Pre-Billing)'
    ) AS plan_status,
    COALESCE(os.tables_configured, false) AS tables_configured,
    COALESCE(os.menu_configured, false) AS menu_configured,
    COALESCE(os.staff_added, false) AS staff_added,
    COALESCE(os.tax_configured, false) AS tax_configured
  FROM public.businesses b
  LEFT JOIN public.onboarding_status os ON os.business_id = b.id
  LEFT JOIN public.business_subscriptions bs_sub ON bs_sub.business_id = b.id
  LEFT JOIN public.subscription_plans sp ON sp.id = bs_sub.plan_id
  LEFT JOIN LATERAL (
    SELECT count(*) AS active_users
    FROM public.business_members bm
    WHERE bm.business_id = b.id AND bm.is_active = true
  ) mc ON true
  LEFT JOIN LATERAL (
    SELECT p.full_name, p.email
    FROM public.business_members bm
    JOIN public.profiles p ON p.id = bm.user_id
    WHERE bm.business_id = b.id AND bm.role = 'owner'::public.app_role AND bm.is_active = true
    ORDER BY bm.created_at ASC
    LIMIT 1
  ) owner_p ON true
  ORDER BY b.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_get_business_detail(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_business jsonb;
  v_onboarding jsonb;
  v_members jsonb;
  v_logs jsonb;
  v_subscription jsonb;
  v_entitlements jsonb;
  v_plans jsonb;
  v_plan_status text;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  SELECT to_jsonb(b.*) INTO v_business
  FROM public.businesses b
  WHERE b.id = p_business_id;

  IF v_business IS NULL THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  SELECT to_jsonb(os.*) INTO v_onboarding
  FROM public.onboarding_status os
  WHERE os.business_id = p_business_id;

  SELECT
    jsonb_build_object(
      'id', bs_sub.id,
      'business_id', bs_sub.business_id,
      'plan_id', bs_sub.plan_id,
      'plan_code', sp.plan_code,
      'plan_name', sp.name,
      'price_inr', sp.price_inr,
      'billing_interval', sp.billing_interval,
      'status', bs_sub.status,
      'billing_enabled', bs_sub.billing_enabled,
      'is_grandfathered', bs_sub.is_grandfathered,
      'trial_starts_at', bs_sub.trial_starts_at,
      'trial_ends_at', bs_sub.trial_ends_at,
      'current_period_start', bs_sub.current_period_start,
      'current_period_end', bs_sub.current_period_end,
      'notes', bs_sub.notes,
      'updated_at', bs_sub.updated_at
    ),
    sp.name || ' (' || replace(bs_sub.status::text, '_', ' ') || ')'
  INTO v_subscription, v_plan_status
  FROM public.business_subscriptions bs_sub
  JOIN public.subscription_plans sp ON sp.id = bs_sub.plan_id
  WHERE bs_sub.business_id = p_business_id;

  SELECT COALESCE(
    jsonb_agg(
      to_jsonb(be.*) ORDER BY be.entitlement_key ASC
    ),
    '[]'::jsonb
  ) INTO v_entitlements
  FROM public.business_entitlements be
  WHERE be.business_id = p_business_id;

  SELECT COALESCE(
    jsonb_agg(
      to_jsonb(sp.*) ORDER BY sp.sort_order ASC
    ),
    '[]'::jsonb
  ) INTO v_plans
  FROM public.subscription_plans sp
  WHERE sp.is_active = true;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', bm.id,
        'user_id', bm.user_id,
        'role', bm.role,
        'display_title', bm.display_title,
        'is_active', bm.is_active,
        'created_at', bm.created_at,
        'full_name', p.full_name,
        'email', p.email,
        'phone', p.phone,
        'profile_active', p.is_active
      )
      ORDER BY (bm.role = 'owner') DESC, bm.created_at ASC
    ),
    '[]'::jsonb
  ) INTO v_members
  FROM public.business_members bm
  JOIN public.profiles p ON p.id = bm.user_id
  WHERE bm.business_id = p_business_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', pal.id,
        'action', pal.action,
        'entity_type', pal.entity_type,
        'entity_id', pal.entity_id,
        'reason', pal.reason,
        'old_values', pal.old_values,
        'new_values', pal.new_values,
        'created_at', pal.created_at,
        'actor_name', COALESCE(ap.full_name, 'Platform Admin'),
        'actor_email', ap.email
      )
      ORDER BY pal.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_logs
  FROM (
    SELECT * FROM public.platform_audit_logs
    WHERE business_id = p_business_id
    ORDER BY created_at DESC
    LIMIT 25
  ) pal
  LEFT JOIN public.profiles ap ON ap.id = pal.actor_id;

  RETURN jsonb_build_object(
    'business', v_business,
    'onboarding', v_onboarding,
    'members', v_members,
    'audit_logs', v_logs,
    'plan_status', COALESCE(v_plan_status, 'Free Access (Pre-Billing)'),
    'subscription', v_subscription,
    'entitlements', v_entitlements,
    'available_plans', v_plans
  );
END;
$$;

-- 9. Super Admin RPCs to Assign Plans & Manage Entitlements (Pre-billing safe)
CREATE OR REPLACE FUNCTION public.admin_list_subscription_plans()
RETURNS SETOF public.subscription_plans
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.subscription_plans
  ORDER BY sort_order ASC, created_at ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_business_subscription(
  p_business_id uuid,
  p_plan_id uuid,
  p_status public.subscription_status_enum,
  p_is_grandfathered boolean DEFAULT false,
  p_trial_ends_at timestamptz DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan public.subscription_plans;
  v_old public.business_subscriptions;
  v_new public.business_subscriptions;
  v_key text;
  v_val jsonb;
  v_limit integer;
  v_enabled boolean;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  SELECT * INTO v_plan FROM public.subscription_plans WHERE id = p_plan_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Subscription plan not found';
  END IF;

  SELECT * INTO v_old FROM public.business_subscriptions WHERE business_id = p_business_id;

  INSERT INTO public.business_subscriptions (
    business_id,
    plan_id,
    status,
    billing_enabled,
    is_grandfathered,
    trial_starts_at,
    trial_ends_at,
    current_period_start,
    notes,
    updated_by
  ) VALUES (
    p_business_id,
    p_plan_id,
    p_status,
    false,
    p_is_grandfathered,
    CASE WHEN p_status = 'trialing'::public.subscription_status_enum THEN now() ELSE NULL END,
    p_trial_ends_at,
    now(),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    auth.uid()
  )
  ON CONFLICT (business_id) DO UPDATE SET
    plan_id = EXCLUDED.plan_id,
    status = EXCLUDED.status,
    billing_enabled = false,
    is_grandfathered = EXCLUDED.is_grandfathered,
    trial_starts_at = CASE
      WHEN EXCLUDED.status = 'trialing'::public.subscription_status_enum
        THEN COALESCE(public.business_subscriptions.trial_starts_at, now())
      ELSE public.business_subscriptions.trial_starts_at
    END,
    trial_ends_at = EXCLUDED.trial_ends_at,
    notes = EXCLUDED.notes,
    updated_by = auth.uid()
  RETURNING * INTO v_new;

  -- Sync non-overridden plan entitlements cleanly
  FOR v_key, v_val IN SELECT key, value FROM jsonb_each(v_plan.default_limits)
  LOOP
    IF v_key LIKE 'feature.%' THEN
      v_enabled := CASE WHEN jsonb_typeof(v_val) = 'boolean' THEN (v_val)::boolean ELSE true END;
      v_limit := NULL;
    ELSE
      v_enabled := true;
      v_limit := CASE WHEN jsonb_typeof(v_val) = 'number' THEN (v_val)::integer ELSE NULL END;
    END IF;

    INSERT INTO public.business_entitlements (
      business_id, entitlement_key, is_enabled, limit_value, source
    ) VALUES (
      p_business_id, v_key, v_enabled, v_limit, 'plan'
    )
    ON CONFLICT (business_id, entitlement_key) DO UPDATE SET
      is_enabled = CASE
        WHEN public.business_entitlements.source = 'override' THEN public.business_entitlements.is_enabled
        ELSE EXCLUDED.is_enabled
      END,
      limit_value = CASE
        WHEN public.business_entitlements.source = 'override' THEN public.business_entitlements.limit_value
        ELSE EXCLUDED.limit_value
      END;
  END LOOP;

  INSERT INTO public.platform_audit_logs (
    actor_id, business_id, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    auth.uid(),
    p_business_id,
    'subscription.updated',
    'business_subscriptions',
    v_new.id,
    CASE WHEN v_old.id IS NOT NULL THEN jsonb_build_object('plan_id', v_old.plan_id, 'status', v_old.status) ELSE NULL END,
    jsonb_build_object('plan_code', v_plan.plan_code, 'status', v_new.status, 'is_grandfathered', v_new.is_grandfathered)
  );

  RETURN to_jsonb(v_new);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_business_entitlement(
  p_business_id uuid,
  p_entitlement_key text,
  p_is_enabled boolean,
  p_limit_value integer DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS public.business_entitlements
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.business_entitlements;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  IF p_entitlement_key IS NULL OR trim(p_entitlement_key) = '' THEN
    RAISE EXCEPTION 'Entitlement key is required';
  END IF;

  INSERT INTO public.business_entitlements (
    business_id, entitlement_key, is_enabled, limit_value, source, notes
  ) VALUES (
    p_business_id,
    trim(p_entitlement_key),
    p_is_enabled,
    p_limit_value,
    'override',
    NULLIF(trim(COALESCE(p_notes, '')), '')
  )
  ON CONFLICT (business_id, entitlement_key) DO UPDATE SET
    is_enabled = EXCLUDED.is_enabled,
    limit_value = EXCLUDED.limit_value,
    source = 'override',
    notes = EXCLUDED.notes
  RETURNING * INTO v_row;

  INSERT INTO public.platform_audit_logs (
    actor_id, business_id, action, entity_type, entity_id, new_values
  ) VALUES (
    auth.uid(),
    p_business_id,
    'entitlement.updated',
    'business_entitlements',
    v_row.id,
    jsonb_build_object(
      'entitlement_key', v_row.entitlement_key,
      'is_enabled', v_row.is_enabled,
      'limit_value', v_row.limit_value
    )
  );

  RETURN v_row;
END;
$$;

-- 10. Revoke PUBLIC/anon access to all subscription functions
REVOKE ALL ON FUNCTION public.provision_business_subscription_defaults(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_business_subscription_defaults(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_list_subscription_plans() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_subscription_plans() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_assign_business_subscription(uuid, uuid, public.subscription_status_enum, boolean, timestamptz, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_business_subscription(uuid, uuid, public.subscription_status_enum, boolean, timestamptz, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_upsert_business_entitlement(uuid, text, boolean, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_business_entitlement(uuid, text, boolean, integer, text) TO authenticated;
