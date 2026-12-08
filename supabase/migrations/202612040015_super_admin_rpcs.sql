-- ============================================================================
-- Migration 0015: Super Admin Control Plane RPCs & Logo Storage
-- Strictly scoped to platform administration metadata.
-- NEVER exposes tenant financial tables (orders, invoices, payments, expenses).
-- ============================================================================

-- 1. Optional business logo storage bucket (public read, admin/owner write)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'business-logos',
  'business-logos',
  true,
  2097152,
  ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "business_logos_public_read" ON storage.objects;
CREATE POLICY "business_logos_public_read"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'business-logos');

DROP POLICY IF EXISTS "business_logos_admin_or_owner_insert" ON storage.objects;
CREATE POLICY "business_logos_admin_or_owner_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'business-logos'
    AND (
      public.is_platform_admin()
      OR (
        (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_owner(((storage.foldername(name))[1])::uuid)
      )
    )
  );

DROP POLICY IF EXISTS "business_logos_admin_or_owner_update" ON storage.objects;
CREATE POLICY "business_logos_admin_or_owner_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'business-logos'
    AND (
      public.is_platform_admin()
      OR (
        (storage.foldername(name))[1] ~ '^[0-9a-fA-F-]{36}$'
        AND public.is_owner(((storage.foldername(name))[1])::uuid)
      )
    )
  );

-- 2. Super Admin Dashboard KPIs (strictly non-financial counts)
CREATE OR REPLACE FUNCTION public.admin_get_dashboard_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total bigint;
  v_active bigint;
  v_inactive bigint;
  v_suspended bigint;
  v_pending bigint;
  v_archived bigint;
  v_awaiting_setup bigint;
  v_recent_businesses bigint;
  v_total_users bigint;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  SELECT
    count(*),
    count(*) FILTER (WHERE status = 'active'::public.business_status_enum),
    count(*) FILTER (WHERE status = 'inactive'::public.business_status_enum),
    count(*) FILTER (WHERE status = 'suspended'::public.business_status_enum),
    count(*) FILTER (WHERE status = 'pending'::public.business_status_enum),
    count(*) FILTER (WHERE status = 'archived'::public.business_status_enum),
    count(*) FILTER (WHERE onboarding_status <> 'completed'::public.onboarding_stage_enum AND status <> 'archived'::public.business_status_enum),
    count(*) FILTER (WHERE created_at >= now() - interval '30 days')
  INTO
    v_total, v_active, v_inactive, v_suspended, v_pending, v_archived, v_awaiting_setup, v_recent_businesses
  FROM public.businesses;

  SELECT count(DISTINCT bm.user_id)
  INTO v_total_users
  FROM public.business_members bm
  WHERE bm.is_active = true;

  RETURN jsonb_build_object(
    'total_businesses', COALESCE(v_total, 0),
    'active_businesses', COALESCE(v_active, 0),
    'inactive_businesses', COALESCE(v_inactive, 0),
    'suspended_businesses', COALESCE(v_suspended, 0),
    'pending_businesses', COALESCE(v_pending, 0),
    'archived_businesses', COALESCE(v_archived, 0),
    'awaiting_setup_businesses', COALESCE(v_awaiting_setup, 0),
    'recent_businesses', COALESCE(v_recent_businesses, 0),
    'total_registered_users', COALESCE(v_total_users, 0)
  );
END;
$$;

-- 3. Super Admin Business Directory Listing (no financial data)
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
    'Free Access (Pre-Billing)'::text AS plan_status,
    COALESCE(os.tables_configured, false) AS tables_configured,
    COALESCE(os.menu_configured, false) AS menu_configured,
    COALESCE(os.staff_added, false) AS staff_added,
    COALESCE(os.tax_configured, false) AS tax_configured
  FROM public.businesses b
  LEFT JOIN public.onboarding_status os ON os.business_id = b.id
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

-- 4. Super Admin Single Business Detail (metadata + members + onboarding + platform audit)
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
    'plan_status', 'Free Access (Pre-Billing)'
  );
END;
$$;

