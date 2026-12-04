-- ============================================================================
-- Migration 0012: Phase 7 Security Hardening
-- 1. Guarantee is_owner() & has_permission() NEVER return NULL (always boolean).
-- 2. Revoke PUBLIC / anon EXECUTE on all privileged POS/Admin RPCs so only
--    authenticated users can invoke them.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_owner(p_business_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_user_role(p_business_id) = 'owner'::public.app_role, false);
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_business_id uuid, p_permission_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN public.current_user_role(p_business_id) IS NULL THEN false
    WHEN public.current_user_role(p_business_id) = 'owner'::public.app_role THEN true
    ELSE COALESCE(
      (
        SELECT rp.is_allowed
        FROM public.role_permissions rp
        WHERE rp.business_id = p_business_id
          AND rp.role = public.current_user_role(p_business_id)
          AND rp.permission_key = p_permission_key
        LIMIT 1
      ),
      false
    )
  END;
$$;

-- Revoke PUBLIC/anon execution on all application RPCs & internal helpers
DO $$
DECLARE
  v_sig text;
BEGIN
  FOR v_sig IN
    SELECT p.oid::regprocedure::text
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'is_business_member',
        'current_user_role',
        'is_owner',
        'has_permission',
        'get_my_business_context',
        'update_role_permission',
        'update_staff_member',
        'generate_order_number',
        'recalculate_order_totals',
        '_insert_order_items_internal',
        'open_table_with_order',
        'create_counter_order',
        'add_items_to_order',
        'update_order_item_quantity',
        'update_order_status',
        'set_table_status',
        'transfer_table_order',
        'merge_table_orders',
        'upsert_restaurant_table',
        'get_dashboard_summary',
        'upsert_menu_category',
        'upsert_menu_item',
        'toggle_menu_item_availability',
        'bulk_update_menu_prices',
        'delete_draft_menu_item',
        'generate_invoice_number',
        'generate_invoice_from_order',
        'record_invoice_payment',
        'cancel_or_refund_invoice',
        'upsert_supplier',
        'upsert_inventory_item',
        'adjust_inventory_stock',
        'upsert_menu_recipe',
        'record_purchase',
        'deduct_inventory_for_invoice',
        'upsert_expense',
        'soft_delete_expense',
        'get_comprehensive_reports',
        'upsert_customer',
        'owner_delete_table',
        'owner_delete_menu_item',
        'owner_delete_menu_category',
        'owner_delete_order',
        'owner_delete_inventory_item',
        'owner_delete_supplier',
        'owner_delete_customer',
        'owner_remove_staff_member',
        'owner_delete_invoice'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', v_sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', v_sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_sig);
  END LOOP;
END $$;
