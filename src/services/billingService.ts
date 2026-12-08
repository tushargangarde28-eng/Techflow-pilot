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
  return (data ?? []) as Invoice[];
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
  return (data as Invoice | null) ?? null;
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
  return (data as Invoice | null) ?? null;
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
}): Promise<Invoice> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('generate_invoice_from_order', {
    p_business_id: params.businessId,
    p_order_id: params.orderId,
    p_bill_scope: params.billScope,
    p_discount_amount: params.discountAmount ?? 0,
    p_discount_reason: params.discountReason ?? null,
    p_customer_name: params.customerName ?? null,
    p_customer_phone: params.customerPhone ?? null,
    p_order_item_ids: params.orderItemIds ?? null,
    p_idempotency_key: params.idempotencyKey,
  });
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
