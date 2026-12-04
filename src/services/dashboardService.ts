import { requireSupabase } from '@/supabase/client';
import type { DashboardSummary } from '@/types/pos';

export async function fetchDashboardSummary(businessId: string): Promise<DashboardSummary> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('get_dashboard_summary', {
    p_business_id: businessId,
  });
  if (error) throw error;
  return data as DashboardSummary;
}
