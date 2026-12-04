import { requireSupabase } from '@/supabase/client';
import type { ComprehensiveReport } from '@/types/pos';

export async function fetchComprehensiveReport(params: {
  businessId: string;
  fromDate: string;
  toDate: string;
}): Promise<ComprehensiveReport> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('get_comprehensive_reports', {
    p_business_id: params.businessId,
    p_from_date: params.fromDate,
    p_to_date: params.toDate,
  });
  if (error) throw error;
  return data as ComprehensiveReport;
}
