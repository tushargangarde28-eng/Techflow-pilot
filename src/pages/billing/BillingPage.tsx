import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import {
  Ban,
  Banknote,
  Bluetooth,
  CheckCircle2,
  Clock3,
  CloudOff,
  CreditCard,
  Eye,
  FileDown,
  Plus,
  Printer,
  Radio,
  ReceiptText,
  RotateCcw,
  Smartphone,
  Split,
  Trash2,
  Utensils,
  Wine,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { usePosRealtime } from '@/hooks/usePosRealtime';
import {
  cancelOrRefundInvoice,
  fetchBillableOrders,
  fetchInvoices,
  generateInvoiceFromOrder,
  markInvoiceAsBaki,
  ownerDeleteInvoice,
  recordInvoicePayment,
} from '@/services/billingService';
import { createCounterOrder, fetchOrderMenuCatalog } from '@/services/orderService';
import type { BillScope, Invoice, PaymentMethod } from '@/types/pos';
import { cn, formatDateTime, formatINR } from '@/lib/utils';
import { MenuItemPicker } from '@/components/orders/MenuItemPicker';
import { stagedMapToInputs } from '@/utils/orderUtils';
import { downloadThermalReceiptPdf } from '@/utils/receiptPdf';
import { isNativeBluetoothSupported } from '@/services/printerService';
import { executeDirectBillPrint } from '@/utils/receiptPrint';
import { ReceiptPreviewModal } from '@/components/billing/ReceiptPreviewModal';
import { PrinterSettingsModal } from '@/components/billing/PrinterSettingsModal';
import { MobileBillingView } from '@/components/billing/MobileBillingView';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type BillingTab = 'create' | 'pending' | 'history';

export function BillingPage() {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { context, getRole, hasPermission } = useAuthStore();
  const isOnline = useUiStore((s) => s.isOnline);
  const businessId = context?.business?.id;
  const isOwner = getRole() === 'owner';
  const settings = context?.settings;
  const syncState = usePosRealtime();
  const [printerModalOpen, setPrinterModalOpen] = useState(false);

  const [tab, setTab] = useState<BillingTab>('create');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    searchParams.get('orderId')
  );
  const [billScope, setBillScope] = useState<BillScope>('combined');
  const [splitMode, setSplitMode] = useState(false);
  const [selectedItemIds, setSelectedItemIds] = useState<Record<string, boolean>>({});
  const [discountInput, setDiscountInput] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [billIdempotencyKey, setBillIdempotencyKey] = useState<string>(() => crypto.randomUUID());

  // Quick walk-in counter builder
  const [walkInMode, setWalkInMode] = useState(false);
  const [walkInStaged, setWalkInStaged] = useState<Record<string, number>>({});

  // Payment modal
  const [payInvoice, setPayInvoice] = useState<Invoice | null>(null);
  const [payMethod, setPayMethod] = useState<PaymentMethod | 'baki'>('cash');
  const [payAmount, setPayAmount] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payIdempotencyKey, setPayIdempotencyKey] = useState<string>(() => crypto.randomUUID());

  // Receipt preview & Cancel/Refund modal
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [previewMode, setPreviewMode] = useState<'preview' | 'reprint'>('preview');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'paid' | 'pending' | 'cancelled'>('all');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  useEffect(() => {
    const paramId = searchParams.get('orderId');
    if (paramId) {
      setSelectedOrderId(paramId);
      setWalkInMode(false);
      setTab('create');
    }
  }, [searchParams]);

  const billableQuery = useQuery({
    queryKey: ['billing-orders', businessId],
    queryFn: () => fetchBillableOrders(businessId!),
    enabled: Boolean(businessId),
  });

  const invoicesQuery = useQuery({
    queryKey: ['invoices', businessId],
    queryFn: () => fetchInvoices(businessId!),
    enabled: Boolean(businessId),
  });

  const menuQuery = useQuery({
    queryKey: ['menu-catalog', businessId],
    queryFn: () => fetchOrderMenuCatalog(businessId!),
    enabled: Boolean(businessId),
    staleTime: 60_000,
  });

  const orders = useMemo(() => billableQuery.data?.orders ?? [], [billableQuery.data]);
  const billedItemIds = useMemo(
    () => billableQuery.data?.billedOrderItemIds ?? new Set<string>(),
    [billableQuery.data]
  );
  const invoices = useMemo(() => invoicesQuery.data ?? [], [invoicesQuery.data]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedOrderId) ?? null,
    [orders, selectedOrderId]
  );

  // Unbilled items on selected order
  const unbilledItems = useMemo(() => {
    if (!selectedOrder) return [];
    return (selectedOrder.order_items ?? []).filter((it) => !billedItemIds.has(it.id));
  }, [selectedOrder, billedItemIds]);

  const scopedItems = useMemo(() => {
    return unbilledItems.filter((it) => {
      if (billScope !== 'combined' && it.billing_category !== billScope) return false;
      if (splitMode && !selectedItemIds[it.id]) return false;
      return true;
    });
  }, [unbilledItems, billScope, splitMode, selectedItemIds]);

  const gstEnabled = settings?.gst_enabled ?? true;
  const discountEnabled = settings?.discount_enabled ?? true;
  const bakiEnabled = settings?.baki_enabled ?? true;

  const previewTotals = useMemo(() => {
    const sub = scopedItems.reduce((s, it) => s + Number(it.line_subtotal), 0);
    const tax = gstEnabled ? scopedItems.reduce((s, it) => s + Number(it.line_tax), 0) : 0;
    const gross = gstEnabled ? scopedItems.reduce((s, it) => s + Number(it.line_total), 0) : sub;
    const disc = discountEnabled ? Math.max(0, Number(discountInput) || 0) : 0;
    const svcPct = Math.max(0, Number(settings?.service_charge_percent ?? 0));
    const serviceCharge = svcPct > 0 ? Math.round(Math.max(0, sub - disc) * (svcPct / 100) * 100) / 100 : 0;
    const finalTotal = Math.max(0, gross - disc + serviceCharge);
    return { sub, tax, gross, disc, serviceCharge, finalTotal };
  }, [scopedItems, discountInput, gstEnabled, discountEnabled, settings?.service_charge_percent]);

  const pendingInvoices = useMemo(
    () => invoices.filter((inv) => inv.status === 'issued' || inv.status === 'partially_paid'),
    [invoices]
  );

  const filteredHistory = useMemo(() => {
    return invoices.filter((inv) => {
      if (historyFilter === 'paid') return inv.status === 'paid';
      if (historyFilter === 'pending')
        return inv.status === 'issued' || inv.status === 'partially_paid';
      if (historyFilter === 'cancelled')
        return inv.status === 'cancelled' || inv.status === 'refunded';
      return true;
    });
  }, [invoices, historyFilter]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['billing-orders', businessId] });
    queryClient.invalidateQueries({ queryKey: ['invoices', businessId] });
    queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
    queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
  };

  const openPaymentModal = (inv: Invoice) => {
    setPayInvoice(inv);
    setPayMethod('cash');
    setPayAmount(String(Number(inv.balance_amount).toFixed(2)));
    setPayRef('');
    setPayIdempotencyKey(crypto.randomUUID());
  };

  const generateMutation = useMutation({
    mutationFn: generateInvoiceFromOrder,
    onSuccess: (created) => {
      invalidateAll();
      setBillIdempotencyKey(crypto.randomUUID());
      setDiscountInput('');
      setDiscountReason('');
      setSelectedItemIds({});
      setSplitMode(false);
      setFeedback({ type: 'ok', msg: `Generated invoice ${created.invoice_number}.` });
      // Load full invoice and open payment immediately
      setTab('pending');
      openPaymentModal({
        ...created,
        balance_amount: Number(created.total_amount) - Number(created.paid_amount),
      });
    },
    onError: (e) => {
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to generate bill' });
    },
  });

  const walkInBillMutation = useMutation({
    mutationFn: async () => {
      const inputs = stagedMapToInputs(walkInStaged);
      if (!businessId || inputs.length === 0) throw new Error('Select at least one item');
      const ord = await createCounterOrder({
        businessId,
        orderType: 'takeaway',
        items: inputs,
        notes: 'Quick Walk-in POS Bill',
        idempotencyKey: `walkin-ord-${billIdempotencyKey}`,
      });
      return generateInvoiceFromOrder({
        businessId,
        orderId: ord.id,
        billScope,
        discountAmount: discountEnabled ? Number(discountInput) || 0 : 0,
        discountReason: discountEnabled ? discountReason : undefined,
        customerName,
        customerPhone,
        idempotencyKey: billIdempotencyKey,
      });
    },
    onSuccess: (created) => {
      invalidateAll();
      setWalkInStaged({});
      setWalkInMode(false);
      setBillIdempotencyKey(crypto.randomUUID());
      setDiscountInput('');
      setDiscountReason('');
      setFeedback({ type: 'ok', msg: `Quick bill ${created.invoice_number} created.` });
      setTab('pending');
      openPaymentModal({
        ...created,
        balance_amount: Number(created.total_amount) - Number(created.paid_amount),
      });
    },
    onError: (e) => {
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Quick bill failed' });
    },
  });

  const paymentMutation = useMutation({
    mutationFn: recordInvoicePayment,
    onSuccess: async (res) => {
      invalidateAll();
      setPayIdempotencyKey(crypto.randomUUID());
      setPayInvoice(null);
      setFeedback({
        type: 'ok',
        msg: res.deduplicated
          ? 'Duplicate submission safely prevented — existing payment retained.'
          : `Payment recorded for ${res.invoice.invoice_number}.`,
      });
      // Fetch hydrated invoice and open thermal receipt preview directly
      const fresh = await fetchInvoices(businessId!);
      const hydrated = fresh.find((i) => i.id === res.invoice.id);
      if (hydrated) {
        openPreview(hydrated, (hydrated.print_count ?? 0) > 0 ? 'reprint' : 'preview');
      }
    },
    onError: (e) => {
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Payment failed' });
    },
  });

  const bakiMutation = useMutation({
    mutationFn: markInvoiceAsBaki,
    onSuccess: (_, vars) => {
      invalidateAll();
      const invNo = payInvoice?.invoice_number ?? '';
      setPayInvoice(null);
      setPayRef('');
      setSelectedOrderId(null);
      setSearchParams({});
      setTab('pending');
      setFeedback({
        type: 'ok',
        msg: `${invNo || vars.invoiceId} marked as Baki (bill payment pending).`,
      });
    },
    onError: (e) => {
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to mark Baki' });
    },
  });

  const cancelRefundMutation = useMutation({
    mutationFn: cancelOrRefundInvoice,
    onSuccess: (inv) => {
      invalidateAll();
      setFeedback({
        type: 'ok',
        msg: `Invoice ${inv.invoice_number} marked as ${inv.status}. Logged in audit history.`,
      });
    },
    onError: (e) => {
      setFeedback({
        type: 'err',
        msg: e instanceof Error ? e.message : 'Cancel/Refund authorization failed',
      });
    },
  });

  const deleteBillMutation = useMutation({
    mutationFn: ownerDeleteInvoice,
    onSuccess: () => {
      invalidateAll();
      setFeedback({
        type: 'ok',
        msg: 'Bill deleted by Owner and recorded in audit log.',
      });
    },
    onError: (e) => {
      setFeedback({
        type: 'err',
        msg: e instanceof Error ? e.message : 'Failed to delete bill',
      });
    },
  });

  const handleOwnerDeleteBill = (inv: Invoice) => {
    if (!businessId || !isOwner) return;
    if (
      !window.confirm(
        `Delete bill ${inv.invoice_number} (${formatINR(inv.total_amount)})? Stock deductions (if any) will be reversed and logged.`
      )
    ) {
      return;
    }
    deleteBillMutation.mutate({
      businessId,
      invoiceId: inv.id,
      reason: 'Deleted by Owner from POS Billing',
    });
  };

  const handleDirectPrint = async (inv: Invoice, asReprint?: boolean) => {
    setFeedback(null);
    const width: 58 | 80 = inv.business_snapshot?.paper_width_mm === 58 ? 58 : 80;
    const isReprint = asReprint ?? (inv.print_count ?? 0) > 0;
    try {
      const res = await executeDirectBillPrint({
        invoice: inv,
        paperWidthMm: width,
        isReprint,
        useBluetoothIfAvailable: isNativeBluetoothSupported(),
        onPrinted: (updated) => {
          invalidateAll();
          if (updated && previewInvoice?.id === updated.id) {
            setPreviewInvoice((prev) => (prev ? { ...prev, ...updated } : prev));
          }
        },
      });
      setFeedback({
        type: 'ok',
        msg:
          res.mode === 'bluetooth'
            ? `${isReprint ? 'Reprint' : 'Receipt'} sent to Bluetooth thermal printer for ${inv.invoice_number}.`
            : `${isReprint ? 'Reprint' : 'Print'} dialog opened for ${inv.invoice_number}.`,
      });
    } catch (e) {
      setFeedback({
        type: 'err',
        msg: e instanceof Error ? e.message : 'Unable to print bill',
      });
    }
  };

  const handleDownloadBillPdf = async (inv: Invoice) => {
    setFeedback(null);
    const width: 58 | 80 = inv.business_snapshot?.paper_width_mm === 58 ? 58 : 80;
    try {
      await downloadThermalReceiptPdf(inv, width, {
        isReprint: (inv.print_count ?? 0) > 0,
      });
      setFeedback({
        type: 'ok',
        msg: `Downloaded ${width}mm PDF for bill ${inv.invoice_number}.`,
      });
    } catch (e) {
      setFeedback({
        type: 'err',
        msg: e instanceof Error ? e.message : 'Unable to export bill PDF',
      });
    }
  };

  const openPreview = (inv: Invoice, mode: 'preview' | 'reprint' = 'preview') => {
    setPreviewMode(mode);
    setPreviewInvoice(inv);
  };

  const walkInStagedCount = useMemo(
    () => Object.values(walkInStaged).reduce((s, q) => s + q, 0),
    [walkInStaged]
  );

  const walkInEstTotal = useMemo(() => {
    const map = new Map((menuQuery.data?.items ?? []).map((m) => [m.id, m]));
    return Object.entries(walkInStaged).reduce((s, [id, qty]) => {
      const m = map.get(id);
      if (!m || qty <= 0) return s;
      const lineSub = m.selling_price * qty;
      const tax = !gstEnabled || settings?.prices_include_tax ? 0 : lineSub * (m.tax_percent / 100);
      return s + lineSub + tax;
    }, 0);
  }, [menuQuery.data?.items, gstEnabled, settings?.prices_include_tax, walkInStaged]);

  return (
    <>
      {isMobile ? (
        <MobileBillingView
          isOnline={isOnline}
          tab={tab}
          setTab={setTab}
          orders={orders}
          billedItemIds={billedItemIds}
          selectedOrder={selectedOrder}
          onSelectOrder={(orderId) => {
            setSelectedOrderId(orderId);
            setWalkInMode(false);
            setSelectedItemIds({});
            setSplitMode(false);
            setBillIdempotencyKey(crypto.randomUUID());
          }}
          walkInMode={walkInMode}
          onToggleWalkIn={(enabled) => {
            setWalkInMode(enabled);
            setSelectedOrderId(null);
            setSearchParams({});
          }}
          walkInStaged={walkInStaged}
          onChangeWalkInQty={(id, qty) =>
            setWalkInStaged((prev) => ({ ...prev, [id]: qty }))
          }
          walkInStagedCount={walkInStagedCount}
          walkInEstTotal={walkInEstTotal}
          categories={menuQuery.data?.categories ?? []}
          menuItems={menuQuery.data?.items ?? []}
          billScope={billScope}
          setBillScope={setBillScope}
          unbilledItems={unbilledItems}
          scopedItems={scopedItems}
          previewTotals={previewTotals}
          canDiscount={discountEnabled && hasPermission('billing.apply_discount')}
          discountInput={discountInput}
          setDiscountInput={setDiscountInput}
          customerName={customerName}
          setCustomerName={setCustomerName}
          customerPhone={customerPhone}
          setCustomerPhone={setCustomerPhone}
          canGenerate={hasPermission('billing.generate')}
          isGenerating={generateMutation.isPending || walkInBillMutation.isPending}
          onGenerateOrderBill={() => {
            if (!selectedOrder) return;
            generateMutation.mutate({
              businessId: businessId!,
              orderId: selectedOrder.id,
              billScope,
              discountAmount: discountEnabled ? Number(discountInput) || 0 : 0,
              discountReason: discountEnabled ? discountReason : undefined,
              customerName,
              customerPhone,
              orderItemIds: null,
              idempotencyKey: billIdempotencyKey,
            });
          }}
          onGenerateWalkInBill={() => walkInBillMutation.mutate()}
          pendingInvoices={pendingInvoices}
          allInvoices={invoices}
          canAcceptPayment={hasPermission('billing.accept_payment')}
          canReprint={hasPermission('billing.reprint')}
          isOwner={isOwner}
          onOpenPayment={openPaymentModal}
          onPreviewReceipt={(inv) => openPreview(inv, 'preview')}
          onPrintBill={(inv) => handleDirectPrint(inv, false)}
          onReprintBill={(inv) => handleDirectPrint(inv, true)}
          onDownloadPdf={handleDownloadBillPdf}
          onDeleteBill={handleOwnerDeleteBill}
          onOpenPrinterSetup={() => setPrinterModalOpen(true)}
          feedback={feedback}
        />
      ) : (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight">POS Billing</h2>
            <Badge variant={syncState === 'live' ? 'success' : 'warning'} className="gap-1 text-[11px]">
              <Radio className="h-3 w-3" />
              {syncState === 'live' ? 'Live' : syncState}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Separate Food &amp; Liquor billing, combined bills, split bills, payments, and 58mm/80mm receipts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setPrinterModalOpen(true)}
          >
            <Bluetooth className="h-4 w-4" />
            Printer Setup
          </Button>
          <div className="inline-flex rounded-xl border bg-card p-1">
          {(
            [
              { id: 'create', label: 'New Bill' },
              { id: 'pending', label: `Pending (${pendingInvoices.length})` },
              { id: 'history', label: 'All Bills' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors',
                tab === t.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t.label}
            </button>
            ))}
          </div>
        </div>
      </div>

      {!isOnline && (
        <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50/80 p-3 text-xs font-medium text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
          <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <span>
            Offline Detected: Generating final invoices and recording payments are paused while offline to prevent duplicate billing or unverified charges. Use Tables or Orders to queue local drafts.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={cn(
            'rounded-xl border px-4 py-2.5 text-sm font-medium',
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          )}
        >
          {feedback.msg}
        </div>
      )}

      {/* TAB 1: GENERATE BILL */}
      {tab === 'create' && (
        <div className="grid gap-4 lg:grid-cols-12">
          {/* Left: Select Active Order or Quick Walk-In */}
          <Card className="lg:col-span-5">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">Select Order to Bill</CardTitle>
                <Button
                  type="button"
                  size="sm"
                  variant={walkInMode ? 'default' : 'outline'}
                  onClick={() => {
                    setWalkInMode((v) => !v);
                    setSelectedOrderId(null);
                    setSearchParams({});
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Quick Walk-In
                </Button>
              </div>
              <CardDescription>
                Choose an open Table / Takeaway order or create an instant Walk-In bill.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {walkInMode ? (
                <MenuItemPicker
                  categories={menuQuery.data?.categories ?? []}
                  items={menuQuery.data?.items ?? []}
                  stagedItems={walkInStaged}
                  singleColumn
                  onChangeQuantity={(id, qty) =>
                    setWalkInStaged((prev) => ({ ...prev, [id]: qty }))
                  }
                />
              ) : orders.length === 0 ? (
                <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                  No open orders awaiting billing. Tap &ldquo;Quick Walk-In&rdquo; or open a table.
                </div>
              ) : (
                <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {orders.map((ord) => {
                    const unbilledCount = (ord.order_items ?? []).filter(
                      (i) => !billedItemIds.has(i.id)
                    ).length;
                    const active = selectedOrderId === ord.id;
                    return (
                      <button
                        key={ord.id}
                        type="button"
                        onClick={() => {
                          setSelectedOrderId(ord.id);
                          setWalkInMode(false);
                          setSelectedItemIds({});
                          setSplitMode(false);
                          setBillIdempotencyKey(crypto.randomUUID());
                        }}
                        className={cn(
                          'flex w-full items-center justify-between rounded-xl border p-3 text-left transition-colors',
                          active
                            ? 'border-primary bg-primary/5 ring-1 ring-primary'
                            : 'bg-card hover:bg-secondary/50'
                        )}
                      >
                        <div>
                          <p className="font-semibold">
                            {ord.table ? `${ord.table.table_name}` : ord.order_type.toUpperCase()} •{' '}
                            <span className="text-xs font-normal text-muted-foreground">
                              {ord.order_number}
                            </span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {unbilledCount} unbilled item(s) • {formatDateTime(ord.opened_at)}
                          </p>
                        </div>
                        <span className="text-base font-bold tabular-nums">
                          {formatINR(ord.total_amount)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Right: Billing Workspace */}
          <Card className="lg:col-span-7">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ReceiptText className="h-5 w-5 text-primary" />
                {walkInMode
                  ? 'Quick Walk-In Bill Summary'
                  : selectedOrder
                    ? `Billing: ${selectedOrder.table ? selectedOrder.table.table_name : selectedOrder.order_number}`
                    : 'Bill Summary'}
              </CardTitle>
              <CardDescription>
                Choose Food-only, Liquor-only, or Combined billing. Menu prices are locked at order time.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {!walkInMode && !selectedOrder ? (
                <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                  Select an order on the left to review items, apply taxes/discounts, and generate an invoice.
                </div>
              ) : (
                <>
                  {/* Bill Scope Selector */}
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'combined', label: 'Combined', icon: ReceiptText },
                        { id: 'food', label: 'Food Only', icon: Utensils },
                        { id: 'liquor', label: 'Bar / Liquor', icon: Wine },
                      ] as const
                    ).map((sc) => {
                      const Icon = sc.icon;
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setBillScope(sc.id)}
                          className={cn(
                            'flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors',
                            billScope === sc.id
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'bg-card hover:bg-secondary'
                          )}
                        >
                          <Icon className="h-4 w-4" />
                          {sc.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Unbilled Items List (with optional Split Bill checkboxes) */}
                  {!walkInMode && selectedOrder && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted-foreground">
                          Billable Items ({scopedItems.length})
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant={splitMode ? 'secondary' : 'outline'}
                          onClick={() => {
                            const next = !splitMode;
                            setSplitMode(next);
                            if (next) {
                              const allChecked: Record<string, boolean> = {};
                              unbilledItems.forEach((it) => {
                                allChecked[it.id] = true;
                              });
                              setSelectedItemIds(allChecked);
                            }
                          }}
                        >
                          <Split className="h-3.5 w-3.5" />
                          {splitMode ? 'Split Mode On' : 'Split Bill'}
                        </Button>
                      </div>

                      <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                        {unbilledItems
                          .filter(
                            (it) => billScope === 'combined' || it.billing_category === billScope
                          )
                          .map((it) => (
                            <label
                              key={it.id}
                              className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-sm"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {splitMode && (
                                  <input
                                    type="checkbox"
                                    checked={Boolean(selectedItemIds[it.id])}
                                    onChange={(e) =>
                                      setSelectedItemIds((prev) => ({
                                        ...prev,
                                        [it.id]: e.target.checked,
                                      }))
                                    }
                                    className="h-4 w-4 rounded border-input accent-primary"
                                  />
                                )}
                                <div className="min-w-0">
                                  <p className="truncate font-medium">{it.item_name_snapshot}</p>
                                  <p className="text-xs text-muted-foreground tabular-nums">
                                    {it.quantity} × {formatINR(it.unit_price)} (Tax {it.tax_percent}%)
                                  </p>
                                </div>
                              </div>
                              <span className="font-semibold tabular-nums">
                                {formatINR(it.line_total)}
                              </span>
                            </label>
                          ))}
                      </div>
                    </div>
                  )}

                  {/* Optional Discount + Optional Guest Info */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label>Guest Name (Optional)</Label>
                      <Input
                        placeholder="Walk-in Guest"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label>Guest Phone (Optional)</Label>
                      <Input
                        placeholder="10-digit mobile"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                      />
                    </div>
                  </div>

                  {discountEnabled && hasPermission('billing.apply_discount') && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label>Discount (₹)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="0.00"
                          value={discountInput}
                          onChange={(e) => setDiscountInput(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Discount Reason</Label>
                        <Input
                          placeholder="Regular guest / Promo"
                          value={discountReason}
                          onChange={(e) => setDiscountReason(e.target.value)}
                        />
                      </div>
                    </div>
                  )}

                  {/* Large Clear Final Payable Box */}
                  <div className="rounded-2xl border bg-secondary/40 p-4 space-y-1.5">
                    {!walkInMode ? (
                      <>
                        <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                          <span>Subtotal</span>
                          <span>{formatINR(previewTotals.sub)}</span>
                        </div>
                        {gstEnabled && (
                          <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                            <span>Tax (CGST + SGST)</span>
                            <span>{formatINR(previewTotals.tax)}</span>
                          </div>
                        )}
                        {previewTotals.disc > 0 && (
                          <div className="flex justify-between text-xs text-destructive tabular-nums">
                            <span>Discount</span>
                            <span>-{formatINR(previewTotals.disc)}</span>
                          </div>
                        )}
                        {previewTotals.serviceCharge > 0 && (
                          <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                            <span>
                              Service Charge ({Number(settings?.service_charge_percent ?? 0)}%)
                            </span>
                            <span>{formatINR(previewTotals.serviceCharge)}</span>
                          </div>
                        )}
                      </>
                    ) : null}

                    <div className="flex items-baseline justify-between border-t pt-2">
                      <span className="text-sm font-semibold">Final Payable</span>
                      <span className="text-2xl font-bold text-primary tabular-nums">
                        {walkInMode
                          ? formatINR(
                              Math.max(
                                0,
                                walkInEstTotal - (discountEnabled ? Number(discountInput) || 0 : 0)
                              )
                            )
                          : formatINR(previewTotals.finalTotal)}
                      </span>
                    </div>
                  </div>

                  <Button
                    type="button"
                    size="touch"
                    className="w-full"
                    disabled={
                      !isOnline ||
                      !hasPermission('billing.generate') ||
                      generateMutation.isPending ||
                      walkInBillMutation.isPending ||
                      (walkInMode ? walkInStagedCount === 0 : scopedItems.length === 0)
                    }
                    onClick={() => {
                      if (walkInMode) {
                        walkInBillMutation.mutate();
                      } else if (selectedOrder) {
                        generateMutation.mutate({
                          businessId: businessId!,
                          orderId: selectedOrder.id,
                          billScope,
                          discountAmount: discountEnabled ? Number(discountInput) || 0 : 0,
                          discountReason: discountEnabled ? discountReason : undefined,
                          customerName,
                          customerPhone,
                          orderItemIds: splitMode ? scopedItems.map((i) => i.id) : null,
                          idempotencyKey: billIdempotencyKey,
                        });
                      }
                    }}
                  >
                    <CheckCircle2 className="h-5 w-5" />
                    {generateMutation.isPending || walkInBillMutation.isPending
                      ? 'Generating Invoice...'
                      : 'Generate Invoice & Proceed to Payment'}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 2: PENDING PAYMENTS */}
      {tab === 'pending' && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pendingInvoices.length === 0 ? (
            <Card className="sm:col-span-2 lg:col-span-3">
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                No pending or partially paid bills right now.
              </CardContent>
            </Card>
          ) : (
            pendingInvoices.map((inv) => (
              <Card key={inv.id} className="flex flex-col justify-between border-amber-300 dark:border-amber-800">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <CardTitle className="truncate text-base">{inv.invoice_number}</CardTitle>
                      <CardDescription className="truncate">
                        {inv.table_number_snapshot
                          ? `Table ${inv.table_number_snapshot}`
                          : inv.order?.order_number ?? 'Counter'}
                      </CardDescription>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {inv.is_baki && (
                        <Badge variant="warning" className="uppercase">
                          Baki
                        </Badge>
                      )}
                      <Badge variant="warning" className="uppercase">
                        {inv.status.replace('_', ' ')}
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1 text-xs text-muted-foreground tabular-nums">
                    <div className="flex justify-between">
                      <span>Bill Total</span>
                      <span className="font-semibold text-foreground">
                        {formatINR(inv.total_amount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Paid</span>
                      <span>{formatINR(inv.paid_amount)}</span>
                    </div>
                    <div className="flex justify-between text-sm font-bold text-amber-700 dark:text-amber-400">
                      <span>Balance Due</span>
                      <span>{formatINR(inv.balance_amount)}</span>
                    </div>
                  </div>

                  <div className="space-y-2 border-t pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() => openPreview(inv, 'preview')}
                      >
                        <Eye className="h-4 w-4" />
                        Preview
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() => handleDownloadBillPdf(inv)}
                      >
                        <FileDown className="h-4 w-4" />
                        PDF
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1"
                        onClick={() => handleDirectPrint(inv)}
                      >
                        <Printer className="h-4 w-4" />
                        {(inv.print_count ?? 0) > 0 ? 'Reprint' : 'Print'}
                      </Button>
                      {isOwner && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="shrink-0 px-2 text-destructive"
                          disabled={deleteBillMutation.isPending}
                          onClick={() => handleOwnerDeleteBill(inv)}
                          title="Delete Bill (Owner only)"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                    {hasPermission('billing.accept_payment') && (
                      <Button
                        size="sm"
                        className="w-full"
                        onClick={() => openPaymentModal(inv)}
                      >
                        Accept Payment
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {/* TAB 3: INVOICE HISTORY */}
      {tab === 'history' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'All Bills' },
                { id: 'paid', label: 'Paid' },
                { id: 'pending', label: 'Unpaid / Partial' },
                { id: 'cancelled', label: 'Cancelled / Refunded' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setHistoryFilter(f.id)}
                className={cn(
                  'rounded-full border px-3 py-1.5 text-xs font-medium',
                  historyFilter === f.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-card text-muted-foreground'
                )}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            {filteredHistory.map((inv) => (
              <Card key={inv.id}>
                <CardContent className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold">{inv.invoice_number}</span>
                      <Badge variant="outline" className="uppercase text-[10px]">
                        {inv.bill_scope}
                      </Badge>
                      <Badge
                        variant={
                          inv.status === 'paid'
                            ? 'success'
                            : inv.status === 'cancelled' || inv.status === 'refunded'
                              ? 'destructive'
                              : 'warning'
                        }
                        className="uppercase text-[10px]"
                      >
                        {inv.status.replace('_', ' ')}
                      </Badge>
                      {inv.is_baki && !['paid', 'cancelled', 'refunded'].includes(inv.status) && (
                        <Badge variant="warning" className="uppercase text-[10px]">
                          Baki
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {inv.table_number_snapshot ? `Table ${inv.table_number_snapshot} • ` : ''}
                      {formatDateTime(inv.issued_at)}
                      {inv.customer?.full_name ? ` • ${inv.customer.full_name}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="mr-2 text-right tabular-nums">
                      <p className="text-base font-bold">{formatINR(inv.total_amount)}</p>
                      {inv.balance_amount > 0 && inv.status !== 'cancelled' && inv.status !== 'refunded' && (
                        <p className="text-xs text-amber-600">
                          Due: {formatINR(inv.balance_amount)}
                        </p>
                      )}
                    </div>

                    {inv.status !== 'cancelled' && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openPreview(inv, (inv.print_count ?? 0) > 0 ? 'reprint' : 'preview')}
                        >
                          <Eye className="h-4 w-4" />
                          Preview
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleDownloadBillPdf(inv)}
                        >
                          <FileDown className="h-4 w-4" />
                          PDF
                        </Button>
                        {hasPermission('billing.reprint') && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleDirectPrint(inv)}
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
                        )}
                      </>
                    )}

                    {hasPermission('billing.cancel_or_refund') &&
                      !['cancelled', 'refunded'].includes(inv.status) && (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={cancelRefundMutation.isPending}
                          onClick={() => {
                            const reason = window.prompt(
                              inv.paid_amount > 0
                                ? 'Authorized Refund Reason (required):'
                                : 'Authorized Cancellation Reason (required):'
                            );
                            if (!reason || !reason.trim()) return;
                            cancelRefundMutation.mutate({
                              businessId: businessId!,
                              invoiceId: inv.id,
                              reason: reason.trim(),
                            });
                          }}
                        >
                          <Ban className="h-4 w-4" />
                          {inv.paid_amount > 0 ? 'Refund' : 'Cancel'}
                        </Button>
                      )}

                    {isOwner && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive border-destructive/40"
                        disabled={deleteBillMutation.isPending}
                        onClick={() => handleOwnerDeleteBill(inv)}
                      >
                        <Trash2 className="h-4 w-4" />
                        Delete
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
      )}

      {/* ACCEPT PAYMENT MODAL */}
      <Dialog open={Boolean(payInvoice)} onOpenChange={(o) => !o && setPayInvoice(null)}>
        <DialogContent className="max-w-md" onClose={() => setPayInvoice(null)}>
          {payInvoice && (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>Collect Payment • {payInvoice.invoice_number}</DialogTitle>
                <DialogDescription>
                  Balance due: <strong className="tabular-nums">{formatINR(payInvoice.balance_amount)}</strong>
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'cash', label: 'Cash', icon: Banknote },
                    { id: 'upi', label: 'Online / UPI', icon: Smartphone },
                    { id: 'card', label: 'Card', icon: CreditCard },
                    { id: 'other', label: 'Other', icon: ReceiptText },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPayMethod(m.id)}
                      className={cn(
                        'flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors',
                        payMethod === m.id
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'bg-card hover:bg-secondary'
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      {m.label}
                    </button>
                  );
                })}

                {bakiEnabled && (
                  <button
                    type="button"
                    onClick={() => setPayMethod('baki')}
                    className={cn(
                      'col-span-2 flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-colors',
                      payMethod === 'baki'
                        ? 'border-amber-500 bg-amber-500 text-white shadow-sm'
                        : 'border-amber-300 bg-amber-50/70 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70'
                    )}
                  >
                    <Clock3 className="h-4 w-4" />
                    Baki (Bill Payment is Pending)
                  </button>
                )}
              </div>

              {payMethod === 'baki' ? (
                <>
                  <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    No payment collected right now. Invoice{' '}
                    <strong>{payInvoice.invoice_number}</strong> (
                    <strong className="tabular-nums">{formatINR(payInvoice.balance_amount)}</strong>)
                    will stay in <strong>Pending Payments</strong> as <strong>Baki</strong> until settled.
                  </div>

                  <div className="space-y-1">
                    <Label>Baki Note / Customer Remark (Optional)</Label>
                    <Input
                      placeholder="e.g. Will pay tomorrow / Regular khata"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                    />
                  </div>

                  <Button
                    type="button"
                    size="touch"
                    className="w-full bg-amber-600 text-white hover:bg-amber-700"
                    disabled={!isOnline || bakiMutation.isPending}
                    onClick={() =>
                      bakiMutation.mutate({
                        businessId: businessId!,
                        invoiceId: payInvoice.id,
                        notes: payRef,
                      })
                    }
                  >
                    {bakiMutation.isPending
                      ? 'Saving Baki...'
                      : `Confirm Baki (${formatINR(payInvoice.balance_amount)} Pending)`}
                  </Button>
                </>
              ) : (
                <>
                  <div className="space-y-1">
                    <Label>Payment Amount (₹) — Full or Partial</Label>
                    <Input
                      type="number"
                      step="0.01"
                      max={payInvoice.balance_amount}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      className="text-lg font-bold tabular-nums"
                    />
                  </div>

                  <div className="space-y-1">
                    <Label>Reference / UTR / Card Last 4 (Optional)</Label>
                    <Input
                      placeholder="e.g. UPI Ref 4321..."
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                    />
                  </div>

                  <Button
                    type="button"
                    size="touch"
                    className="w-full"
                    disabled={!isOnline || paymentMutation.isPending}
                    onClick={() =>
                      paymentMutation.mutate({
                        businessId: businessId!,
                        invoiceId: payInvoice.id,
                        paymentMethod: payMethod,
                        amount: Number(payAmount) || 0,
                        referenceNumber: payRef,
                        idempotencyKey: payIdempotencyKey,
                        closeTableIfPaid: true,
                      })
                    }
                  >
                    {paymentMutation.isPending
                      ? 'Processing...'
                      : `Confirm Payment (${formatINR(Number(payAmount) || 0)})`}
                  </Button>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* THERMAL RECEIPT PREVIEW */}
      <ReceiptPreviewModal
        open={Boolean(previewInvoice)}
        onOpenChange={(o) => !o && setPreviewInvoice(null)}
        invoice={previewInvoice}
        initialMode={previewMode}
        onPrinted={(updated) => {
          invalidateAll();
          if (updated && previewInvoice?.id === updated.id) {
            setPreviewInvoice((prev) => (prev ? { ...prev, ...updated } : prev));
          }
        }}
      />

      {/* BLUETOOTH THERMAL PRINTER SETUP */}
      <PrinterSettingsModal
        open={printerModalOpen}
        onOpenChange={setPrinterModalOpen}
      />
    </>
  );
}
