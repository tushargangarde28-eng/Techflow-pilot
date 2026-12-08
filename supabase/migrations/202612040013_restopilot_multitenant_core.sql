-- ============================================================================
-- Migration 0013: RestoPilot Multi-Tenant Core, Platform Admin & Tenant Isolation
-- Non-destructive upgrade preserving 100% of existing Hotel New Onkar data.
-- ============================================================================

-- 1. SaaS Business Enums
DO $$ BEGIN
  CREATE TYPE public.business_type_enum AS ENUM (
    'Restaurant',
    'Hotel Restaurant',
    'Bar / Permit Room',
    'Cafe',
    'Other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.business_status_enum AS ENUM (
    'pending',
    'active',
    'suspended',
    'inactive',
    'archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.onboarding_stage_enum AS ENUM (
    'not_started',
    'in_progress',
    'completed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Extend public.businesses non-destructively
ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS business_slug text,
  ADD COLUMN IF NOT EXISTS business_type public.business_type_enum NOT NULL DEFAULT 'Hotel Restaurant',
  ADD COLUMN IF NOT EXISTS owner_name text,
  ADD COLUMN IF NOT EXISTS owner_email text,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS status public.business_status_enum NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS onboarding_status public.onboarding_stage_enum NOT NULL DEFAULT 'completed',
  ADD COLUMN IF NOT EXISTS activated_at timestamptz,
  ADD COLUMN IF NOT EXISTS deactivated_at timestamptz,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- Keep legacy is_active boolean synchronized with status
CREATE OR REPLACE FUNCTION public.sync_business_status_flags()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.is_active := (NEW.status = 'active'::public.business_status_enum);
  IF NEW.status = 'active'::public.business_status_enum AND NEW.activated_at IS NULL THEN
    NEW.activated_at := now();
  ELSIF NEW.status = 'inactive'::public.business_status_enum AND NEW.deactivated_at IS NULL THEN
    NEW.deactivated_at := now();
  ELSIF NEW.status = 'suspended'::public.business_status_enum AND NEW.suspended_at IS NULL THEN
    NEW.suspended_at := now();
  ELSIF NEW.status = 'archived'::public.business_status_enum AND NEW.archived_at IS NULL THEN
    NEW.archived_at := now();
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_businesses_sync_status ON public.businesses;
CREATE TRIGGER trg_businesses_sync_status
  BEFORE INSERT OR UPDATE ON public.businesses
  FOR EACH ROW EXECUTE FUNCTION public.sync_business_status_flags();

-- Backfill existing Hotel New Onkar & any other existing business rows safely
DO $$
DECLARE
  v_biz record;
  v_owner record;
BEGIN
  FOR v_biz IN SELECT * FROM public.businesses
  LOOP
    SELECT p.full_name, p.email INTO v_owner
    FROM public.business_members bm
    JOIN public.profiles p ON p.id = bm.user_id
    WHERE bm.business_id = v_biz.id AND bm.role = 'owner'::public.app_role
    ORDER BY bm.created_at ASC
    LIMIT 1;

    UPDATE public.businesses
    SET
      business_slug = COALESCE(
        business_slug,
        CASE
          WHEN id = '11111111-1111-4111-8111-111111111111'::uuid THEN 'hotel-new-onkar'
          ELSE trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g')) || '-' || left(id::text, 4)
        END
      ),
      owner_name = COALESCE(owner_name, v_owner.full_name),
      owner_email = COALESCE(owner_email, v_owner.email),
      status = CASE WHEN is_active THEN 'active'::public.business_status_enum ELSE 'inactive'::public.business_status_enum END,
      onboarding_status = 'completed'::public.onboarding_stage_enum,
      activated_at = COALESCE(activated_at, CASE WHEN is_active THEN created_at ELSE NULL END)
    WHERE id = v_biz.id;
  END LOOP;
END $$;

ALTER TABLE public.businesses
  ALTER COLUMN business_slug SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_businesses_slug
  ON public.businesses(lower(business_slug));

CREATE INDEX IF NOT EXISTS idx_businesses_status
  ON public.businesses(status);

-- Additional tenant indexes for multi-tenant query performance
CREATE INDEX IF NOT EXISTS idx_orders_business_opened
  ON public.orders(business_id, opened_at DESC) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_business_status
  ON public.invoices(business_id, status, issued_at DESC) WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_audit_logs_business_action
  ON public.audit_logs(business_id, action, created_at DESC);

-- 3. Platform Admin Table (Strictly separate from tenant business_members)
CREATE TABLE IF NOT EXISTS public.platform_admins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_platform_admins_updated_at
  BEFORE UPDATE ON public.platform_admins
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. Platform Audit Logs (SaaS control-plane monitoring)
CREATE TABLE IF NOT EXISTS public.platform_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  business_id uuid REFERENCES public.businesses(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  reason text,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_platform_audit_created
  ON public.platform_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_platform_audit_business
  ON public.platform_audit_logs(business_id, created_at DESC);

-- 5. Onboarding Status Table (per tenant)
CREATE TABLE IF NOT EXISTS public.onboarding_status (
  business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
  tables_configured boolean NOT NULL DEFAULT false,
  menu_configured boolean NOT NULL DEFAULT false,
  staff_added boolean NOT NULL DEFAULT false,
  tax_configured boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  notes text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_onboarding_status_updated_at
  BEFORE UPDATE ON public.onboarding_status
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Backfill onboarding_status for existing businesses (including Hotel New Onkar)
INSERT INTO public.onboarding_status (
  business_id, tables_configured, menu_configured, staff_added, tax_configured, completed_at
)
SELECT
  b.id,
  EXISTS (SELECT 1 FROM public.restaurant_tables rt WHERE rt.business_id = b.id AND rt.deleted_at IS NULL),
  EXISTS (SELECT 1 FROM public.menu_items mi WHERE mi.business_id = b.id AND mi.deleted_at IS NULL),
  EXISTS (SELECT 1 FROM public.business_members bm WHERE bm.business_id = b.id AND bm.is_active = true),
  EXISTS (SELECT 1 FROM public.business_settings bs WHERE bs.business_id = b.id),
  now()
FROM public.businesses b
ON CONFLICT (business_id) DO NOTHING;

-- 6. Authorization Functions (Multi-Tenant + Platform Admin + Business Status Check)
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.platform_admins pa
    JOIN public.profiles p ON p.id = pa.user_id
    WHERE pa.user_id = auth.uid()
      AND pa.is_active = true
      AND p.is_active = true
  );
$$;

-- Operational tenant access REQUIRES active membership + active profile + active business
CREATE OR REPLACE FUNCTION public.is_business_member(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.business_members bm
    JOIN public.profiles p ON p.id = bm.user_id
    JOIN public.businesses b ON b.id = bm.business_id
    WHERE bm.business_id = p_business_id
      AND bm.user_id = auth.uid()
      AND bm.is_active = true
      AND p.is_active = true
      AND b.status = 'active'::public.business_status_enum
      AND b.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_role(p_business_id uuid)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT bm.role
  FROM public.business_members bm
  JOIN public.profiles p ON p.id = bm.user_id
  JOIN public.businesses b ON b.id = bm.business_id
  WHERE bm.business_id = p_business_id
    AND bm.user_id = auth.uid()
    AND bm.is_active = true
    AND p.is_active = true
    AND b.status = 'active'::public.business_status_enum
    AND b.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_owner(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role(p_business_id) = 'owner'::public.app_role, false);
$$;

-- 7. Upgrade get_my_business_context to support multi-tenant switching & Super Admin context
-- Drop zero-arg overload cleanly if replacing with default-null param signature
DROP FUNCTION IF EXISTS public.get_my_business_context();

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
BEGIN
  IF v_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT to_jsonb(p.*) INTO v_profile
  FROM public.profiles p
  WHERE p.id = v_user_id;

  v_is_admin := public.is_platform_admin();

  -- All active memberships for this user across authorized businesses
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

  -- Never trust p_business_id unless user has an active membership row for it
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
      'permissions', '{}'::jsonb
    );
  END IF;

  SELECT * INTO v_business
  FROM public.businesses b
  WHERE b.id = v_member.business_id;

  -- Only hydrate operational settings & permissions when business is active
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
  END IF;

  RETURN jsonb_build_object(
    'is_platform_admin', v_is_admin,
    'profile', v_profile,
    'memberships', v_memberships,
    'membership', to_jsonb(v_member),
    'business', to_jsonb(v_business),
    'settings', v_settings,
    'permissions', COALESCE(v_permissions, '{}'::jsonb)
  );
END;
$$;

-- 8. Default Tenant Provisioning Helper (Used when Super Admin creates a new hotel/restaurant)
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

  -- Default business_settings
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

  -- Default role_permissions matrix (all 25 keys)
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

  -- Default starter categories
  INSERT INTO public.menu_categories (business_id, name, billing_category, sort_order) VALUES
    (p_business_id, 'Starters',     'food',   1),
    (p_business_id, 'Main Course',  'food',   2),
    (p_business_id, 'Rice & Breads','food',   3),
    (p_business_id, 'Soft Drinks',  'food',   4),
    (p_business_id, 'Bar Items',    'liquor', 5)
  ON CONFLICT DO NOTHING;

  -- Default starter tables
  INSERT INTO public.restaurant_tables (business_id, table_number, table_name, section, seating_capacity, status, sort_order) VALUES
    (p_business_id, '01', 'Table 01', 'Main Hall', 4, 'available', 1),
    (p_business_id, '02', 'Table 02', 'Main Hall', 4, 'available', 2),
    (p_business_id, '03', 'Table 03', 'Main Hall', 4, 'available', 3),
    (p_business_id, '04', 'Table 04', 'Main Hall', 6, 'available', 4)
  ON CONFLICT DO NOTHING;

  -- Onboarding tracking row
  INSERT INTO public.onboarding_status (
    business_id, tables_configured, menu_configured, staff_added, tax_configured
  ) VALUES (
    p_business_id, true, false, true, true
  )
  ON CONFLICT (business_id) DO NOTHING;
END;
$$;

-- 9. Row Level Security for Platform & Tenant Control Tables
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onboarding_status ENABLE ROW LEVEL SECURITY;

-- platform_admins: user can read only their own platform admin flag; writes blocked from client
CREATE POLICY "platform_admins_select_own"
  ON public.platform_admins FOR SELECT TO authenticated
  USING (user_id = auth.uid());

-- platform_audit_logs: only active platform admins can read/append (never update/delete)
CREATE POLICY "platform_audit_logs_select_admin"
  ON public.platform_audit_logs FOR SELECT TO authenticated
  USING (public.is_platform_admin());

CREATE POLICY "platform_audit_logs_insert_admin"
  ON public.platform_audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_admin());

-- onboarding_status: readable by platform admin or active member; updatable by platform admin or owner
CREATE POLICY "onboarding_status_select"
  ON public.onboarding_status FOR SELECT TO authenticated
  USING (public.is_platform_admin() OR public.is_business_member(business_id));

CREATE POLICY "onboarding_status_update"
  ON public.onboarding_status FOR UPDATE TO authenticated
  USING (public.is_platform_admin() OR public.is_owner(business_id))
  WITH CHECK (public.is_platform_admin() OR public.is_owner(business_id));

-- businesses: allow members to see basic business info even if suspended (so app shows Suspended banner),
-- plus Platform Admin can view/insert/update businesses.
DROP POLICY IF EXISTS "businesses_select_member" ON public.businesses;
CREATE POLICY "businesses_select_member_or_admin"
  ON public.businesses FOR SELECT TO authenticated
  USING (
    public.is_platform_admin()
    OR EXISTS (
      SELECT 1 FROM public.business_members bm
      WHERE bm.business_id = businesses.id
        AND bm.user_id = auth.uid()
        AND bm.is_active = true
    )
  );

CREATE POLICY "businesses_insert_platform_admin"
  ON public.businesses FOR INSERT TO authenticated
  WITH CHECK (public.is_platform_admin());

CREATE POLICY "businesses_update_platform_admin"
  ON public.businesses FOR UPDATE TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- business_members: allow Platform Admin to inspect user counts & owner assignments
-- (Does NOT grant Platform Admin access to orders, invoices, payments, expenses, or customers!)
CREATE POLICY "business_members_select_platform_admin"
  ON public.business_members FOR SELECT TO authenticated
  USING (public.is_platform_admin());

-- profiles: allow Platform Admin to view owner/staff profiles metadata for platform user directory
CREATE POLICY "profiles_select_platform_admin"
  ON public.profiles FOR SELECT TO authenticated
  USING (public.is_platform_admin());

-- Revoke PUBLIC/anon access to new/updated functions
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_business_context(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_business_context(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.provision_tenant_defaults(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provision_tenant_defaults(uuid, text) TO authenticated;
