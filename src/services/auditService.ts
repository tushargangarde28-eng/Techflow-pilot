import { requireSupabase } from '@/supabase/client';
import type { AuditLog } from '@/types/pos';

export async function fetchAuditLogs(params: {
  businessId: string;
  actionFilter?: string;
}): Promise<AuditLog[]> {
  const sb = requireSupabase();
  let query = sb
    .from('audit_logs')
    .select('*, actor:profiles!audit_logs_actor_id_fkey(full_name, email)')
    .eq('business_id', params.businessId)
    .order('created_at', { ascending: false })
    .limit(200);

  if (params.actionFilter && params.actionFilter !== 'all') {
    query = query.ilike('action', `${params.actionFilter}%`);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as AuditLog[];
}
