import { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRightLeft,
  CheckCircle2,
  GitMerge,
  Minus,
  Plus,
  ReceiptText,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  MenuCategory,
  MenuItem,
  OrderStatus,
  TableStatus,
  TableWithActiveOrder,
} from '@/types/pos';
import { formatDateTime, formatINR } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { useOfflineSync } from '@/hooks/useOfflineSync';
import { useIsMobile } from '@/hooks/useMediaQuery';
import {
  mergeTableOrders,
  openTableWithOrder,
  setTableStatus,
  transferTableOrder,
} from '@/services/tableService';
import {
  addItemsToOrder,
  updateOrderItemQuantity,
  updateOrderStatus,
} from '@/services/orderService';
import { MenuItemPicker } from '@/components/orders/MenuItemPicker';
import { stagedMapToInputs } from '@/utils/orderUtils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

interface TableOrderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  table: TableWithActiveOrder | null;
  allTables: TableWithActiveOrder[];
  categories: MenuCategory[];
  menuItems: MenuItem[];
}

export function TableOrderModal({
  open,
  onOpenChange,
  table,
  allTables,
  categories,
  menuItems,
}: TableOrderModalProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { context, hasPermission } = useAuthStore();
  const isOnline = useUiStore((s) => s.isOnline);
  const { queueDraftOrder } = useOfflineSync();
  const isMobile = useIsMobile();
  const businessId = context?.business?.id;

  const [staged, setStaged] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState('');
  const [covers, setCovers] = useState('1');
  const [addingItems, setAddingItems] = useState(false);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeOrder = table?.active_order ?? null;

  const stagedCount = useMemo(
    () => Object.values(staged).reduce((sum, q) => sum + q, 0),
    [staged]
  );

  const stagedEstTotal = useMemo(() => {
    const itemMap = new Map(menuItems.map((m) => [m.id, m]));
    return Object.entries(staged).reduce((sum, [id, qty]) => {
      const m = itemMap.get(id);
      if (!m || qty <= 0) return sum;
      return sum + m.selling_price * qty;
    }, 0);
  }, [menuItems, staged]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
    queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
  };

  const resetLocalState = () => {
    setStaged({});
    setNotes('');
    setCovers('1');
    setAddingItems(false);
    setShowMoreActions(false);
    setTransferTargetId('');
    setMergeTargetId('');
    setErrorMsg(null);
  };

  const openOrderMutation = useMutation({
    mutationFn: openTableWithOrder,
    onSuccess: () => {
      invalidateAll();
      resetLocalState();
      onOpenChange(false);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to open table'),
  });

  const addItemsMutation = useMutation({
    mutationFn: addItemsToOrder,
    onSuccess: () => {
      invalidateAll();
      setStaged({});
      setAddingItems(false);
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to add items'),
  });

  const qtyMutation = useMutation({
    mutationFn: updateOrderItemQuantity,
    onSuccess: invalidateAll,
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update quantity'),
  });

  const statusMutation = useMutation({
    mutationFn: updateOrderStatus,
    onSuccess: (_, vars) => {
      invalidateAll();
      if (vars.status === 'cancelled' || vars.status === 'completed') {
        resetLocalState();
        onOpenChange(false);
      }
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update status'),
  });

  const tableStatusMutation = useMutation({
    mutationFn: setTableStatus,
    onSuccess: invalidateAll,
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update table status'),
  });

  const transferMutation = useMutation({
    mutationFn: transferTableOrder,
    onSuccess: () => {
      invalidateAll();
      resetLocalState();
      onOpenChange(false);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to transfer order'),
  });

  const mergeMutation = useMutation({
    mutationFn: mergeTableOrders,
    onSuccess: () => {
      invalidateAll();
      resetLocalState();
      onOpenChange(false);
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to merge tables'),
  });

  if (!table || !businessId) return null;

  const availableTargets = allTables.filter(
    (t) => t.id !== table.id && t.is_active && (t.status === 'available' || t.status === 'reserved')
  );
  const occupiedTargets = allTables.filter(
    (t) => t.id !== table.id && t.is_active && t.active_order !== null
  );

  const handleCloseModal = (nextOpen: boolean) => {
    if (!nextOpen) resetLocalState();
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleCloseModal}>
      <DialogContent
        className="max-w-2xl"
        onClose={() => handleCloseModal(false)}
      >
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle>{table.table_name}</DialogTitle>
            <Badge variant="outline">#{table.table_number}</Badge>
            <Badge variant="secondary">{table.section}</Badge>
            <Badge variant="outline">{table.seating_capacity} Seats</Badge>
          </div>
          <DialogDescription>
            {activeOrder
              ? `Order ${activeOrder.order_number} • Opened ${formatDateTime(activeOrder.opened_at)}`
              : `Status: ${table.status.replace('_', ' ').toUpperCase()} • Select items to open a new order.`}
          </DialogDescription>
        </DialogHeader>

        {errorMsg && (
          <div className="mb-3 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
            {errorMsg}
          </div>
        )}

        {/* CASE 1: NO ACTIVE ORDER -> OPEN TABLE OR CHANGE STATUS */}
        {!activeOrder ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-secondary/40 p-3">
              <span className="text-xs font-medium text-muted-foreground">
                Quick Table Status:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(['available', 'reserved', 'cleaning'] as TableStatus[]).map((st) => (
                  <Button
                    key={st}
                    type="button"
                    size="sm"
                    variant={table.status === st ? 'default' : 'outline'}
                    disabled={tableStatusMutation.isPending}
                    onClick={() =>
                      tableStatusMutation.mutate({
                        businessId,
                        tableId: table.id,
                        status: st,
                      })
                    }
                    className="capitalize"
                  >
                    {st}
                  </Button>
                ))}
              </div>
            </div>

            <MenuItemPicker
              categories={categories}
              items={menuItems}
              stagedItems={staged}
              onChangeQuantity={(id, nextQty) =>
                setStaged((prev) => ({ ...prev, [id]: nextQty }))
              }
            />

            <div className="grid gap-2.5 sm:grid-cols-4 sm:items-end">
              <div className="space-y-1 sm:col-span-3">
                <label htmlFor="table-order-notes" className="text-xs font-medium text-muted-foreground">
                  Order Notes
                </label>
                <Input
                  id="table-order-notes"
                  placeholder="e.g., Jain, less spicy, bar counter"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="table-order-covers" className="text-xs font-medium text-muted-foreground">
                  Guests / Covers
                </label>
                <Input
                  id="table-order-covers"
                  type="number"
                  min={1}
                  max={99}
                  value={covers}
                  onChange={(e) => setCovers(e.target.value)}
                  placeholder="1"
                  title="Number of guests / covers"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm">
                <span className="text-muted-foreground">Selected: </span>
                <strong className="tabular-nums">{stagedCount} items</strong>
                <span className="mx-1.5 text-muted-foreground">•</span>
                <strong className="tabular-nums">{formatINR(stagedEstTotal)}</strong>
              </div>
              <Button
                size="touch"
                disabled={openOrderMutation.isPending || !hasPermission('orders.create')}
                onClick={async () => {
                  const itemsPayload = stagedMapToInputs(staged);
                  const coverCount = Math.max(1, parseInt(covers, 10) || 1);
                  if (!isOnline) {
                    await queueDraftOrder({
                      orderType: 'dine_in',
                      tableId: table.id,
                      tableName: table.table_name,
                      items: itemsPayload,
                      notes,
                    });
                    resetLocalState();
                    onOpenChange(false);
                    return;
                  }
                  openOrderMutation.mutate({
                    businessId,
                    tableId: table.id,
                    items: itemsPayload,
                    notes,
                    covers: coverCount,
                  });
                }}
              >
                {openOrderMutation.isPending
                  ? 'Opening Table...'
                  : !isOnline
                    ? 'Save Local Draft (Offline)'
                    : stagedCount > 0
                      ? 'Open Table & Save Order'
                      : 'Open Empty Table'}
              </Button>
            </div>
          </div>
        ) : (
          /* CASE 2: ACTIVE ORDER EXISTS ON TABLE */
          <div className="space-y-4">
            {/* Order Status Controls (collapsible on mobile so primary view stays clean) */}
            {(!isMobile || showMoreActions) && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-secondary/40 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['new', 'in_progress', 'ready'] as OrderStatus[]).map((st) => (
                    <Button
                      key={st}
                      type="button"
                      size="sm"
                      variant={activeOrder.status === st ? 'default' : 'outline'}
                      disabled={statusMutation.isPending}
                      onClick={() =>
                        statusMutation.mutate({
                          businessId,
                          orderId: activeOrder.id,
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
                  type="button"
                  size="sm"
                  variant={table.status === 'bill_pending' ? 'warning' : 'outline'}
                  disabled={tableStatusMutation.isPending}
                  onClick={() =>
                    tableStatusMutation.mutate({
                      businessId,
                      tableId: table.id,
                      status: table.status === 'bill_pending' ? 'occupied' : 'bill_pending',
                    })
                  }
                >
                  {table.status === 'bill_pending' ? 'Bill Pending ✓' : 'Mark Bill Pending'}
                </Button>
              </div>
            )}

            {/* Existing Items List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold">
                  Order Items ({activeOrder.order_items?.length ?? 0})
                </h4>
                <Button
                  type="button"
                  size="sm"
                  variant={addingItems ? 'secondary' : 'default'}
                  onClick={() => setAddingItems((v) => !v)}
                >
                  <Plus className="h-4 w-4" />
                  {addingItems ? 'Hide Menu' : 'Add Items'}
                </Button>
              </div>

              {(activeOrder.order_items ?? []).length === 0 ? (
                <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                  No items added yet. Click &ldquo;Add Items&rdquo; to add food or drinks.
                </p>
              ) : (
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {(activeOrder.order_items ?? []).map((it) => (
                    <div
                      key={it.id}
                      className="flex items-center justify-between gap-2 rounded-xl border p-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{it.item_name_snapshot}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {formatINR(it.unit_price)} × {it.quantity} ={' '}
                          <span className="font-semibold text-foreground">
                            {formatINR(it.line_total)}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={
                            qtyMutation.isPending ||
                            (it.quantity <= 1 && !hasPermission('orders.remove_item'))
                          }
                          onClick={() =>
                            qtyMutation.mutate({
                              businessId,
                              orderId: activeOrder.id,
                              orderItemId: it.id,
                              quantity: Math.max(it.quantity - 1, 0),
                            })
                          }
                          aria-label="Decrease quantity"
                          className="flex h-9 w-9 items-center justify-center rounded-lg border bg-card hover:bg-secondary disabled:opacity-40"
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
                              businessId,
                              orderId: activeOrder.id,
                              orderItemId: it.id,
                              quantity: it.quantity + 1,
                            })
                          }
                          aria-label="Increase quantity"
                          className="flex h-9 w-9 items-center justify-center rounded-lg border bg-card hover:bg-secondary"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        {hasPermission('orders.remove_item') && (
                          <button
                            type="button"
                            disabled={qtyMutation.isPending}
                            onClick={() =>
                              qtyMutation.mutate({
                                businessId,
                                orderId: activeOrder.id,
                                orderItemId: it.id,
                                quantity: 0,
                              })
                            }
                            aria-label="Remove item"
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Add More Items Picker */}
            {addingItems && (
              <div className="space-y-3 rounded-xl border bg-secondary/20 p-3">
                <MenuItemPicker
                  categories={categories}
                  items={menuItems}
                  stagedItems={staged}
                  onChangeQuantity={(id, nextQty) =>
                    setStaged((prev) => ({ ...prev, [id]: nextQty }))
                  }
                />
                {stagedCount > 0 && (
                  <Button
                    type="button"
                    size="touch"
                    className="w-full"
                    disabled={addItemsMutation.isPending}
                    onClick={() =>
                      addItemsMutation.mutate({
                        businessId,
                        orderId: activeOrder.id,
                        items: stagedMapToInputs(staged),
                      })
                    }
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {addItemsMutation.isPending
                      ? 'Saving Items...'
                      : `Add ${stagedCount} Item(s) to Order`}
                  </Button>
                )}
              </div>
            )}

            {/* Transfer & Merge Controls (collapsed behind More Options on mobile) */}
            {isMobile && (
              <button
                type="button"
                onClick={() => setShowMoreActions((v) => !v)}
                className="w-full rounded-xl border border-dashed py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                {showMoreActions
                  ? 'Hide Extra Table Options'
                  : 'Transfer, Merge, Status or Cancel Order ▾'}
              </button>
            )}

            {hasPermission('tables.update_status') && (!isMobile || showMoreActions) && (
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="flex items-center gap-1.5 rounded-xl border p-2">
                  <Select
                    value={transferTargetId}
                    onChange={(e) => setTransferTargetId(e.target.value)}
                    className="h-9 text-xs"
                  >
                    <option value="">Transfer to table...</option>
                    {availableTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.table_name} (#{t.table_number})
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!transferTargetId || transferMutation.isPending}
                    onClick={() =>
                      transferMutation.mutate({
                        businessId,
                        sourceTableId: table.id,
                        targetTableId: transferTargetId,
                      })
                    }
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                    Move
                  </Button>
                </div>

                <div className="flex items-center gap-1.5 rounded-xl border p-2">
                  <Select
                    value={mergeTargetId}
                    onChange={(e) => setMergeTargetId(e.target.value)}
                    className="h-9 text-xs"
                  >
                    <option value="">Merge into occupied table...</option>
                    {occupiedTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.table_name} (#{t.table_number})
                      </option>
                    ))}
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!mergeTargetId || mergeMutation.isPending}
                    onClick={() =>
                      mergeMutation.mutate({
                        businessId,
                        sourceTableId: table.id,
                        targetTableId: mergeTargetId,
                      })
                    }
                  >
                    <GitMerge className="h-3.5 w-3.5" />
                    Merge
                  </Button>
                </div>
              </div>
            )}

            {/* Totals & Action Footer */}
            <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5 text-sm">
                <div className="text-xs text-muted-foreground tabular-nums">
                  Subtotal {formatINR(activeOrder.subtotal)} + Tax {formatINR(activeOrder.tax_amount)}
                </div>
                <div className="text-lg font-bold tabular-nums">
                  Total: {formatINR(activeOrder.total_amount)}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {hasPermission('orders.cancel') && (!isMobile || showMoreActions) && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="default"
                    disabled={statusMutation.isPending}
                    onClick={() => {
                      const reason = window.prompt('Reason for cancelling this order:');
                      if (reason === null) return;
                      statusMutation.mutate({
                        businessId,
                        orderId: activeOrder.id,
                        status: 'cancelled',
                        reason: reason || 'Cancelled by staff',
                      });
                    }}
                  >
                    <XCircle className="h-4 w-4" />
                    Cancel Order
                  </Button>
                )}

                <Button
                  type="button"
                  size={isMobile ? 'touch' : 'default'}
                  className={isMobile ? 'w-full' : ''}
                  onClick={() => {
                    handleCloseModal(false);
                    navigate(`/billing?orderId=${activeOrder.id}`);
                  }}
                >
                  <ReceiptText className="h-4 w-4" />
                  Make Bill ({formatINR(activeOrder.total_amount)})
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
