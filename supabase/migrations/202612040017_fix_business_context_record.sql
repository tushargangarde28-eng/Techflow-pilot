-- ============================================================================
-- Migration 0017: Hotfix get_my_business_context unassigned PL/pgSQL record
-- Fixes HTTP 500 ("record v_member is not assigned yet") when p_business_id IS NULL.
-- ============================================================================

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

REVOKE ALL ON FUNCTION public.get_my_business_context(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_business_context(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
