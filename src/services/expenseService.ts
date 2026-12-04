import { requireSupabase } from '@/supabase/client';
import type { Expense, PaymentMethod } from '@/types/pos';

export const EXPENSE_CATEGORIES = [
  'Raw Materials',
  'Liquor Purchases',
  'Electricity',
  'Staff Payments',
  'Maintenance',
  'Transportation',
  'Other Expenses',
] as const;

export async function fetchExpenses(params: {
  businessId: string;
  fromDate?: string;
  toDate?: string;
  category?: string;
}): Promise<Expense[]> {
  const sb = requireSupabase();
  let query = sb
    .from('expenses')
    .select('*, added_by_profile:profiles!expenses_added_by_fkey(full_name)')
    .eq('business_id', params.businessId)
    .is('deleted_at', null)
    .order('expense_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(150);

  if (params.fromDate) query = query.gte('expense_date', params.fromDate);
  if (params.toDate) query = query.lte('expense_date', params.toDate);
  if (params.category && params.category !== 'all') query = query.eq('category', params.category);

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as Expense[];
}

export async function upsertExpense(params: {
  businessId: string;
  expenseId?: string;
  category: string;
  amount: number;
  expenseDate: string;
  paymentMethod: PaymentMethod;
  description?: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('upsert_expense', {
    p_business_id: params.businessId,
    p_expense_id: params.expenseId ?? null,
    p_category: params.category,
    p_amount: params.amount,
    p_expense_date: params.expenseDate,
    p_payment_method: params.paymentMethod,
    p_description: params.description ?? null,
  });
  if (error) throw error;
  return data as Expense;
}

export async function softDeleteExpense(params: {
  businessId: string;
  expenseId: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('soft_delete_expense', {
    p_business_id: params.businessId,
    p_expense_id: params.expenseId,
  });
  if (error) throw error;
  return Boolean(data);
}
