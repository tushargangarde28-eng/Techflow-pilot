import { useEffect, useState } from 'react';
import { KeyRound, UserCheck, UserPlus } from 'lucide-react';
import {
  assignBusinessOwner,
  ProvisioningError,
  resetOwnerPassword,
} from '@/services/superAdminService';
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

interface ManageOwnerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessId: string;
  businessName: string;
  currentOwnerName: string | null;
  currentOwnerEmail: string | null;
  onSuccess: (message: string) => void;
}

export function ManageOwnerDialog({
  open,
  onOpenChange,
  businessId,
  businessName,
  currentOwnerName,
  currentOwnerEmail,
  onSuccess,
}: ManageOwnerDialogProps) {
  const [ownerName, setOwnerName] = useState(currentOwnerName ?? '');
  const [ownerEmail, setOwnerEmail] = useState(currentOwnerEmail ?? '');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [allowExisting, setAllowExisting] = useState(false);
  const [busyAction, setBusyAction] = useState<'password' | 'assign' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setOwnerName(currentOwnerName ?? '');
      setOwnerEmail(currentOwnerEmail ?? '');
      setOwnerPhone('');
      setOwnerPassword('');
      setResetPassword('');
      setAllowExisting(false);
      setErrorMsg(null);
    }
  }, [open, currentOwnerName, currentOwnerEmail]);

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentOwnerEmail) {
      setErrorMsg('No owner email is configured on this business yet.');
      return;
    }
    if (resetPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters.');
      return;
    }
    setErrorMsg(null);
    setBusyAction('password');
    try {
      const res = await resetOwnerPassword({
        businessId,
        ownerEmail: currentOwnerEmail,
        newPassword: resetPassword,
      });
      onSuccess(res.message);
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update owner password.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAssignOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ownerEmail.trim()) {
      setErrorMsg('Enter an owner email address.');
      return;
    }
    if (!allowExisting && ownerPassword.length < 8) {
      setErrorMsg('Enter a password (min 8 characters) to create a new owner account.');
      return;
    }
    setErrorMsg(null);
    setBusyAction('assign');
    try {
      const res = await assignBusinessOwner({
        businessId,
        ownerEmail: ownerEmail.trim(),
        ownerFullName: ownerName.trim() || undefined,
        ownerPhone: ownerPhone.trim() || undefined,
        ownerPassword: ownerPassword || undefined,
        allowExistingOwner: allowExisting,
      });
      onSuccess(res.message);
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ProvisioningError && err.code === 'OWNER_EXISTS') {
        setAllowExisting(true);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create or assign owner.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle>Manage Owner — {businessName}</DialogTitle>
          <DialogDescription>
            Directly update the current owner&apos;s password or create/assign a new business owner
            account without email verification links.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          {/* Direct Password Reset */}
          {currentOwnerEmail && (
            <form
              onSubmit={handleSetPassword}
              className="rounded-xl border bg-secondary/40 p-4 space-y-3"
            >
              <div>
                <p className="text-sm font-semibold flex items-center gap-1.5">
                  <KeyRound className="h-4 w-4 text-primary" />
                  Set New Password for Current Owner
                </p>
                <p className="text-xs text-muted-foreground">Account: {currentOwnerEmail}</p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  type="password"
                  placeholder="New password (min 8 characters)"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={busyAction !== null}
                  className="shrink-0"
                >
                  {busyAction === 'password' ? 'Updating...' : 'Update Password'}
                </Button>
              </div>
            </form>
          )}

          {/* Create or Assign Owner */}
          <form onSubmit={handleAssignOwner} className="space-y-3 border-t pt-4">
            <p className="text-sm font-semibold flex items-center gap-1.5">
              <UserPlus className="h-4 w-4 text-primary" />
              Create or Assign Owner Account
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mo-name">Owner Full Name</Label>
                <Input
                  id="mo-name"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Rajesh Patil"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mo-phone">Owner Phone (optional)</Label>
                <Input
                  id="mo-phone"
                  value={ownerPhone}
                  onChange={(e) => setOwnerPhone(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="mo-email">Owner Email *</Label>
                <Input
                  id="mo-email"
                  type="email"
                  required
                  value={ownerEmail}
                  onChange={(e) => setOwnerEmail(e.target.value)}
                  placeholder="owner@restaurant.in"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="mo-pass">
                  Password {allowExisting ? '(Optional if existing)' : '*'}
                </Label>
                <Input
                  id="mo-pass"
                  type="password"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  placeholder="Min 8 characters"
                />
              </div>
            </div>

            <label className="flex items-start gap-2 rounded-lg border bg-card p-2.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5 rounded border-input"
                checked={allowExisting}
                onChange={(e) => setAllowExisting(e.target.checked)}
              />
              <span>
                Allow linking if this email already belongs to an existing Techflow Pilot account.
              </span>
            </label>

            {errorMsg && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {errorMsg}
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button type="submit" className="gap-1.5" disabled={busyAction !== null}>
                <UserCheck className="h-4 w-4" />
                {busyAction === 'assign' ? 'Creating...' : 'Create / Assign Owner'}
              </Button>
            </div>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}
