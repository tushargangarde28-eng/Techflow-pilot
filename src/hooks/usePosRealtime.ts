import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '@/supabase/client';
import { useAuthStore } from '@/stores/authStore';

export type RealtimeSyncState = 'connecting' | 'live' | 'reconnecting' | 'offline';

export function usePosRealtime() {
  const queryClient = useQueryClient();
  const businessId = useAuthStore((s) => s.context?.business?.id);
  const [syncState, setSyncState] = useState<RealtimeSyncState>('connecting');

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !businessId) {
      setSyncState('offline');
      return;
    }

    const invalidateTablesAndOrders = () => {
      queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
      queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
      queryClient.invalidateQueries({ queryKey: ['billing-orders', businessId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
    };

    const channel = supabase
      .channel(`pos-live-${businessId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'restaurant_tables',
          filter: `business_id=eq.${businessId}`,
        },
        invalidateTablesAndOrders
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'orders',
          filter: `business_id=eq.${businessId}`,
        },
        invalidateTablesAndOrders
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'order_items',
          filter: `business_id=eq.${businessId}`,
        },
        invalidateTablesAndOrders
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'invoices',
          filter: `business_id=eq.${businessId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
          queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
          queryClient.invalidateQueries({ queryKey: ['billing-orders', businessId] });
          queryClient.invalidateQueries({ queryKey: ['invoices', businessId] });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'menu_items',
          filter: `business_id=eq.${businessId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['menu-full', businessId] });
          queryClient.invalidateQueries({ queryKey: ['menu-catalog', businessId] });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'inventory_items',
          filter: `business_id=eq.${businessId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['inventory-items', businessId] });
          queryClient.invalidateQueries({ queryKey: ['inventory-movements', businessId] });
          queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'expenses',
          filter: `business_id=eq.${businessId}`,
        },
        () => {
          queryClient.invalidateQueries({ queryKey: ['expenses', businessId] });
          queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setSyncState('live');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setSyncState('reconnecting');
        } else if (status === 'CLOSED') {
          setSyncState('offline');
        }
      });

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [businessId, queryClient]);

  return syncState;
}