-- 5. Super Admin Update Business Info
CREATE OR REPLACE FUNCTION public.admin_update_business_details(
  p_business_id uuid,
  p_name text,
  p_business_type public.business_type_enum,
  p_phone text DEFAULT NULL,
  p_email text DEFAULT NULL,
  p_address_line text DEFAULT NULL,
  p_village_city text DEFAULT NULL,
  p_district text DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_country text DEFAULT 'India',
  p_pincode text DEFAULT NULL,
  p_legal_name text DEFAULT NULL,
  p_gstin text DEFAULT NULL,
  p_fssai_license text DEFAULT NULL,
  p_excise_license text DEFAULT NULL,
  p_logo_url text DEFAULT NULL,
  p_owner_name text DEFAULT NULL,
  p_owner_email text DEFAULT NULL
)
RETURNS public.businesses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.businesses;
  v_new public.businesses;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  IF p_name IS NULL OR trim(p_name) = '' THEN
    RAISE EXCEPTION 'Business name is required';
  END IF;

  SELECT * INTO v_old FROM public.businesses WHERE id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  UPDATE public.businesses
  SET
    name = trim(p_name),
    business_type = COALESCE(p_business_type, business_type),
    phone = NULLIF(trim(COALESCE(p_phone, '')), ''),
    email = NULLIF(trim(COALESCE(p_email, '')), ''),
    address_line = COALESCE(NULLIF(trim(COALESCE(p_address_line, '')), ''), address_line),
    village_city = COALESCE(NULLIF(trim(COALESCE(p_village_city, '')), ''), village_city),
    district = COALESCE(NULLIF(trim(COALESCE(p_district, '')), ''), district),
    state = COALESCE(NULLIF(trim(COALESCE(p_state, '')), ''), state),
    country = COALESCE(NULLIF(trim(COALESCE(p_country, '')), ''), country),
    pincode = NULLIF(trim(COALESCE(p_pincode, '')), ''),
    legal_name = NULLIF(trim(COALESCE(p_legal_name, '')), ''),
    gstin = NULLIF(trim(COALESCE(p_gstin, '')), ''),
    fssai_license = NULLIF(trim(COALESCE(p_fssai_license, '')), ''),
    excise_license = NULLIF(trim(COALESCE(p_excise_license, '')), ''),
    logo_url = NULLIF(trim(COALESCE(p_logo_url, '')), ''),
    owner_name = COALESCE(NULLIF(trim(COALESCE(p_owner_name, '')), ''), owner_name),
    owner_email = COALESCE(NULLIF(trim(COALESCE(p_owner_email, '')), ''), owner_email)
  WHERE id = p_business_id
  RETURNING * INTO v_new;

  INSERT INTO public.platform_audit_logs (
    actor_id, business_id, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    auth.uid(),
    p_business_id,
    'business.updated',
    'businesses',
    p_business_id,
    jsonb_build_object(
      'name', v_old.name,
      'business_type', v_old.business_type,
      'village_city', v_old.village_city,
      'state', v_old.state,
      'phone', v_old.phone,
      'email', v_old.email
    ),
    jsonb_build_object(
      'name', v_new.name,
      'business_type', v_new.business_type,
      'village_city', v_new.village_city,
      'state', v_new.state,
      'phone', v_new.phone,
      'email', v_new.email
    )
  );

  RETURN v_new;
END;
$$;

-- 6. Super Admin Lifecycle Status Transition (Activate / Suspend / Deactivate / Archive / Pending)
CREATE OR REPLACE FUNCTION public.admin_set_business_status(
  p_business_id uuid,
  p_status public.business_status_enum,
  p_reason text DEFAULT NULL
)
RETURNS public.businesses
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.businesses;
  v_new public.businesses;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  SELECT * INTO v_old FROM public.businesses WHERE id = p_business_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Business not found';
  END IF;

  UPDATE public.businesses
  SET status = p_status
  WHERE id = p_business_id
  RETURNING * INTO v_new;

  INSERT INTO public.platform_audit_logs (
    actor_id, business_id, action, entity_type, entity_id, reason, old_values, new_values
  ) VALUES (
    auth.uid(),
    p_business_id,
    'business.status_changed',
    'businesses',
    p_business_id,
    NULLIF(trim(COALESCE(p_reason, '')), ''),
    jsonb_build_object('status', v_old.status, 'is_active', v_old.is_active),
    jsonb_build_object('status', v_new.status, 'is_active', v_new.is_active)
  );

  RETURN v_new;
