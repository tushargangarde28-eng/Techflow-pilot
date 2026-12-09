import { requireSupabase } from '@/supabase/client';
import type { BillScope, Invoice, Order, PaymentMethod } from '@/types/pos';

export async function fetchBillableOrders(businessId: string): Promise<{
  orders: Order[];
  billedOrderItemIds: Set<string>;
}> {
  const sb = requireSupabase();

  const [ordersRes, billedItemsRes] = await Promise.all([
    sb
      .from('orders')
      .select(
        '*, table:restaurant_tables(id, table_number, table_name, section), waiter:profiles!orders_assigned_waiter_id_fkey(id, full_name), order_items(*)'
      )
      .eq('business_id', businessId)
      .in('status', ['new', 'in_progress', 'ready'])
      .is('deleted_at', null)
      .order('opened_at', { ascending: false }),
    sb
      .from('invoice_items')
      .select('order_item_id, invoice:invoices!inner(status, deleted_at)')
      .eq('business_id', businessId)
      .not('order_item_id', 'is', null)
      .is('invoice.deleted_at', null)
      .not('invoice.status', 'in', '("cancelled","refunded")'),
  ]);

  if (ordersRes.error) throw ordersRes.error;
  if (billedItemsRes.error) throw billedItemsRes.error;

  const billedOrderItemIds = new Set<string>();
  for (const row of billedItemsRes.data ?? []) {
    if (row.order_item_id) billedOrderItemIds.add(row.order_item_id as string);
  }

  const orders = ((ordersRes.data ?? []) as Order[]).map((o) => ({
    ...o,
    order_items: (o.order_items ?? []).filter((it) => !it.is_cancelled),
  }));

  return { orders, billedOrderItemIds };
}

async function fetchBusinessOwners(businessId: string): Promise<{
  ownerIds: Set<string>;
  ownerNames: Set<string>;
}> {
  const sb = requireSupabase();
  const { data } = await sb
    .from('business_members')
    .select('user_id, profile:profiles(full_name)')
    .eq('business_id', businessId)
    .eq('role', 'owner')
    .eq('is_active', true);

  const ownerIds = new Set<string>();
  const ownerNames = new Set<string>();
  for (const row of (data ?? []) as Array<{
    user_id: string;
    profile?: { full_name?: string | null } | Array<{ full_name?: string | null }> | null;
  }>) {
    if (row.user_id) ownerIds.add(row.user_id);
    const prof = Array.isArray(row.profile) ? row.profile[0] : row.profile;
    const name = prof?.full_name?.trim().toLowerCase();
    if (name) ownerNames.add(name);
  }
  return { ownerIds, ownerNames };
}

export async function annotateInvoicesOwnerWaiter(
  businessId: string,
  invoices: Invoice[]
): Promise<Invoice[]> {
  if (invoices.length === 0) return invoices;
  try {
    const { ownerIds, ownerNames } = await fetchBusinessOwners(businessId);
    return invoices.map((inv) => {
      const waiterName = (inv.waiter_name_snapshot || inv.order?.waiter?.full_name || '')
        .trim()
        .toLowerCase();
      const bizOwnerName = (inv.business_snapshot?.owner_name ?? '').trim().toLowerCase();
      const hideWaiter =
        Boolean(inv.hide_waiter) ||
        ownerIds.has(inv.issued_by) ||
        (inv.order?.assigned_waiter_id ? ownerIds.has(inv.order.assigned_waiter_id) : false) ||
        (Boolean(waiterName) && (ownerNames.has(waiterName) || waiterName === bizOwnerName));
      return hideWaiter ? { ...inv, hide_waiter: true } : inv;
    });
  } catch {
    return invoices;
  }
}

export async function fetchInvoices(businessId: string): Promise<Invoice[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('invoices')
    .select(
      '*, invoice_items(*), payment_allocations(allocated_amount, payment:payments(payment_method, reference_number, paid_at, is_refund)), customer:customers(id, full_name, phone), order:orders(*, waiter:profiles!orders_assigned_waiter_id_fkey(id, full_name))'
    )
    .eq('business_id', businessId)
    .is('deleted_at', null)
    .order('issued_at', { ascending: false })
    .limit(120);

  if (error) throw error;
  return annotateInvoicesOwnerWaiter(businessId, (data ?? []) as Invoice[]);
}

