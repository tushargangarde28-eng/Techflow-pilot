-- ============================================================================
-- Migration 0004: Phase 1 Auth Context, Role Permissions & Staff RPC Functions
-- ============================================================================

-- Return complete authenticated context (profile, membership, business, settings, permissions)
CREATE OR REPLACE FUNCTION public.get_my_business_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile jsonb;
  v_member record;
  v_business jsonb;
  v_settings jsonb;
  v_permissions jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT to_jsonb(p.*) INTO v_profile
  FROM public.profiles p
  WHERE p.id = v_user_id;

  SELECT bm.* INTO v_member
  FROM public.business_members bm
  WHERE bm.user_id = v_user_id
    AND bm.is_active = true
  ORDER BY bm.created_at ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'profile', v_profile,
      'membership', NULL,
      'business', NULL,
      'settings', NULL,
      'permissions', '{}'::jsonb
    );
  END IF;

  SELECT to_jsonb(b.*) INTO v_business
  FROM public.businesses b
  WHERE b.id = v_member.business_id;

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

  RETURN jsonb_build_object(
    'profile', v_profile,
    'membership', to_jsonb(v_member),
    'business', v_business,
    'settings', v_settings,
    'permissions', COALESCE(v_permissions, '{}'::jsonb)
  );
END;
$$;

-- Owner-only: update a permission toggle with automatic audit log
CREATE OR REPLACE FUNCTION public.update_role_permission(
  p_business_id uuid,
  p_role public.app_role,
  p_permission_key text,
  p_is_allowed boolean
)
RETURNS public.role_permissions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_allowed boolean;
  v_row public.role_permissions;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business owner can modify role permissions';
  END IF;

  IF p_role = 'owner'::public.app_role THEN
    RAISE EXCEPTION 'Owner permissions cannot be restricted';
  END IF;

  SELECT is_allowed INTO v_old_allowed
  FROM public.role_permissions
  WHERE business_id = p_business_id
    AND role = p_role
    AND permission_key = p_permission_key;

  INSERT INTO public.role_permissions (business_id, role, permission_key, is_allowed, updated_by)
  VALUES (p_business_id, p_role, p_permission_key, p_is_allowed, auth.uid())
  ON CONFLICT (business_id, role, permission_key)
  DO UPDATE SET
    is_allowed = EXCLUDED.is_allowed,
    updated_by = auth.uid(),
    updated_at = now()
  RETURNING * INTO v_row;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_business_id,
    auth.uid(),
    'owner',
    'permission.updated',
    'role_permissions',
    v_row.id,
    jsonb_build_object('role', p_role, 'permission_key', p_permission_key, 'is_allowed', v_old_allowed),
    jsonb_build_object('role', p_role, 'permission_key', p_permission_key, 'is_allowed', p_is_allowed)
  );

  RETURN v_row;
END;
$$;

-- Owner-only: update staff role or active status with audit trail
CREATE OR REPLACE FUNCTION public.update_staff_member(
  p_business_id uuid,
  p_member_id uuid,
  p_role public.app_role,
  p_is_active boolean,
  p_display_title text DEFAULT NULL
)
RETURNS public.business_members
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.business_members;
  v_updated public.business_members;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business owner can update staff accounts';
  END IF;

  SELECT * INTO v_existing
  FROM public.business_members
  WHERE id = p_member_id AND business_id = p_business_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff member not found';
  END IF;

  IF v_existing.user_id = auth.uid() AND (p_role <> 'owner' OR p_is_active = false) THEN
    RAISE EXCEPTION 'Owner cannot demote or deactivate their own account';
  END IF;

  UPDATE public.business_members
  SET
    role = p_role,
    is_active = p_is_active,
    display_title = COALESCE(p_display_title, display_title),
    updated_at = now()
  WHERE id = p_member_id
  RETURNING * INTO v_updated;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_business_id,
    auth.uid(),
    'owner',
    'staff.updated',
    'business_members',
    v_updated.id,
    jsonb_build_object('role', v_existing.role, 'is_active', v_existing.is_active, 'display_title', v_existing.display_title),
    jsonb_build_object('role', v_updated.role, 'is_active', v_updated.is_active, 'display_title', v_updated.display_title)
  );

  RETURN v_updated;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_my_business_context() TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_role_permission(uuid, public.app_role, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_staff_member(uuid, uuid, public.app_role, boolean, text) TO authenticated;
