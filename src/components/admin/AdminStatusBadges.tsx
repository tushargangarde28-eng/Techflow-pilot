import { Badge } from '@/components/ui/badge';
import type { BusinessStatus, OnboardingStage } from '@/types/pos';

export function BusinessStatusBadge({ status }: { status: BusinessStatus }) {
  const map: Record<
    BusinessStatus,
    { label: string; variant: 'success' | 'warning' | 'destructive' | 'outline' | 'secondary' }
  > = {
    active: { label: 'Active', variant: 'success' },
    pending: { label: 'Pending', variant: 'warning' },
    suspended: { label: 'Suspended', variant: 'destructive' },
    inactive: { label: 'Inactive', variant: 'secondary' },
    archived: { label: 'Archived', variant: 'outline' },
  };
  const cfg = map[status] ?? { label: status, variant: 'outline' };
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function OnboardingStageBadge({ stage }: { stage: OnboardingStage }) {
  const map: Record<OnboardingStage, { label: string; className: string }> = {
    completed: {
      label: 'Setup Complete',
      className:
        'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    },
    in_progress: {
      label: 'In Progress',
      className:
        'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    },
    not_started: {
      label: 'Awaiting Setup',
      className:
        'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    },
  };
  const cfg = map[stage] ?? map.not_started;
  return (
    <Badge variant="outline" className={cfg.className}>
      {cfg.label}
    </Badge>
  );
}
