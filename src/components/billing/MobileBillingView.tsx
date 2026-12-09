import { useState } from 'react';
import {
  ArrowLeft,
  Bluetooth,
  CheckCircle2,
  CloudOff,
  Eye,
  FileDown,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  BillScope,
  Invoice,
  MenuCategory,
  MenuItem,
  Order,
  OrderItem,
} from '@/types/pos';
import { cn, formatDateTime, formatINR } from '@/lib/utils';
import { MenuItemPicker } from '@/components/orders/MenuItemPicker';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface MobileBillingViewProps {
  isOnline: boolean;
  tab: 'create' | 'pending' | 'history';
  setTab: (tab: 'create' | 'pending' | 'history') => void;
  orders: Order[];
  billedItemIds: Set<string>;
  selectedOrder: Order | null;
  onSelectOrder: (orderId: string | null) => void;
  walkInMode: boolean;
  onToggleWalkIn: (enabled: boolean) => void;
  walkInStaged: Record<string, number>;
  onChangeWalkInQty: (id: string, qty: number) => void;
  walkInStagedCount: number;
  walkInEstTotal: number;
  categories: MenuCategory[];
  menuItems: MenuItem[];
  billScope: BillScope;
  setBillScope: (scope: BillScope) => void;
  unbilledItems: OrderItem[];
  scopedItems: OrderItem[];
  previewTotals: { sub: number; tax: number; gross: number; disc: number; serviceCharge?: number; finalTotal: number };
  canDiscount: boolean;
  discountInput: string;
  setDiscountInput: (v: string) => void;
  customerName: string;
  setCustomerName: (v: string) => void;
  customerPhone: string;
  setCustomerPhone: (v: string) => void;
  canGenerate: boolean;
  isGenerating: boolean;
  onGenerateOrderBill: () => void;
  onGenerateWalkInBill: () => void;
  pendingInvoices: Invoice[];
  allInvoices: Invoice[];
  canAcceptPayment: boolean;
  canReprint: boolean;
  isOwner: boolean;
  onOpenPayment: (inv: Invoice) => void;
  onPreviewReceipt: (inv: Invoice) => void;
  onPrintBill: (inv: Invoice) => void;
  onReprintBill: (inv: Invoice) => void;
  onDownloadPdf: (inv: Invoice) => void;
  onDeleteBill: (inv: Invoice) => void;
  onOpenPrinterSetup: () => void;
  feedback: { type: 'ok' | 'err'; msg: string } | null;
}

