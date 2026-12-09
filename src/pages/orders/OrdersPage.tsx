import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  CloudOff,
  Minus,
  Plus,
  Radio,
  ReceiptText,
  ShoppingBag,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { usePosRealtime } from '@/hooks/usePosRealtime';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import {
  addItemsToOrder,
  createCounterOrder,
  fetchOrderMenuCatalog,
  fetchOrders,
  ownerDeleteOrder,
  updateOrderItemQuantity,
  updateOrderStatus,
} from '@/services/orderService';
import type { Order, OrderStatus, OrderType } from '@/types/pos';
import { cn, formatDateTime, formatINR } from '@/lib/utils';
import { MenuItemPicker } from '@/components/orders/MenuItemPicker';
import { ClearOrdersDialog } from '@/components/orders/ClearOrdersDialog';
import { stagedMapToInputs } from '@/utils/orderUtils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

const ORDER_STATUS_BADGE: Record<
  OrderStatus,
  'default' | 'warning' | 'success' | 'destructive' | 'secondary'
> = {
  new: 'default',
  in_progress: 'warning',
  ready: 'success',
  completed: 'secondary',
  cancelled: 'destructive',
};

const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  dine_in: 'Dine-In',
  takeaway: 'Takeaway',
  parcel: 'Parcel / Delivery',
};

