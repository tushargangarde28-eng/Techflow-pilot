import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Search } from 'lucide-react';
import { fetchPlatformAuditLogs } from '@/services/superAdminService';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export function PlatformAuditPage() {
  const [search, setSearch] = useState('');

  const logsQuery = useQuery({
    queryKey: ['admin-audit-logs'],
    queryFn: () => fetchPlatformAuditLogs({ limit: 150 }),
  });

  const filteredLogs = useMemo(() => {
    const list = logsQuery.data ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (l) =>
        l.action.toLowerCase().includes(term) ||
        (l.business_name ?? '').toLowerCase().includes(term) ||
        l.actor_name.toLowerCase().includes(term) ||
        (l.reason ?? '').toLowerCase().includes(term)
    );
  }, [logsQuery.data, search]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <ClipboardList className="h-6 w-6 text-primary" />
          Platform Audit Logs
        </h1>
        <p className="text-sm text-muted-foreground">
          Immutable log of Super Admin onboarding, status changes, and owner account actions.
        </p>
      </div>

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Governance Trail</CardTitle>
              <CardDescription>{filteredLogs.length} entries displayed</CardDescription>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by business, action, actor..."
                className="pl-9"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {logsQuery.isLoading ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              Loading platform audit trail...
            </p>
          ) : logsQuery.isError ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              {(logsQuery.error as Error)?.message || 'Unable to load platform audit logs.'}
            </div>
          ) : filteredLogs.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              No platform audit logs recorded yet.
            </p>
          ) : (
            <div className="space-y-3">
              {filteredLogs.map((log) => (
                <div key={log.id} className="rounded-xl border bg-card p-3.5 text-sm space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="outline">{log.action}</Badge>
                      {log.business_name && (
                        <span className="font-semibold text-foreground">{log.business_name}</span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {new Date(log.created_at).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Actor: <strong className="text-foreground">{log.actor_name}</strong>
                    {log.actor_email ? ` (${log.actor_email})` : ''}
                    {log.reason ? ` • Reason: ${log.reason}` : ''}
                  </p>
                  {log.new_values && (
                    <pre className="overflow-x-auto rounded-lg bg-secondary/50 p-2 text-[11px] text-muted-foreground">
                      {JSON.stringify(log.new_values)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
