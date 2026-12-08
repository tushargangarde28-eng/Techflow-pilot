-- ============================================================================
-- Migration 0018: Fix owner_delete_order deleted_at check & Add owner_clear_recent_orders
-- Allows Owners to delete/clear recent orders cleanly while enforcing is_owner()
-- and preserving audit logs + stock reversal when clearing linked bills.
-- ============================================================================

-- 1. Fix owner_delete_order: ignore soft-deleted invoices (deleted_at IS NOT NULL)
CREATE OR REPLACE FUNCTION public.owner_delete_order(
  p_business_id uuid,
  p_order_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.orders;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can delete orders';
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id AND business_id = p_business_id AND deleted_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.invoices
    WHERE order_id = p_order_id
      AND deleted_at IS NULL
      AND status NOT IN ('cancelled', 'refunded')
  ) THEN
    RAISE EXCEPTION 'Order has an active or paid invoice. Delete or cancel the invoice first.';
  END IF;

  UPDATE public.orders
  SET deleted_at = now(), updated_by = auth.uid(), updated_at = now()
  WHERE id = p_order_id;

  IF v_order.table_id IS NOT NULL THEN
    UPDATE public.restaurant_tables
    SET status = 'available', updated_at = now()
    WHERE id = v_order.table_id
      AND status IN ('occupied', 'bill_pending')
      AND NOT EXISTS (
        SELECT 1 FROM public.orders o2
        WHERE o2.table_id = v_order.table_id
          AND o2.id <> p_order_id
          AND o2.deleted_at IS NULL
          AND o2.status IN ('new', 'in_progress', 'ready')
      );
  END IF;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, entity_id, old_values
  ) VALUES (
    p_business_id, auth.uid(), 'owner', 'order.deleted', 'orders', p_order_id,
    jsonb_build_object(
      'order_number', v_order.order_number,
      'status', v_order.status,
      'total_amount', v_order.total_amount
    )
  );

  RETURN true;
END;
$$;

-- 2. Owner-only bulk clear for completed/cancelled/recent orders
CREATE OR REPLACE FUNCTION public.owner_clear_recent_orders(
  p_business_id uuid,
  p_include_billed boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ord record;
  v_inv record;
  v_has_active_inv boolean;
  v_cleared_count integer := 0;
  v_skipped_count integer := 0;
  v_bills_deleted integer := 0;
BEGIN
  IF NOT public.is_owner(p_business_id) THEN
    RAISE EXCEPTION 'Only the business Owner can clear orders';
  END IF;

  FOR v_ord IN
    SELECT id, order_number, status, table_id, total_amount
    FROM public.orders
    WHERE business_id = p_business_id
      AND deleted_at IS NULL
      AND status IN ('completed', 'cancelled')
    ORDER BY opened_at DESC
    FOR UPDATE
  LOOP
    SELECT EXISTS (
      SELECT 1 FROM public.invoices
      WHERE order_id = v_ord.id
        AND deleted_at IS NULL
        AND status NOT IN ('cancelled', 'refunded')
    ) INTO v_has_active_inv;

    IF v_has_active_inv AND NOT p_include_billed THEN
      v_skipped_count := v_skipped_count + 1;
      CONTINUE;
    END IF;

    IF v_has_active_inv AND p_include_billed THEN
      FOR v_inv IN
        SELECT id
        FROM public.invoices
        WHERE order_id = v_ord.id
          AND business_id = p_business_id
          AND deleted_at IS NULL
      LOOP
        PERFORM public.owner_delete_invoice(
          p_business_id,
          v_inv.id,
          'Cleared with recent orders by Owner'
        );
        v_bills_deleted := v_bills_deleted + 1;
      END LOOP;
    END IF;

    UPDATE public.orders
    SET deleted_at = now(), updated_by = auth.uid(), updated_at = now()
    WHERE id = v_ord.id;

    v_cleared_count := v_cleared_count + 1;
  END LOOP;

  INSERT INTO public.audit_logs (
    business_id, actor_id, actor_role, action, entity_type, new_values
  ) VALUES (
    p_business_id,
    auth.uid(),
    'owner',
    'orders.recent_cleared',
    'orders',
    jsonb_build_object(
      'cleared_count', v_cleared_count,
      'skipped_count', v_skipped_count,
      'bills_deleted', v_bills_deleted,
      'include_billed', p_include_billed
    )
  );

  RETURN jsonb_build_object(
    'cleared_count', v_cleared_count,
    'skipped_count', v_skipped_count,
    'bills_deleted', v_bills_deleted
  );
END;
$$;

REVOKE ALL ON FUNCTION public.owner_delete_order(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_delete_order(uuid, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.owner_clear_recent_orders(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_clear_recent_orders(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