export function OrdersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { context, getRole, hasPermission } = useAuthStore();
  const isOnline = useUiStore((s) => s.isOnline);
  const businessId = context?.business?.id;
  const isOwner = getRole() === 'owner';
  const syncState = usePosRealtime();
  const { drafts, isSyncing, queueDraftOrder, syncPendingDrafts, discardDraft } = useOfflineSync();

  const [scope, setScope] = useState<'active' | 'history'>('active');
  const [typeFilter, setTypeFilter] = useState<'all' | OrderType>('all');
  const [newOrderOpen, setNewOrderOpen] = useState(false);
  const [newOrderType, setNewOrderType] = useState<'takeaway' | 'parcel'>('takeaway');
  const [staged, setStaged] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [addingItems, setAddingItems] = useState(false);
  const [clearHistoryOpen, setClearHistoryOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const ordersQuery = useQuery({
    queryKey: ['orders', businessId, scope, typeFilter],
    queryFn: () =>
      fetchOrders({
        businessId: businessId!,
        scope,
        orderType: typeFilter,
      }),
    enabled: Boolean(businessId),
  });

  const menuQuery = useQuery({
    queryKey: ['menu-catalog', businessId],
    queryFn: () => fetchOrderMenuCatalog(businessId!),
    enabled: Boolean(businessId),
    staleTime: 60_000,
  });

  const orders = useMemo(() => ordersQuery.data ?? [], [ordersQuery.data]);
  const selectedOrder: Order | null = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
    queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
  };

  const createCounterMutation = useMutation({
    mutationFn: createCounterOrder,
    onSuccess: () => {
      invalidateAll();
      setStaged({});
      setNotes('');
      setNewOrderOpen(false);
      setErrMsg(null);
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : 'Failed to create order'),
  });

  const addItemsMutation = useMutation({
    mutationFn: addItemsToOrder,
    onSuccess: () => {
      invalidateAll();
      setStaged({});
      setAddingItems(false);
      setErrMsg(null);
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : 'Failed to add items'),
  });

  const qtyMutation = useMutation({
    mutationFn: updateOrderItemQuantity,
    onSuccess: invalidateAll,
    onError: (e) => setErrMsg(e instanceof Error ? e.message : 'Failed to update quantity'),
  });

  const statusMutation = useMutation({
    mutationFn: updateOrderStatus,
    onSuccess: (_, vars) => {
      invalidateAll();
      if (vars.status === 'cancelled' || vars.status === 'completed') {
        setSelectedOrderId(null);
      }
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : 'Failed to update status'),
  });

  const deleteOrderMutation = useMutation({
    mutationFn: ownerDeleteOrder,
    onSuccess: () => {
      invalidateAll();
      setSelectedOrderId(null);
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : 'Failed to delete order'),
  });

  const stagedCount = useMemo(
    () => Object.values(staged).reduce((s, q) => s + q, 0),
    [staged]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight">Order Management</h2>
            <Badge variant={syncState === 'live' ? 'success' : 'warning'} className="gap-1 text-[11px]">
              <Radio className="h-3 w-3" />
              {syncState === 'live' ? 'Live' : syncState}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Manage active Dine-in, Takeaway, and Parcel orders and review full order history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwner && scope === 'history' && orders.length > 0 && (
            <Button
              size="default"
              variant="outline"
              className="gap-1.5 text-destructive border-destructive/40"
              onClick={() => {
                setStatusMsg(null);
                setClearHistoryOpen(true);
              }}
            >
              <Trash2 className="h-4 w-4" />
              Clear Recent Orders
            </Button>
          )}
          {hasPermission('orders.create') && (
            <Button
              size="default"
              onClick={() => {
                setStaged({});
                setNotes('');
                setErrMsg(null);
                setNewOrderOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              New Takeaway / Parcel
            </Button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* Local Offline Draft Queue */}
      {drafts.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <CloudOff className="h-4 w-4 text-amber-600" />
                Local Draft Orders (Not Yet Synced to Supabase)
              </CardTitle>
              {isOnline && (
                <Button size="sm" variant="outline" disabled={isSyncing} onClick={syncPendingDrafts}>
                  <UploadCloud className="h-3.5 w-3.5" />
                  {isSyncing ? 'Syncing...' : 'Sync Drafts'}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {drafts.map((d) => (
              <div
                key={d.local_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-2.5 text-xs"
              >
                <div>
                  <span className="font-semibold">
                    {d.table_name || ORDER_TYPE_LABEL[d.order_type]}
                  </span>{' '}
                  • {d.items.length} line(s)
                  {d.error_message && (
                    <p className="text-destructive">{d.error_message}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={d.sync_status === 'conflict' ? 'destructive' : 'warning'}>
                    {d.sync_status}
                  </Badge>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-destructive"
                    onClick={() => discardDraft(d.local_id)}
                  >
                    Discard
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Scope & Order Type Filters */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid grid-cols-2 rounded-xl border bg-card p-1 sm:inline-flex">
          {(
            [
              { id: 'active', label: 'Active Orders' },
              { id: 'history', label: 'Order History' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setScope(tab.id)}
              className={cn(
                'rounded-lg px-4 py-2 text-xs font-semibold transition-colors',
                scope === tab.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
          {(['all', 'dine_in', 'takeaway', 'parcel'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors',
                typeFilter === t
                  ? 'border-primary bg-primary/10 text-primary font-semibold'
                  : 'bg-card text-muted-foreground hover:bg-secondary'
              )}
            >
              {t === 'all' ? 'All Types' : ORDER_TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      </div>

      {/* Orders List */}
      {ordersQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-36 animate-pulse rounded-2xl border bg-card" />
          ))}
        </div>
      ) : orders.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <ShoppingBag className="mb-2 h-8 w-8 text-muted-foreground" />
            <p className="text-sm font-medium">
              No {scope === 'active' ? 'active' : 'historical'} orders found.
            </p>
            <p className="text-xs text-muted-foreground">
              Open a table or create a Takeaway / Parcel order to get started.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {orders.map((order) => (
            <Card
              key={order.id}
              onClick={() => {
                setErrMsg(null);
                setAddingItems(false);
                setStaged({});
                setSelectedOrderId(order.id);
              }}
              className="flex cursor-pointer flex-col justify-between transition-all hover:border-primary/60 hover:shadow-card-hover"
            >
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-base">{order.order_number}</CardTitle>
                    <CardDescription className="truncate">
                      {ORDER_TYPE_LABEL[order.order_type]}
                      {order.table ? ` • ${order.table.table_name}` : ''}
                    </CardDescription>
                  </div>
                  <Badge variant={ORDER_STATUS_BADGE[order.status]} className="shrink-0 capitalize">
                    {order.status.replace('_', ' ')}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>{order.order_items?.length ?? 0} item lines</span>
                  <span>{formatDateTime(order.opened_at)}</span>
                </div>
                <div className="flex items-center justify-between border-t pt-2">
                  <Badge variant="outline" className="capitalize">
                    {order.payment_status}
                  </Badge>
                  <span className="text-base font-bold text-foreground tabular-nums">
                    {formatINR(order.total_amount)}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* NEW TAKEAWAY / PARCEL ORDER MODAL */}
      <Dialog open={newOrderOpen} onOpenChange={setNewOrderOpen}>
        <DialogContent className="max-w-2xl" onClose={() => setNewOrderOpen(false)}>
          <DialogHeader>
            <DialogTitle>New Counter Order</DialogTitle>
            <DialogDescription>
              Create a Takeaway or Parcel / Delivery order without occupying a dining table.
            </DialogDescription>
          </DialogHeader>

          {errMsg && (
            <div className="mb-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errMsg}
            </div>
          )}

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(['takeaway', 'parcel'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setNewOrderType(t)}
                  className={cn(
                    'rounded-xl border px-4 py-3 text-sm font-semibold transition-colors',
                    newOrderType === t
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'bg-card text-foreground hover:bg-secondary'
                  )}
                >
                  {ORDER_TYPE_LABEL[t]}
                </button>
              ))}
            </div>

            <MenuItemPicker
              categories={menuQuery.data?.categories ?? []}
              items={menuQuery.data?.items ?? []}
              stagedItems={staged}
              onChangeQuantity={(id, qty) => setStaged((p) => ({ ...p, [id]: qty }))}
            />

            <Input
              placeholder="Customer name / phone or parcel packing note (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />

            <div className="flex justify-end gap-2 border-t pt-3">
              <Button variant="outline" onClick={() => setNewOrderOpen(false)}>
                Cancel
              </Button>
              <Button
                disabled={stagedCount === 0 || createCounterMutation.isPending}
                onClick={async () => {
                  const itemsPayload = stagedMapToInputs(staged);
                  if (!isOnline) {
                    await queueDraftOrder({
                      orderType: newOrderType,
                      items: itemsPayload,
                      notes,
                    });
                    setStaged({});
                    setNotes('');
                    setNewOrderOpen(false);
                    return;
                  }
                  createCounterMutation.mutate({
                    businessId: businessId!,
                    orderType: newOrderType,
                    items: itemsPayload,
                    notes,
                  });
                }}
              >
                {createCounterMutation.isPending
                  ? 'Saving Order...'
                  : !isOnline
                    ? `Save Local Draft (${stagedCount} items)`
                    : `Create Order (${stagedCount} items)`}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ORDER DETAIL & MANAGEMENT MODAL */}
      <Dialog
        open={Boolean(selectedOrder)}
        onOpenChange={(o) => {
          if (!o) setSelectedOrderId(null);
        }}
      >
        <DialogContent className="max-w-2xl" onClose={() => setSelectedOrderId(null)}>
          {selectedOrder && (
            <div className="space-y-4">
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 pr-6">
                  <DialogTitle>{selectedOrder.order_number}</DialogTitle>
                  <Badge variant="outline">{ORDER_TYPE_LABEL[selectedOrder.order_type]}</Badge>
                  {selectedOrder.table && (
                    <Badge variant="secondary">{selectedOrder.table.table_name}</Badge>
                  )}
                  <Badge variant={ORDER_STATUS_BADGE[selectedOrder.status]} className="capitalize">
                    {selectedOrder.status.replace('_', ' ')}
                  </Badge>
                </div>
                <DialogDescription>
                  Opened {formatDateTime(selectedOrder.opened_at)}
                  {selectedOrder.notes ? ` • Note: ${selectedOrder.notes}` : ''}
                </DialogDescription>
              </DialogHeader>

              {errMsg && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  {errMsg}
                </div>
              )}

              {!['completed', 'cancelled'].includes(selectedOrder.status) && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-secondary/40 p-3">
                  <div className="flex flex-wrap gap-1.5">
                    {(['new', 'in_progress', 'ready'] as OrderStatus[]).map((st) => (
                      <Button
                        key={st}
                        size="sm"
                        variant={selectedOrder.status === st ? 'default' : 'outline'}
                        disabled={statusMutation.isPending}
                        onClick={() =>
                          statusMutation.mutate({
                            businessId: businessId!,
                            orderId: selectedOrder.id,
                            status: st,
                          })
                        }
                        className="capitalize"
                      >
                        {st.replace('_', ' ')}
                      </Button>
                    ))}
                  </div>

                  <Button
                    size="sm"
                    variant={addingItems ? 'secondary' : 'default'}
                    onClick={() => setAddingItems((v) => !v)}
                  >
                    <Plus className="h-4 w-4" />
                    {addingItems ? 'Hide Menu' : 'Add Items'}
                  </Button>
                </div>
              )}

              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {(selectedOrder.order_items ?? []).map((it) => (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-2 rounded-xl border p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{it.item_name_snapshot}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {formatINR(it.unit_price)} × {it.quantity} = {formatINR(it.line_total)}
                      </p>
                    </div>
                    {!['completed', 'cancelled'].includes(selectedOrder.status) && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={
                            qtyMutation.isPending ||
                            (it.quantity <= 1 && !hasPermission('orders.remove_item'))
                          }
                          onClick={() =>
                            qtyMutation.mutate({
                              businessId: businessId!,
                              orderId: selectedOrder.id,
                              orderItemId: it.id,
                              quantity: Math.max(it.quantity - 1, 0),
                            })
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border bg-card hover:bg-secondary disabled:opacity-40"
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-6 text-center text-sm font-bold tabular-nums">
                          {it.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={qtyMutation.isPending}
                          onClick={() =>
                            qtyMutation.mutate({
                              businessId: businessId!,
                              orderId: selectedOrder.id,
                              orderItemId: it.id,
                              quantity: it.quantity + 1,
                            })
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-lg border bg-card hover:bg-secondary"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        {hasPermission('orders.remove_item') && (
                          <button
                            type="button"
                            disabled={qtyMutation.isPending}
                            onClick={() =>
                              qtyMutation.mutate({
                                businessId: businessId!,
                                orderId: selectedOrder.id,
                                orderItemId: it.id,
                                quantity: 0,
                              })
                            }
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {addingItems && (
                <div className="space-y-3 rounded-xl border bg-secondary/20 p-3">
                  <MenuItemPicker
                    categories={menuQuery.data?.categories ?? []}
                    items={menuQuery.data?.items ?? []}
                    stagedItems={staged}
                    onChangeQuantity={(id, qty) => setStaged((p) => ({ ...p, [id]: qty }))}
                  />
                  {stagedCount > 0 && (
                    <Button
                      className="w-full"
                      disabled={addItemsMutation.isPending}
                      onClick={() =>
                        addItemsMutation.mutate({
                          businessId: businessId!,
                          orderId: selectedOrder.id,
                          items: stagedMapToInputs(staged),
                        })
                      }
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Add {stagedCount} Item(s)
                    </Button>
                  )}
                </div>
              )}

              <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-lg font-bold tabular-nums">
                  Total: {formatINR(selectedOrder.total_amount)}
                </div>

                <div className="flex flex-wrap gap-2">
                  {isOwner && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-destructive border-destructive/40"
                      disabled={deleteOrderMutation.isPending}
                      onClick={() => {
                        if (!window.confirm(`Delete order ${selectedOrder.order_number}?`)) return;
                        deleteOrderMutation.mutate({
                          businessId: businessId!,
                          orderId: selectedOrder.id,
                        });
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete
                    </Button>
                  )}

                  {!['completed', 'cancelled'].includes(selectedOrder.status) && (
                    <>
                      {hasPermission('orders.cancel') && (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            const reason = window.prompt('Cancellation reason:');
                            if (reason === null) return;
                            statusMutation.mutate({
                              businessId: businessId!,
                              orderId: selectedOrder.id,
                              status: 'cancelled',
                              reason: reason || 'Cancelled by staff',
                            });
                          }}
                        >
                          <XCircle className="h-4 w-4" />
                          Cancel Order
                        </Button>
                      )}

                      {selectedOrder.order_type !== 'dine_in' && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            statusMutation.mutate({
                              businessId: businessId!,
                              orderId: selectedOrder.id,
                              status: 'completed',
                            })
                          }
                        >
                          Mark Completed
                        </Button>
                      )}

                      <Button
                        size="sm"
                        onClick={() => {
                          setSelectedOrderId(null);
                          navigate(`/billing?orderId=${selectedOrder.id}`);
                        }}
                      >
                        <ReceiptText className="h-4 w-4" />
                        Go to Billing
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {businessId && (
        <ClearOrdersDialog
          open={clearHistoryOpen}
          onOpenChange={setClearHistoryOpen}
          businessId={businessId}
          onCleared={(msg) => {
            setStatusMsg(msg);
            invalidateAll();
          }}
        />
      )}
    </div>
  );
}
