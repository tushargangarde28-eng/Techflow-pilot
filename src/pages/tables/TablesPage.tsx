import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CloudOff, Radio, RefreshCw, Settings2, UploadCloud } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { fetchTablesWithActiveOrders } from '@/services/tableService';
import { fetchOrderMenuCatalog } from '@/services/orderService';
import { usePosRealtime } from '@/hooks/usePosRealtime';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import type { TableStatus, TableWithActiveOrder } from '@/types/pos';
import { cn } from '@/lib/utils';
import { TableCard } from '@/components/tables/TableCard';
import { TableOrderModal } from '@/components/tables/TableOrderModal';
import { ConfigureTablesModal } from '@/components/tables/ConfigureTablesModal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function TablesPage() {
  const isMobile = useIsMobile();
  const { context, hasPermission } = useAuthStore();
  const isOnline = useUiStore((s) => s.isOnline);
  const businessId = context?.business?.id;
  const syncState = usePosRealtime();
  const { drafts, isSyncing, syncPendingDrafts, discardDraft } = useOfflineSync();

  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TableStatus>('all');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);

  const tablesQuery = useQuery({
    queryKey: ['tables', businessId],
    queryFn: () => fetchTablesWithActiveOrders(businessId!),
    enabled: Boolean(businessId),
  });

  const menuQuery = useQuery({
    queryKey: ['menu-catalog', businessId],
    queryFn: () => fetchOrderMenuCatalog(businessId!),
    enabled: Boolean(businessId),
    staleTime: 60_000,
  });

  const tables = useMemo(() => tablesQuery.data ?? [], [tablesQuery.data]);
  const activeTables = useMemo(() => tables.filter((t) => t.is_active), [tables]);

  const sections = useMemo(() => {
    const set = new Set(activeTables.map((t) => t.section));
    return ['all', ...Array.from(set)];
  }, [activeTables]);

  const counts = useMemo(() => {
    return {
      all: activeTables.length,
      available: activeTables.filter((t) => t.status === 'available').length,
      occupied: activeTables.filter((t) => t.status === 'occupied').length,
      bill_pending: activeTables.filter((t) => t.status === 'bill_pending').length,
      reserved: activeTables.filter((t) => t.status === 'reserved').length,
    };
  }, [activeTables]);

  const filteredTables = useMemo(() => {
    return activeTables.filter((t) => {
      if (sectionFilter !== 'all' && t.section !== sectionFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      return true;
    });
  }, [activeTables, sectionFilter, statusFilter]);

  const selectedTable: TableWithActiveOrder | null = useMemo(() => {
    if (!selectedTableId) return null;
    return tables.find((t) => t.id === selectedTableId) ?? null;
  }, [selectedTableId, tables]);

  return (
    <div className="space-y-4">
      {/* Header & Realtime Sync Indicator */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight">Table Management</h2>
            <Badge
              variant={syncState === 'live' ? 'success' : 'warning'}
              className="gap-1 text-[11px]"
            >
              <Radio className="h-3 w-3" />
              {syncState === 'live' ? 'Live Sync' : syncState}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Tap any table to open an order, add food/drinks, transfer, merge, or bill.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => tablesQuery.refetch()}
            disabled={tablesQuery.isFetching}
          >
            <RefreshCw className={cn('h-4 w-4', tablesQuery.isFetching && 'animate-spin')} />
            Refresh
          </Button>
          {hasPermission('tables.configure') && (
            <Button type="button" size="sm" onClick={() => setConfigOpen(true)}>
              <Settings2 className="h-4 w-4" />
              Configure Tables
            </Button>
          )}
        </div>
      </div>

      {/* Status Filter Pills */}
      {(!isOnline || drafts.length > 0) && (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          {!isOnline && (
            <div className="flex items-center gap-2 font-semibold">
              <CloudOff className="h-4 w-4 text-amber-600" />
              <span>
                Offline Mode — Showing cached tables &amp; menu. New table orders are saved locally and queued for safe sync.
              </span>
            </div>
          )}
          {drafts.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-200/80 pt-2">
              <span className="font-medium">
                {drafts.length} local draft order(s) waiting ({drafts.filter((d) => d.sync_status === 'conflict').length} conflict)
              </span>
              <div className="flex gap-2">
                {isOnline && (
                  <Button size="sm" variant="outline" disabled={isSyncing} onClick={syncPendingDrafts}>
                    <UploadCloud className="h-3.5 w-3.5" />
                    {isSyncing ? 'Syncing...' : 'Sync Now'}
                  </Button>
                )}
                {drafts
                  .filter((d) => d.sync_status === 'conflict')
                  .map((d) => (
                    <Button
                      key={d.local_id}
                      size="sm"
                      variant="destructive"
                      onClick={() => discardDraft(d.local_id)}
                    >
                      Discard Conflict ({d.table_name || d.order_type})
                    </Button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Status Filter Pills (single clean horizontal row on mobile) */}
      <div className={cn('flex gap-2', isMobile ? 'overflow-x-auto pb-1 no-scrollbar' : 'flex-wrap')}>
        {(
          [
            { id: 'all', label: `All (${counts.all})` },
            { id: 'available', label: `Free (${counts.available})` },
            { id: 'occupied', label: `Busy (${counts.occupied})` },
            { id: 'bill_pending', label: `Bill (${counts.bill_pending})` },
            { id: 'reserved', label: `Reserved (${counts.reserved})` },
          ] as const
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setStatusFilter(pill.id)}
            className={cn(
              'shrink-0 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors',
              statusFilter === pill.id
                ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                : 'bg-card text-muted-foreground hover:bg-secondary hover:text-foreground'
            )}
          >
            {pill.label}
          </button>
        ))}
      </div>

      {/* Section Filter Chips */}
      {sections.length > 2 && (
        <div className={cn('flex gap-1.5', isMobile ? 'overflow-x-auto no-scrollbar pb-1' : 'flex-wrap')}>
          {sections.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setSectionFilter(sec)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-xs font-medium capitalize transition-colors',
                sectionFilter === sec
                  ? 'border-primary bg-primary/10 text-primary font-semibold'
                  : 'bg-card text-muted-foreground hover:bg-secondary'
              )}
            >
              {sec === 'all' ? 'All Sections' : sec}
            </button>
          ))}
        </div>
      )}

      {/* Tables Grid (2-column compact visual grid on mobile, 2-4 cols on tablet/desktop) */}
      {tablesQuery.isLoading ? (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-28 animate-pulse rounded-2xl border bg-card" />
          ))}
        </div>
      ) : tablesQuery.isError ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          Failed to load tables. Ensure migration `202612040005` is applied.
        </div>
      ) : filteredTables.length === 0 ? (
        <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          No tables match the selected filter.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-4">
          {filteredTables.map((table) => (
            <TableCard
              key={table.id}
              table={table}
              compact={isMobile}
              onClick={() => setSelectedTableId(table.id)}
            />
          ))}
        </div>
      )}

      <TableOrderModal
        open={Boolean(selectedTable)}
        onOpenChange={(open) => {
          if (!open) setSelectedTableId(null);
        }}
        table={selectedTable}
        allTables={tables}
        categories={menuQuery.data?.categories ?? []}
        menuItems={menuQuery.data?.items ?? []}
      />

      <ConfigureTablesModal
        open={configOpen}
        onOpenChange={setConfigOpen}
        tables={tables}
      />
    </div>
  );
}
