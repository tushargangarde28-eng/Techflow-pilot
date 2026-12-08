import { useEffect, useState } from 'react';
import { CreditCard, Save, SlidersHorizontal } from 'lucide-react';
import {
  assignBusinessSubscription,
  upsertBusinessEntitlement,
} from '@/services/superAdminService';
import type {
  AdminBusinessEntitlement,
  AdminBusinessSubscription,
  SubscriptionPlan,
} from '@/types/admin';
import type { SubscriptionStatus } from '@/types/pos';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

interface SubscriptionManagementCardProps {
  businessId: string;
  subscription: AdminBusinessSubscription | null | undefined;
  entitlements: AdminBusinessEntitlement[];
  plans: SubscriptionPlan[];
  onUpdated: (message: string) => void;
}

const ENTITLEMENT_LABELS: Record<string, string> = {
  max_tables: 'Max Tables Limit',
  max_staff_users: 'Max Active Staff Users',
  max_menu_items: 'Max Menu Items',
  'feature.liquor_billing': 'Bar / Liquor Billing Module',
  'feature.inventory': 'Inventory & Recipes Module',
  'feature.reports_financial': 'Financial & Profit Reports',
  'feature.audit_logs': 'Audit History Access',
};

export function SubscriptionManagementCard({
  businessId,
  subscription,
  entitlements,
  plans,
  onUpdated,
}: SubscriptionManagementCardProps) {
  const [selectedPlanId, setSelectedPlanId] = useState(subscription?.plan_id ?? '');
  const [status, setStatus] = useState<SubscriptionStatus>(subscription?.status ?? 'free_access');
  const [isGrandfathered, setIsGrandfathered] = useState(Boolean(subscription?.is_grandfathered));
  const [trialEndsAt, setTrialEndsAt] = useState(
    subscription?.trial_ends_at ? subscription.trial_ends_at.slice(0, 10) : ''
  );
  const [notes, setNotes] = useState(subscription?.notes ?? '');
  const [savingPlan, setSavingPlan] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedPlanId(subscription?.plan_id ?? plans[0]?.id ?? '');
    setStatus(subscription?.status ?? 'free_access');
    setIsGrandfathered(Boolean(subscription?.is_grandfathered));
    setTrialEndsAt(subscription?.trial_ends_at ? subscription.trial_ends_at.slice(0, 10) : '');
    setNotes(subscription?.notes ?? '');
  }, [subscription, plans]);

  const handleSaveSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlanId) return;
    setSavingPlan(true);
    setErrMsg(null);
    try {
      await assignBusinessSubscription({
        businessId,
        planId: selectedPlanId,
        status,
        isGrandfathered,
        trialEndsAt: trialEndsAt ? new Date(`${trialEndsAt}T23:59:59Z`).toISOString() : null,
        notes,
      });
      onUpdated('Subscription plan configuration updated (Pre-billing mode — zero charges).');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to save subscription.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleToggleEntitlement = async (ent: AdminBusinessEntitlement, nextEnabled: boolean) => {
    setSavingKey(ent.entitlement_key);
    setErrMsg(null);
    try {
      await upsertBusinessEntitlement({
        businessId,
        entitlementKey: ent.entitlement_key,
        isEnabled: nextEnabled,
        limitValue: ent.limit_value,
      });
      onUpdated(`Entitlement "${ent.entitlement_key}" updated.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to update entitlement.');
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="h-5 w-5 text-primary" />
            <CardTitle className="text-lg">Subscription &amp; Entitlements</CardTitle>
          </div>
          <Badge variant="outline">Pre-Billing Mode • No Live Charges</Badge>
        </div>
        <CardDescription>
          Assign plan tiers, free-access/trial status, and per-tenant feature entitlements cleanly
          ahead of billing activation.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {errMsg && (
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {errMsg}
          </div>
        )}

        <form onSubmit={handleSaveSubscription} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sub-plan">Plan Tier</Label>
              <Select
                id="sub-plan"
                value={selectedPlanId}
                onChange={(e) => setSelectedPlanId(e.target.value)}
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} {p.price_inr > 0 ? `(Rs. ${p.price_inr}/mo future)` : '(Free)'}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sub-status">Subscription Status</Label>
              <Select
                id="sub-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as SubscriptionStatus)}
              >
                <option value="free_access">Free Access (Pre-Billing)</option>
                <option value="trialing">Trialing</option>
                <option value="active">Active (Manual)</option>
                <option value="paused">Paused</option>
                <option value="past_due">Past Due</option>
                <option value="cancelled">Cancelled</option>
                <option value="expired">Expired</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sub-trial-end">Trial End Date (optional)</Label>
              <Input
                id="sub-trial-end"
                type="date"
                value={trialEndsAt}
                onChange={(e) => setTrialEndsAt(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sub-notes">Billing / Account Notes</Label>
              <Input
                id="sub-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Founding hotel / 90-day pilot..."
              />
            </div>
          </div>

          <div className="flex items-center justify-between rounded-lg border bg-secondary/30 px-3 py-2.5 text-xs">
            <span>
              <strong>Grandfathered Account:</strong> Preserve founding privileges when SaaS billing
              starts
            </span>
            <Switch checked={isGrandfathered} onCheckedChange={setIsGrandfathered} />
          </div>

          <div className="flex justify-end">
            <Button type="submit" size="sm" className="gap-1.5" disabled={savingPlan || !selectedPlanId}>
              <Save className="h-3.5 w-3.5" />
              {savingPlan ? 'Saving Plan...' : 'Save Plan Assignment'}
            </Button>
          </div>
        </form>

        {/* Entitlements List */}
        <div className="border-t pt-4 space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Tenant Feature &amp; Quota Entitlements
          </p>

          {entitlements.length === 0 ? (
            <p className="text-xs text-muted-foreground">No entitlements configured yet.</p>
          ) : (
            <div className="divide-y rounded-lg border">
              {entitlements.map((ent) => (
                <div
                  key={ent.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-medium">
                      {ENTITLEMENT_LABELS[ent.entitlement_key] ?? ent.entitlement_key}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {ent.limit_value === null ? 'Unlimited' : `Limit: ${ent.limit_value}`} •{' '}
                      Source: {ent.source}
                    </p>
                  </div>
                  <Switch
                    checked={ent.is_enabled}
                    disabled={savingKey === ent.entitlement_key}
                    onCheckedChange={(checked) => handleToggleEntitlement(ent, checked)}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