END;
$$;

-- 7. Super Admin Onboarding Checklist Update
CREATE OR REPLACE FUNCTION public.admin_update_onboarding_status(
  p_business_id uuid,
  p_tables_configured boolean,
  p_menu_configured boolean,
  p_staff_added boolean,
  p_tax_configured boolean,
  p_onboarding_stage public.onboarding_stage_enum,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.onboarding_status;
BEGIN
  IF NOT public.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Super Admin privileges required';
  END IF;

  INSERT INTO public.onboarding_status (
    business_id, tables_configured, menu_configured, staff_added, tax_configured, completed_at, notes
  ) VALUES (
    p_business_id,
    p_tables_configured,
    p_menu_configured,
    p_staff_added,
    p_tax_configured,
    CASE WHEN p_onboarding_stage = 'completed'::public.onboarding_stage_enum THEN now() ELSE NULL END,
    NULLIF(trim(COALESCE(p_notes, '')), '')
  )
  ON CONFLICT (business_id) DO UPDATE SET
    tables_configured = EXCLUDED.tables_configured,
    menu_configured = EXCLUDED.menu_configured,
    staff_added = EXCLUDED.staff_added,
    tax_configured = EXCLUDED.tax_configured,
    completed_at = CASE
      WHEN p_onboarding_stage = 'completed'::public.onboarding_stage_enum THEN COALESCE(public.onboarding_status.completed_at, now())
      ELSE NULL
    END,
    notes = EXCLUDED.notes
  RETURNING * INTO v_row;

  UPDATE public.businesses
  SET onboarding_status = p_onboarding_stage
  WHERE id = p_business_id;

  INSERT INTO public.platform_audit_logs (
    actor_id, business_id, action, entity_type, entity_id, new_values
  ) VALUES (
    auth.uid(),
    p_business_id,
    'onboarding.updated',
    'onboarding_status',
    p_business_id,
    jsonb_build_object(
      'stage', p_onboarding_stage,
      'tables_configured', p_tables_configured,
      'menu_configured', p_menu_configured,
      'staff_added', p_staff_added,
      'tax_configured', p_tax_configured
    )
  );

  RETURN to_jsonb(v_row);
END;
$$;

-- 8. Super Admin Platform Audit Log Feed
CREATE OR REPLACE FUNCTION public.admin_list_platform_audit_logs(
  p_business_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 100
)
RETURNS TABLE (
  id uuid,
  actor_id uuid,
  actor_name text,
  actor_email text,
  business_id uuid,
  business_name text,
  action text,
  entity_type text,
  entity_id uuid,
  reason text,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz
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
    pal.id,
    pal.actor_id,
    COALESCE(p.full_name, 'Platform Admin') AS actor_name,
    p.email AS actor_email,
    pal.business_id,
    b.name AS business_name,
    pal.action,
    pal.entity_type,
    pal.entity_id,
    pal.reason,
    pal.old_values,
    pal.new_values,
    pal.created_at
  FROM public.platform_audit_logs pal
  LEFT JOIN public.profiles p ON p.id = pal.actor_id
  LEFT JOIN public.businesses b ON b.id = pal.business_id
  WHERE (p_business_id IS NULL OR pal.business_id = p_business_id)
  ORDER BY pal.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 100), 250));
END;
$$;

-- 9. Strict execution privileges: authenticated only (RPC checks is_platform_admin())
REVOKE ALL ON FUNCTION public.admin_get_dashboard_summary() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_dashboard_summary() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_list_businesses() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_businesses() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_business_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_business_detail(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_business_details(uuid, text, public.business_type_enum, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_business_details(uuid, text, public.business_type_enum, text, text, text, text, text, text, text, text, text, text, text, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_set_business_status(uuid, public.business_status_enum, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_business_status(uuid, public.business_status_enum, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_onboarding_status(uuid, boolean, boolean, boolean, boolean, public.onboarding_stage_enum, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_onboarding_status(uuid, boolean, boolean, boolean, boolean, public.onboarding_stage_enum, text) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_list_platform_audit_logs(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_platform_audit_logs(uuid, integer) TO authenticated;
