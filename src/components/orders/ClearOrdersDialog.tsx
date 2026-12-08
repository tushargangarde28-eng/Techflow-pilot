import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ownerClearRecentOrders } from '@/services/orderService';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ClearOrdersDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessId: string;
  onCleared: (message: string) => void;
}

export function ClearOrdersDialog({
  open,
  onOpenChange,
  businessId,
  onCleared,
}: ClearOrdersDialogProps) {
  const [includeBilled, setIncludeBilled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setIncludeBilled(false);
      setErrMsg(null);
    }
  }, [open]);

  const handleConfirm = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      const res = await ownerClearRecentOrders({
        businessId,
        includeBilled,
      });
      const parts = [`Cleared ${res.cleared_count} order(s)`];
      if (res.bills_deleted > 0) {
        parts.push(`${res.bills_deleted} linked bill(s) deleted`);
      }
      if (res.skipped_count > 0) {
        parts.push(
          `${res.skipped_count} kept because they have active bills (tick "Also remove linked bills" to clear them too)`
        );
      }
      onCleared(parts.join(' • '));
      onOpenChange(false);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to clear recent orders.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-destructive">
            <Trash2 className="h-5 w-5" />
            Clear Recent Orders
          </DialogTitle>
          <DialogDescription>
            Owner-only cleanup for completed and cancelled orders. Active open table orders remain
            untouched.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <label className="flex items-start gap-2.5 rounded-xl border bg-secondary/40 p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5 rounded border-input"
              checked={includeBilled}
              onChange={(e) => setIncludeBilled(e.target.checked)}
            />
            <span>
              <strong>Also remove linked bills for completed orders</strong> (soft-deletes linked
              invoices, reverses auto stock deductions, and logs each action in Audit History).
            </span>
          </label>

          {errMsg && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errMsg}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={handleConfirm}
            >
              {busy ? 'Clearing...' : 'Clear Recent Orders'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