export function MobileBillingView(props: MobileBillingViewProps) {
  const [walkInReviewStep, setWalkInReviewStep] = useState(false);
  const [showExtras, setShowExtras] = useState(false);

  const hasBothCategories =
    props.unbilledItems.some((i) => i.billing_category === 'food') &&
    props.unbilledItems.some((i) => i.billing_category === 'liquor');

  return (
    <div className="space-y-3.5">
      {/* Compact Header */}
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold tracking-tight">POS Billing</h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={props.onOpenPrinterSetup}
          className="h-9 gap-1.5"
        >
          <Bluetooth className="h-4 w-4 text-primary" />
          Printer
        </Button>
      </div>

      {/* 3 Simple Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border bg-card p-1">
        {(
          [
            { id: 'create', label: 'New Bill' },
            { id: 'pending', label: `Pay (${props.pendingInvoices.length})` },
            { id: 'history', label: 'Bills' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => props.setTab(t.id)}
            className={cn(
              'min-h-[40px] rounded-lg text-xs font-semibold transition-colors',
              props.tab === t.id
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground'
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!props.isOnline && (
        <div className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
          <CloudOff className="h-4 w-4 shrink-0 text-red-600" />
          <span>Offline: Connect to internet to generate bills &amp; accept payments.</span>
        </div>
      )}

      {props.feedback && (
        <div
          className={cn(
            'rounded-xl border px-3.5 py-2.5 text-xs font-medium',
            props.feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          )}
        >
          {props.feedback.msg}
        </div>
      )}

      {/* TAB 1: NEW BILL (CLEAN 2-STEP FLOW) */}
      {props.tab === 'create' && (
        <>
          {/* STEP A: PICK ORDER OR WALK-IN */}
          {!props.selectedOrder && !props.walkInMode && (
            <div className="space-y-3">
              <Button
                type="button"
                size="touch"
                className="w-full justify-center gap-2"
                onClick={() => {
                  setWalkInReviewStep(false);
                  props.onToggleWalkIn(true);
                }}
              >
                <Plus className="h-5 w-5" />
                Quick Walk-In Bill
              </Button>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Open Tables &amp; Orders ({props.orders.length})
                </p>

                {props.orders.length === 0 ? (
                  <div className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                    No active orders waiting to be billed.
                  </div>
                ) : (
                  props.orders.map((ord) => {
                    const unbilledCount = (ord.order_items ?? []).filter(
                      (i) => !props.billedItemIds.has(i.id)
                    ).length;
                    if (unbilledCount === 0) return null;
                    return (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => {
                          setShowExtras(false);
                          props.onSelectOrder(ord.id);
                        }}
                        className="flex w-full items-center justify-between rounded-2xl border bg-card p-4 text-left shadow-card active:scale-[0.99]"
                      >
                        <div>
                          <p className="text-base font-bold">
                            {ord.table ? ord.table.table_name : ord.order_type.toUpperCase()}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {ord.order_number} • {unbilledCount} item(s)
                          </p>
                        </div>
                        <span className="text-lg font-bold text-primary tabular-nums">
                          {formatINR(ord.total_amount)}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* STEP B1: WALK-IN ITEM PICKER */}
          {props.walkInMode && !walkInReviewStep && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => props.onToggleWalkIn(false)}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary"
                >
                  <ArrowLeft className="h-4 w-4" /> Back
                </button>
                <span className="text-sm font-bold">Quick Walk-In</span>
              </div>

              <MenuItemPicker
                categories={props.categories}
                items={props.menuItems}
                stagedItems={props.walkInStaged}
                onChangeQuantity={props.onChangeWalkInQty}
              />

              {props.walkInStagedCount > 0 && (
                <Button
                  type="button"
                  size="touch"
                  className="w-full"
                  onClick={() => setWalkInReviewStep(true)}
                >
                  Review Bill ({props.walkInStagedCount} items • {formatINR(props.walkInEstTotal)})
                </Button>
              )}
            </div>
          )}

          {/* STEP B2: CLEAN BILL REVIEW & GENERATE */}
          {(props.selectedOrder || (props.walkInMode && walkInReviewStep)) && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => {
                    if (props.walkInMode) {
                      setWalkInReviewStep(false);
                    } else {
                      props.onSelectOrder(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary"
                >
                  <ArrowLeft className="h-4 w-4" />
                  {props.walkInMode ? 'Edit Items' : 'All Orders'}
                </button>
                <span className="text-sm font-bold">
                  {props.walkInMode
                    ? 'Walk-In Bill'
                    : props.selectedOrder?.table
                      ? props.selectedOrder.table.table_name
                      : props.selectedOrder?.order_number}
                </span>
              </div>

              {/* Show Food/Bar Split ONLY when order contains both Food & Liquor */}
              {!props.walkInMode && hasBothCategories && (
                <div className="grid grid-cols-3 gap-1.5 rounded-xl border bg-card p-1">
                  {(
                    [
                      { id: 'combined', label: 'Full Bill' },
                      { id: 'food', label: 'Food Only' },
                      { id: 'liquor', label: 'Bar Only' },
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => props.setBillScope(sc.id)}
                      className={cn(
                        'rounded-lg py-2 text-xs font-semibold',
                        props.billScope === sc.id
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground'
                      )}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Compact Itemized Summary */}
              {!props.walkInMode && (
                <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-2xl border bg-card p-3">
                  {props.scopedItems.map((it) => (
                    <div
                      key={it.id}
                      className="flex items-center justify-between text-sm"
                    >
                      <span className="truncate pr-2">
                        {it.quantity}× {it.item_name_snapshot}
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {formatINR(it.line_total)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Optional Discount / Guest Details (hidden unless tapped) */}
              <button
                type="button"
                onClick={() => setShowExtras((v) => !v)}
                className="text-xs font-semibold text-primary"
              >
                {showExtras
                  ? props.canDiscount
                    ? 'Hide Guest & Discount'
                    : 'Hide Guest Details'
                  : props.canDiscount
                    ? '+ Add Guest Phone or Discount'
                    : '+ Add Guest Name / Phone'}
              </button>

              {showExtras && (
                <div className="space-y-2.5 rounded-2xl border bg-card p-3">
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      placeholder="Guest Name"
                      value={props.customerName}
                      onChange={(e) => props.setCustomerName(e.target.value)}
                    />
                    <Input
                      placeholder="Phone"
                      value={props.customerPhone}
                      onChange={(e) => props.setCustomerPhone(e.target.value)}
                    />
                  </div>
                  {props.canDiscount && (
                    <div className="space-y-1">
                      <Label className="text-xs">Discount (₹)</Label>
                      <Input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={props.discountInput}
                        onChange={(e) => props.setDiscountInput(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Big Clear Final Amount */}
              <div className="rounded-2xl bg-primary p-4 text-primary-foreground">
                {!props.walkInMode && (
                  <div className="mb-1 flex justify-between text-xs opacity-80 tabular-nums">
                    <span>Subtotal {formatINR(props.previewTotals.sub)}</span>
                    {props.previewTotals.tax > 0 && (
                      <span>Tax {formatINR(props.previewTotals.tax)}</span>
                    )}
                  </div>
                )}
                <div className="flex items-baseline justify-between">
                  <span className="text-sm font-medium">Final Payable</span>
                  <span className="text-3xl font-bold tabular-nums">
                    {props.walkInMode
                      ? formatINR(
                          Math.max(0, props.walkInEstTotal - (Number(props.discountInput) || 0))
                        )
                      : formatINR(props.previewTotals.finalTotal)}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                size="touch"
                className="w-full min-h-[52px] text-base font-bold"
                disabled={
                  !props.isOnline ||
                  !props.canGenerate ||
                  props.isGenerating ||
                  (props.walkInMode
                    ? props.walkInStagedCount === 0
                    : props.scopedItems.length === 0)
                }
                onClick={() => {
                  if (props.walkInMode) {
                    props.onGenerateWalkInBill();
                  } else {
                    props.onGenerateOrderBill();
                  }
                }}
              >
                <CheckCircle2 className="h-5 w-5" />
                {props.isGenerating ? 'Creating Bill...' : 'Generate Bill & Pay'}
              </Button>
            </div>
          )}
        </>
      )}

      {/* TAB 2: PENDING PAYMENTS */}
      {props.tab === 'pending' && (
        <div className="space-y-2.5">
          {props.pendingInvoices.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              No pending payments right now.
            </div>
          ) : (
            props.pendingInvoices.map((inv) => (
              <div
                key={inv.id}
                className="rounded-2xl border-2 border-amber-300 bg-card p-4 space-y-3 dark:border-amber-800"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-bold">
                        {inv.table_number_snapshot
                          ? `Table ${inv.table_number_snapshot}`
                          : inv.invoice_number}
                      </p>
                      {inv.is_baki && (
                        <Badge variant="warning" className="text-[10px] uppercase">
                          Baki
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">{inv.invoice_number}</p>
                  </div>
                  <span className="text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                    {formatINR(inv.balance_amount)}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => props.onPreviewReceipt(inv)}
                    >
                      <Eye className="h-4 w-4" />
                      Preview
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => props.onDownloadPdf(inv)}
                    >
                      <FileDown className="h-4 w-4" />
                      PDF
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() =>
                        (inv.print_count ?? 0) > 0
                          ? props.onReprintBill(inv)
                          : props.onPrintBill(inv)
                      }
                    >
                      {(inv.print_count ?? 0) > 0 ? (
                        <>
                          <RotateCcw className="h-4 w-4" />
                          Reprint
                        </>
                      ) : (
                        <>
                          <Printer className="h-4 w-4" />
                          Print
                        </>
                      )}
                    </Button>
                    {props.isOwner && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 shrink-0 text-destructive"
                        onClick={() => props.onDeleteBill(inv)}
                        aria-label={`Delete bill ${inv.invoice_number}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  {props.canAcceptPayment && (
                    <Button
                      type="button"
                      size="touch"
                      className="w-full"
                      disabled={!props.isOnline}
                      onClick={() => props.onOpenPayment(inv)}
                    >
                      Pay Now ({formatINR(inv.balance_amount)})
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: RECENT BILLS */}
      {props.tab === 'history' && (
        <div className="space-y-2.5">
          {props.allInvoices.slice(0, 30).map((inv) => (
            <div
              key={inv.id}
              className="flex flex-col gap-2.5 rounded-2xl border bg-card p-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-sm">{inv.invoice_number}</span>
                    <Badge
                      variant={
                        inv.status === 'paid'
                          ? 'success'
                          : inv.status === 'cancelled' || inv.status === 'refunded'
                            ? 'destructive'
                            : 'warning'
                      }
                      className="text-[10px] uppercase"
                    >
                      {inv.status.replace('_', ' ')}
                    </Badge>
                    {inv.is_baki && !['paid', 'cancelled', 'refunded'].includes(inv.status) && (
                      <Badge variant="warning" className="text-[10px] uppercase">
                        Baki
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground truncate">
                    {inv.table_number_snapshot ? `Table ${inv.table_number_snapshot} • ` : ''}
                    {formatDateTime(inv.issued_at)}
                  </p>
                </div>
                <span className="shrink-0 font-bold text-base tabular-nums">
                  {formatINR(inv.total_amount)}
                </span>
              </div>

              <div className="flex items-center justify-end gap-1.5 border-t pt-2">
                {inv.status !== 'cancelled' && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 flex-1 text-xs"
                      onClick={() => props.onPreviewReceipt(inv)}
                      aria-label="Preview receipt"
                      title="Preview Bill"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Preview
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 flex-1 text-xs"
                      onClick={() => props.onDownloadPdf(inv)}
                      aria-label="Download PDF"
                      title="Download PDF"
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      PDF
                    </Button>
                    {props.canReprint && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 flex-1 text-xs"
                        onClick={() =>
                          (inv.print_count ?? 0) > 0
                            ? props.onReprintBill(inv)
                            : props.onPrintBill(inv)
                        }
                        aria-label={(inv.print_count ?? 0) > 0 ? 'Reprint receipt' : 'Print receipt'}
                        title={(inv.print_count ?? 0) > 0 ? 'Reprint Bill' : 'Print Bill'}
                      >
                        {(inv.print_count ?? 0) > 0 ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reprint
                          </>
                        ) : (
                          <>
                            <Printer className="h-3.5 w-3.5" />
                            Print
                          </>
                        )}
                      </Button>
                    )}
                  </>
                )}
                {props.isOwner && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 shrink-0 text-destructive"
                    onClick={() => props.onDeleteBill(inv)}
                    aria-label={`Delete bill ${inv.invoice_number}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
