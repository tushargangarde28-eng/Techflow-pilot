import { useEffect, useState } from 'react';
import type { BusinessStatus } from '@/types/pos';
import { setAdminBusinessStatus } from '@/services/superAdminService';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface StatusReasonDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessId: string;
  businessName: string;
  targetStatus: BusinessStatus | null;
  onSuccess: (message: string) => void;
}

const ACTION_COPY: Record<
  BusinessStatus,
  { title: string; description: string; buttonLabel: string; destructive?: boolean }
> = {
  active: {
    title: 'Activate Business',
    description: 'Operational POS login and API access will be enabled for all assigned staff.',
    buttonLabel: 'Activate Account',
  },
  suspended: {
    title: 'Suspend Business',
    description:
      'Staff will be blocked from operational POS access until reactivated. Financial data remains preserved.',
    buttonLabel: 'Suspend Account',
    destructive: true,
  },
  inactive: {
    title: 'Deactivate Business',
    description: 'Marks this tenant account inactive and pauses POS access.',
    buttonLabel: 'Deactivate Account',
    destructive: true,
  },
  archived: {
    title: 'Archive Business',
    description: 'Archives the business record for historical retention and blocks POS logins.',
    buttonLabel: 'Archive Business',
    destructive: true,
  },
  pending: {
    title: 'Mark Pending Setup',
    description: 'Moves business to pending activation state.',
    buttonLabel: 'Set Pending',
  },
};

export function StatusReasonDialog({
  open,
  onOpenChange,
  businessId,
  businessName,
  targetStatus,
  onSuccess,
}: StatusReasonDialogProps) {
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setErrorMsg(null);
    }
  }, [open, targetStatus]);

  if (!targetStatus) return null;
  const copy = ACTION_COPY[targetStatus];

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await setAdminBusinessStatus({
        businessId,
        status: targetStatus,
        reason: reason.trim() || undefined,
      });
      onSuccess(`${businessName} status updated to ${targetStatus}.`);
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update business status.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle>
            {copy.title}: {businessName}
          </DialogTitle>
          <DialogDescription>{copy.description}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label htmlFor="status-reason">Audit Reason (optional)</Label>
            <Input
              id="status-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Onboarding verified / Billing hold / Seasonal pause"
            />
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={copy.destructive ? 'destructive' : 'default'}
              disabled={submitting}
            >
              {submitting ? 'Updating...' : copy.buttonLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
