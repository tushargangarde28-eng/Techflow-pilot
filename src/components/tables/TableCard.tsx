import { Clock, Users } from 'lucide-react';
import type { TableStatus, TableWithActiveOrder } from '@/types/pos';
import { cn, formatINR } from '@/lib/utils';

const STATUS_STYLE: Record<
  TableStatus,
  {
    label: string;
    cardBg: string;
    badge: string;
    dot: string;
  }
> = {
  available: {
    label: 'Available',
    cardBg:
      'border-emerald-300 bg-emerald-50/50 hover:border-emerald-500 dark:border-emerald-800 dark:bg-emerald-950/25',
    badge:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/80 dark:text-emerald-300 dark:border-emerald-800',
    dot: 'bg-emerald-500',
  },
  occupied: {
    label: 'Occupied',
    cardBg:
      'border-red-300 bg-red-50/50 hover:border-red-500 dark:border-red-800 dark:bg-red-950/25',
    badge:
      'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/80 dark:text-red-300 dark:border-red-800',
    dot: 'bg-red-500',
  },
  bill_pending: {
    label: 'Bill Due',
    cardBg:
      'border-amber-300 bg-amber-50/60 hover:border-amber-500 dark:border-amber-800 dark:bg-amber-950/25',
    badge:
      'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/80 dark:text-amber-300 dark:border-amber-800',
    dot: 'bg-amber-500',
  },
  reserved: {
    label: 'Reserved',
    cardBg:
      'border-blue-300 bg-blue-50/50 hover:border-blue-500 dark:border-blue-800 dark:bg-blue-950/25',
    badge:
      'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/80 dark:text-blue-300 dark:border-blue-800',
    dot: 'bg-blue-500',
  },
  cleaning: {
    label: 'Cleaning',
    cardBg:
      'border-slate-300 bg-slate-50 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900/50',
    badge:
      'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dot: 'bg-slate-400',
  },
};

function formatElapsed(isoDate: string): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  return `${hrs}h ${diffMin % 60}m`;
}

export function TableCard({
  table,
  onClick,
  compact = false,
}: {
  table: TableWithActiveOrder;
  onClick: () => void;
  compact?: boolean;
}) {
  const style = STATUS_STYLE[table.status];
  const order = table.active_order;

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full flex-col justify-between rounded-2xl border-2 text-left shadow-card transition-all active:scale-[0.98]',
        compact ? 'min-h-[112px] p-3' : 'p-4 hover:shadow-card-hover',
        style.cardBg,
        !table.is_active && 'opacity-50'
      )}
    >
      <div className="flex w-full items-start justify-between gap-1.5">
        <div className="min-w-0">
          <p className={cn('font-bold tracking-tight text-foreground truncate', compact ? 'text-sm' : 'text-base')}>
            {table.table_name}
          </p>
          {!compact && (
            <p className="text-xs text-muted-foreground truncate">
              #{table.table_number} • {table.section}
            </p>
          )}
        </div>

        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold',
            style.badge
          )}
        >
          <span className={cn('h-1.5 w-1.5 rounded-full', style.dot)} />
          {style.label}
        </span>
      </div>

      <div className={cn('mt-3 w-full border-t border-black/5 dark:border-white/10', compact ? 'pt-2' : 'pt-3')}>
        {order ? (
          <div className="flex items-end justify-between gap-1">
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Clock className="h-3 w-3 shrink-0" />
              {formatElapsed(order.opened_at)}
            </span>
            <span className={cn('font-bold text-foreground tabular-nums', compact ? 'text-sm' : 'text-base')}>
              {formatINR(order.total_amount)}
            </span>
          </div>
        ) : (
          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3" />
              {table.seating_capacity} Seats
            </span>
            <span className="font-semibold text-primary">
              {table.status === 'available' ? 'Open +' : 'Manage'}
            </span>
          </div>
        )}
      </div>
    </button>
  );
}
