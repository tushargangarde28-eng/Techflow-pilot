import { requireSupabase } from '@/supabase/client';
import { readCacheValue, writeCacheValue } from '@/services/offlineStore';
import type {
  Order,
  OrderItemInput,
  RestaurantTable,
  TableStatus,
  TableWithActiveOrder,
} from '@/types/pos';

export async function fetchTablesWithActiveOrders(
  businessId: string
): Promise<TableWithActiveOrder[]> {
  const cacheKey = `tables_snapshot_${businessId}`;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const cached = await readCacheValue<TableWithActiveOrder[]>(cacheKey);
    if (cached) return cached.data;
  }

  const sb = requireSupabase();

  try {
    const [tablesRes, activeOrdersRes] = await Promise.all([
      sb
        .from('restaurant_tables')
        .select('*')
        .eq('business_id', businessId)
        .is('deleted_at', null)
        .order('sort_order', { ascending: true })
        .order('table_number', { ascending: true }),
      sb
        .from('orders')
        .select(
          '*, waiter:profiles!orders_assigned_waiter_id_fkey(id, full_name), order_items(*)'
        )
        .eq('business_id', businessId)
        .in('status', ['new', 'in_progress', 'ready'])
        .is('deleted_at', null)
        .not('table_id', 'is', null),
    ]);

    if (tablesRes.error) throw tablesRes.error;
    if (activeOrdersRes.error) throw activeOrdersRes.error;

    const ordersByTable = new Map<string, Order>();
    for (const raw of (activeOrdersRes.data ?? []) as Order[]) {
      if (!raw.table_id) continue;
      ordersByTable.set(raw.table_id, {
        ...raw,
        order_items: (raw.order_items ?? []).filter((it) => !it.is_cancelled),
      });
    }

    const result = ((tablesRes.data ?? []) as RestaurantTable[]).map((t) => ({
      ...t,
      active_order: ordersByTable.get(t.id) ?? null,
    }));

    await writeCacheValue(cacheKey, result).catch(() => undefined);
    return result;
  } catch (err) {
    const cached = await readCacheValue<TableWithActiveOrder[]>(cacheKey);
    if (cached) return cached.data;
    throw err;
  }
}

export async function openTableWithOrder(params: {
  businessId: string;
  tableId: string;
  items: OrderItemInput[];
  notes?: string;
  idempotencyKey?: string;
  covers?: number;
}): Promise<Order> {
  const sb = requireSupabase();
  const payload: Record<string, unknown> = {
    p_business_id: params.businessId,
    p_table_id: params.tableId,
    p_items: params.items,
    p_notes: params.notes ?? null,
    p_idempotency_key: params.idempotencyKey ?? crypto.randomUUID(),
  };
  if (typeof params.covers === 'number' && params.covers > 0) {
    payload.p_covers = Math.floor(params.covers);
  }
  const { data, error } = await sb.rpc('open_table_with_order', payload);
  if (error) throw error;
  return data as Order;
}

export async function setTableStatus(params: {
  businessId: string;
  tableId: string;
  status: TableStatus;
}): Promise<RestaurantTable> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('set_table_status', {
    p_business_id: params.businessId,
    p_table_id: params.tableId,
    p_status: params.status,
  });
  if (error) throw error;
  return data as RestaurantTable;
}

export async function transferTableOrder(params: {
  businessId: string;
  sourceTableId: string;
  targetTableId: string;
}): Promise<Order> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('transfer_table_order', {
    p_business_id: params.businessId,
    p_source_table_id: params.sourceTableId,
    p_target_table_id: params.targetTableId,
  });
  if (error) throw error;
  return data as Order;
}

export async function mergeTableOrders(params: {
  businessId: string;
  sourceTableId: string;
  targetTableId: string;
}): Promise<Order> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('merge_table_orders', {
    p_business_id: params.businessId,
    p_source_table_id: params.sourceTableId,
    p_target_table_id: params.targetTableId,
  });
  if (error) throw error;
  return data as Order;
}

export async function upsertRestaurantTable(params: {
  businessId: string;
  tableId?: string;
  tableNumber: string;
  tableName: string;
  section: string;
  seatingCapacity: number;
  sortOrder?: number;
  isActive?: boolean;
}): Promise<RestaurantTable> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('upsert_restaurant_table', {
    p_business_id: params.businessId,
    p_table_id: params.tableId ?? null,
    p_table_number: params.tableNumber,
    p_table_name: params.tableName,
    p_section: params.section,
    p_seating_capacity: params.seatingCapacity,
    p_sort_order: params.sortOrder ?? 0,
    p_is_active: params.isActive ?? true,
  });
  if (error) throw error;
  return data as RestaurantTable;
}

export async function ownerDeleteTable(params: {
  businessId: string;
  tableId: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_delete_table', {
    p_business_id: params.businessId,
    p_table_id: params.tableId,
  });
  if (error) throw error;
  return Boolean(data);
}
