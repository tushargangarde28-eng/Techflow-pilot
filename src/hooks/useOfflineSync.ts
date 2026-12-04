import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import {
  listLocalDraftOrders,
  removeLocalDraftOrder,
  saveLocalDraftOrder,
  type LocalDraftOrder,
} from '@/services/offlineStore';
import { openTableWithOrder } from '@/services/tableService';
import { createCounterOrder } from '@/services/orderService';
import type { OrderItemInput, OrderType } from '@/types/pos';

export function useOfflineSync() {
  const queryClient = useQueryClient();
  const businessId = useAuthStore((s) => s.context?.business?.id);
  const isOnline = useUiStore((s) => s.isOnline);
  const [drafts, setDrafts] = useState<LocalDraftOrder[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const refreshDrafts = useCallback(async () => {
    if (!businessId) {
      setDrafts([]);
      return;
    }
    const list = await listLocalDraftOrders(businessId);
    setDrafts(list);
  }, [businessId]);

  useEffect(() => {
    refreshDrafts();
  }, [refreshDrafts]);

  const queueDraftOrder = useCallback(
    async (params: {
      orderType: OrderType;
      tableId?: string | null;
      tableName?: string | null;
      items: OrderItemInput[];
      notes?: string;
    }) => {
      if (!businessId) throw new Error('No active business');
      const draft: LocalDraftOrder = {
        local_id: crypto.randomUUID(),
        business_id: businessId,
        order_type: params.orderType,
        table_id: params.tableId ?? null,
        table_name: params.tableName ?? null,
        items: params.items,
        notes: params.notes ?? null,
        idempotency_key: `offline-${crypto.randomUUID()}`,
        sync_status: 'pending',
        error_message: null,
        created_at: new Date().toISOString(),
      };
      await saveLocalDraftOrder(draft);
      await refreshDrafts();
      return draft;
    },
    [businessId, refreshDrafts]
  );

  const discardDraft = useCallback(
    async (localId: string) => {
      await removeLocalDraftOrder(localId);
      await refreshDrafts();
    },
    [refreshDrafts]
  );

  const syncPendingDrafts = useCallback(async () => {
    if (!businessId || !isOnline || isSyncing) return;
    const current = await listLocalDraftOrders(businessId);
    const pending = current.filter((d) => d.sync_status === 'pending' || d.sync_status === 'failed');
    if (pending.length === 0) return;

    setIsSyncing(true);
    try {
      for (const draft of pending) {
        try {
          if (draft.order_type === 'dine_in' && draft.table_id) {
            await openTableWithOrder({
              businessId,
              tableId: draft.table_id,
              items: draft.items,
              notes: draft.notes ?? undefined,
              idempotencyKey: draft.idempotency_key,
            });
          } else {
            await createCounterOrder({
              businessId,
              orderType: draft.order_type === 'parcel' ? 'parcel' : 'takeaway',
              items: draft.items,
              notes: draft.notes ?? undefined,
              idempotencyKey: draft.idempotency_key,
            });
          }
          await removeLocalDraftOrder(draft.local_id);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Sync failed';
          const isConflict = msg.toLowerCase().includes('already has an active order');
          await saveLocalDraftOrder({
            ...draft,
            sync_status: isConflict ? 'conflict' : 'failed',
            error_message: msg,
          });
        }
      }
      queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
      queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
      queryClient.invalidateQueries({ queryKey: ['billing-orders', businessId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
    } finally {
      await refreshDrafts();
      setIsSyncing(false);
    }
  }, [businessId, isOnline, isSyncing, queryClient, refreshDrafts]);

  // Automatically sync pending drafts when connection restores
  useEffect(() => {
    if (isOnline && businessId) {
      syncPendingDrafts();
    }
  }, [isOnline, businessId, syncPendingDrafts]);

  return {
    drafts,
    isSyncing,
    queueDraftOrder,
    discardDraft,
    syncPendingDrafts,
    refreshDrafts,
  };
}
