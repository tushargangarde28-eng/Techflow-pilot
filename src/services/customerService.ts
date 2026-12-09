import { requireSupabase } from '@/supabase/client';
import { annotateInvoicesOwnerWaiter } from '@/services/billingService';
import type { Customer, Invoice } from '@/types/pos';

export async function fetchCustomers(businessId: string): Promise<Customer[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('customers')
    .select('*')
    .eq('business_id', businessId)
    .is('deleted_at', null)
    .order('last_visit_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as Customer[];
}

export async function fetchCustomerInvoices(params: {
  businessId: string;
  customerId: string;
}): Promise<Invoice[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('invoices')
    .select(
      '*, invoice_items(*), order:orders(id, order_number, order_type, assigned_waiter_id, waiter:profiles!orders_assigned_waiter_id_fkey(id, full_name))'
    )
    .eq('business_id', params.businessId)
    .eq('customer_id', params.customerId)
    .is('deleted_at', null)
    .order('issued_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return annotateInvoicesOwnerWaiter(params.businessId, (data ?? []) as Invoice[]);
}

export async function upsertCustomer(params: {
  businessId: string;
  customerId?: string;
  fullName: string;
  phone?: string;
  notes?: string;
}): Promise<Customer> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('upsert_customer', {
    p_business_id: params.businessId,
    p_customer_id: params.customerId ?? null,
    p_full_name: params.fullName,
    p_phone: params.phone ?? null,
    p_notes: params.notes ?? null,
  });
  if (error) throw error;
  return data as Customer;
}

export async function ownerDeleteCustomer(params: {
  businessId: string;
  customerId: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_delete_customer', {
    p_business_id: params.businessId,
    p_customer_id: params.customerId,
  });
  if (error) throw error;
  return Boolean(data);
}
