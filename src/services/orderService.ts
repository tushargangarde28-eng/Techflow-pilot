import { requireSupabase } from '@/supabase/client';
import { readCacheValue, writeCacheValue } from '@/services/offlineStore';
import type { MenuCategory, MenuItem, Order, OrderItemInput, OrderStatus, OrderType } from '@/types/pos';

export async function fetchOrderMenuCatalog(businessId: string): Promise<{
  categories: MenuCategory[];
  items: MenuItem[];
}> {
  const cacheKey = `menu_catalog_${businessId}`;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const cached = await readCacheValue<{ categories: MenuCategory[]; items: MenuItem[] }>(cacheKey);
    if (cached) return cached.data;
  }

  const sb = requireSupabase();
  try {
    const [catRes, itemRes] = await Promise.all([
      sb
        .from('menu_categories')
        .select('*')
        .eq('business_id', businessId)
        .eq('is_active', true)
        .is('deleted_at', null)
        .order('sort_order', { ascending: true }),
      sb
        .from('menu_items')
        .select('*')
        .eq('business_id', businessId)
        .eq('is_draft', false)
        .is('deleted_at', null)
        .order('name', { ascending: true }),
    ]);

    if (catRes.error) throw catRes.error;
    if (itemRes.error) throw itemRes.error;

    const payload = {
      categories: (catRes.data ?? []) as MenuCategory[],
      items: (itemRes.data ?? []) as MenuItem[],
    };
    await writeCacheValue(cacheKey, payload).catch(() => undefined);
    return payload;
  } catch (err) {
    const cached = await readCacheValue<{ categories: MenuCategory[]; items: MenuItem[] }>(cacheKey);
    if (cached) return cached.data;
    throw err;
  }
}

export async function fetchOrders(params: {
  businessId: string;
  scope: 'active' | 'history';
  orderType?: OrderType | 'all';
}): Promise<Order[]> {
  const sb = requireSupabase();
  let query = sb
    .from('orders')
    .select(
      '*, table:restaurant_tables(id, table_number, table_name, section), waiter:profiles!orders_assigned_waiter_id_fkey(id, full_name), order_items(*)'
    )
    .eq('business_id', params.businessId)
    .is('deleted_at', null)
    .order('opened_at', { ascending: false })
    .limit(100);

  if (params.scope === 'active') {
    query = query.in('status', ['new', 'in_progress', 'ready']);
  } else {
    query = query.in('status', ['completed', 'cancelled']);
  }

  if (params.orderType && params.orderType !== 'all') {
    query = query.eq('order_type', params.orderType);
  }

  const { data, error } = await query;
  if (error) throw error;

  return ((data ?? []) as Order[]).map((o) => ({
    ...o,
    order_items: (o.order_items ?? []).filter((it) => !it.is_cancelled),
  }));
}

export async function createCounterOrder(params: {
  businessId: string;
  orderType: Exclude<OrderType, 'dine_in'>;
  items: OrderItemInput[];
  notes?: string;
  idempotencyKey?: string;
}): Promise<Order> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('create_counter_order', {
    p_business_id: params.businessId,
    p_order_type: params.orderType,
    p_items: params.items,
    p_notes: params.notes ?? null,
    p_idempotency_key: params.idempotencyKey ?? crypto.randomUUID(),
  });
  if (error) throw error;
  return data as Order;
}

export async function addItemsToOrder(params: {
  businessId: string;
  orderId: string;
  items: OrderItemInput[];
}): Promise<Order> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('add_items_to_order', {
    p_business_id: params.businessId,
    p_order_id: params.orderId,
    p_items: params.items,
  });
  if (error) throw error;
  return data as Order;
}

export async function updateOrderItemQuantity(params: {
  businessId: string;
  orderId: string;
  orderItemId: string;
  quantity: number;
}): Promise<Order> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('update_order_item_quantity', {
    p_business_id: params.businessId,
    p_order_id: params.orderId,
    p_order_item_id: params.orderItemId,
    p_quantity: params.quantity,
  });
  if (error) throw error;
  return data as Order;
}

export async function updateOrderStatus(params: {
  businessId: string;
  orderId: string;
  status: OrderStatus;
  reason?: string;
}): Promise<Order> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('update_order_status', {
    p_business_id: params.businessId,
    p_order_id: params.orderId,
    p_status: params.status,
    p_reason: params.reason ?? null,
  });
  if (error) throw error;
  return data as Order;
}

export async function ownerDeleteOrder(params: {
  businessId: string;
  orderId: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_delete_order', {
    p_business_id: params.businessId,
    p_order_id: params.orderId,
  });
  if (error) throw error;
  return Boolean(data);
}

export async function ownerClearRecentOrders(params: {
  businessId: string;
  includeBilled?: boolean;
}): Promise<{ cleared_count: number; skipped_count: number; bills_deleted: number }> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_clear_recent_orders', {
    p_business_id: params.businessId,
    p_include_billed: Boolean(params.includeBilled),
  });
  if (error) throw error;
  return data as { cleared_count: number; skipped_count: number; bills_deleted: number };
}