export async function fetchInvoiceById(
  businessId: string,
  invoiceId: string
): Promise<Invoice | null> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('invoices')
    .select(
      '*, invoice_items(*), payment_allocations(allocated_amount, payment:payments(payment_method, reference_number, paid_at, is_refund)), customer:customers(id, full_name, phone), order:orders(*, waiter:profiles!orders_assigned_waiter_id_fkey(id, full_name))'
    )
    .eq('business_id', businessId)
    .eq('id', invoiceId)
    .is('deleted_at', null)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  const [annotated] = await annotateInvoicesOwnerWaiter(businessId, [data as Invoice]);
  return annotated ?? null;
}

export async function recordInvoicePrint(params: {
  businessId: string;
  invoiceId: string;
}): Promise<Invoice | null> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('record_invoice_print', {
    p_business_id: params.businessId,
    p_invoice_id: params.invoiceId,
  });
  if (error) throw error;
  if (!data) return null;
  const [annotated] = await annotateInvoicesOwnerWaiter(params.businessId, [data as Invoice]);
  return annotated ?? null;
}

export async function generateInvoiceFromOrder(params: {
  businessId: string;
  orderId: string;
  billScope: BillScope;
  discountAmount?: number;
  discountReason?: string;
  customerName?: string;
  customerPhone?: string;
  orderItemIds?: string[] | null;
  idempotencyKey: string;
  isBaki?: boolean;
}): Promise<Invoice> {
  const sb = requireSupabase();
  const basePayload = {
    p_business_id: params.businessId,
    p_order_id: params.orderId,
    p_bill_scope: params.billScope,
    p_discount_amount: params.discountAmount ?? 0,
    p_discount_reason: params.discountReason ?? null,
    p_customer_name: params.customerName ?? null,
    p_customer_phone: params.customerPhone ?? null,
    p_order_item_ids: params.orderItemIds ?? null,
    p_idempotency_key: params.idempotencyKey,
  };

  if (params.isBaki) {
    const { data, error } = await sb.rpc('generate_invoice_from_order', {
      ...basePayload,
      p_is_baki: true,
    });
    if (!error) return data as Invoice;
    const msg = error.message?.toLowerCase() ?? '';
    const isMissingSignature =
      error.code === 'PGRST202' || msg.includes('could not find the function');
    if (!isMissingSignature) throw error;
    // Graceful fallback if migration 0023 has not yet been applied
    const fallback = await sb.rpc('generate_invoice_from_order', basePayload);
    if (fallback.error) throw fallback.error;
    return { ...(fallback.data as Invoice), is_baki: true };
  }

  const { data, error } = await sb.rpc('generate_invoice_from_order', basePayload);
  if (error) throw error;
  return data as Invoice;
}

export async function recordInvoicePayment(params: {
  businessId: string;
  invoiceId: string;
  paymentMethod: PaymentMethod;
  amount: number;
  referenceNumber?: string;
  notes?: string;
  idempotencyKey: string;
  closeTableIfPaid?: boolean;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('record_invoice_payment', {
    p_business_id: params.businessId,
    p_invoice_id: params.invoiceId,
    p_payment_method: params.paymentMethod,
    p_amount: params.amount,
    p_reference_number: params.referenceNumber ?? null,
    p_notes: params.notes ?? null,
    p_idempotency_key: params.idempotencyKey,
    p_close_table_if_paid: params.closeTableIfPaid ?? true,
  });
  if (error) throw error;
  return data as { invoice: Invoice; deduplicated: boolean };
}

export async function markInvoiceAsBaki(params: {
  businessId: string;
  invoiceId: string;
  notes?: string;
}): Promise<Invoice | null> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('mark_invoice_as_baki', {
    p_business_id: params.businessId,
    p_invoice_id: params.invoiceId,
    p_notes: params.notes ?? null,
  });
  if (!error) return data as Invoice;
  const msg = error.message?.toLowerCase() ?? '';
  if (error.code === 'PGRST202' || msg.includes('could not find the function')) {
    // Graceful fallback if migration 0023 has not yet been applied
    return null;
  }
  throw error;
}

export async function cancelOrRefundInvoice(params: {
  businessId: string;
  invoiceId: string;
  reason: string;
  refundMethod?: PaymentMethod;
}): Promise<Invoice> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('cancel_or_refund_invoice', {
    p_business_id: params.businessId,
    p_invoice_id: params.invoiceId,
    p_reason: params.reason,
    p_refund_method: params.refundMethod ?? 'cash',
  });
  if (error) throw error;
  return data as Invoice;
}

export async function ownerDeleteInvoice(params: {
  businessId: string;
  invoiceId: string;
  reason?: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_delete_invoice', {
    p_business_id: params.businessId,
    p_invoice_id: params.invoiceId,
    p_reason: params.reason ?? null,
  });
  if (error) throw error;
  return Boolean(data);
}
