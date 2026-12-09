import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, ShieldCheck } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { fetchAuditLogs } from '@/services/auditService';
import { formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

export function AuditPage() {
  const businessId = useAuthStore((s) => s.context?.business?.id);
  const [actionFilter, setActionFilter] = useState('all');
  const [search, setSearch] = useState('');

  const auditQuery = useQuery({
    queryKey: ['audit-logs', businessId, actionFilter],
    queryFn: () => fetchAuditLogs({ businessId: businessId!, actionFilter }),
    enabled: Boolean(businessId),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (auditQuery.data ?? []).filter((log) => {
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.entity_type.toLowerCase().includes(q) ||
        (log.actor?.full_name ?? '').toLowerCase().includes(q) ||
        JSON.stringify(log.new_values ?? {}).toLowerCase().includes(q)
      );
    });
  }, [auditQuery.data, search]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <ShieldCheck className="h-5 w-5 text-primary" />
          Immutable Audit History
        </h2>
        <p className="text-sm text-muted-foreground">
          Server-recorded trail of invoices, payments, refunds, cancellations, stock adjustments, price updates, and permission changes.
        </p>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search actor, action, invoice #, item..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="sm:w-52"
        >
          <option value="all">All Actions</option>
          <option value="invoice">Invoices &amp; Refunds</option>
          <option value="payment">Payments</option>
          <option value="order">Orders</option>
          <option value="table">Table Transfers/Merges</option>
          <option value="menu">Menu &amp; Price Changes</option>
          <option value="inventory">Inventory Adjustments</option>
          <option value="expense">Expenses</option>
          <option value="permission">Permissions</option>
          <option value="staff">Staff Accounts</option>
        </Select>
      </div>

      {auditQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading audit trail...</p>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No matching audit records found.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((log) => (
            <Card key={log.id}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="default" className="font-mono text-[11px]">
                      {log.action}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {log.actor?.full_name ?? 'System'} ({log.actor_role ?? 'system'})
                    </span>
                  </div>
                  <CardDescription className="text-xs">
                    {formatDateTime(log.created_at)}
                  </CardDescription>
                </div>
              </CardHeader>
              <CardContent className="grid gap-2 text-xs sm:grid-cols-2">
                {log.old_values && (
                  <div className="min-w-0 rounded-lg bg-secondary/50 p-2.5">
                    <p className="mb-1 font-semibold text-muted-foreground">Previous</p>
                    <pre className="overflow-x-auto font-mono text-[11px]">
                      {JSON.stringify(log.old_values, null, 2)}
                    </pre>
                  </div>
                )}
                {log.new_values && (
                  <div className="min-w-0 rounded-lg bg-secondary/50 p-2.5">
                    <p className="mb-1 font-semibold text-muted-foreground">Recorded / New</p>
                    <pre className="overflow-x-auto font-mono text-[11px]">
                      {JSON.stringify(log.new_values, null, 2)}
                    </pre>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
