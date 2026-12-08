import { Utensils } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/authStore';
import type { AppRole } from '@/types/pos';
import { Badge } from '@/components/ui/badge';

export function BrandMark({ compact = false }: { compact?: boolean }) {
  const business = useAuthStore((s) => s.context?.business);
  const title = business?.name ?? 'Techflow Pilot';
  const subtitle = business
    ? `${[business.village_city, business.district].filter(Boolean).join(', ')} • Techflow Pilot`
    : 'Run Your Restaurant Smarter';

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      {business?.logo_url ? (
        <img
          src={business.logo_url}
          alt={title}
          className="h-10 w-10 shrink-0 rounded-xl border bg-card object-cover shadow-sm"
        />
      ) : (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <Utensils className="h-5 w-5" />
        </div>
      )}
      {!compact && (
        <div className="min-w-0">
          <p className="truncate text-sm font-bold tracking-tight text-foreground">{title}</p>
          <p className="truncate text-[11px] font-medium text-muted-foreground">{subtitle}</p>
        </div>
      )}
    </div>
  );
}

export function RoleBadge({ role }: { role: AppRole | null }) {
  if (!role) return null;
  const styles: Record<AppRole, { label: string; variant: 'default' | 'warning' | 'success' }> = {
    owner: { label: 'Owner', variant: 'default' },
    manager: { label: 'Manager', variant: 'warning' },
    cashier: { label: 'Cashier', variant: 'success' },
  };
  const cfg = styles[role];
  return (
    <Badge variant={cfg.variant} className="capitalize">
      {cfg.label}
    </Badge>
  );
}

export function NetworkStatusPill({ isOnline }: { isOnline: boolean }) {
  return (
    <div
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium',
        isOnline
          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
          : 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300'
      )}
    >
      <span
        className={cn(
          'h-2 w-2 rounded-full',
          isOnline ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'
        )}
      />
      <span>{isOnline ? 'Online' : 'Offline'}</span>
    </div>
  );
}
