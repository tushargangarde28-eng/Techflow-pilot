import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  ArrowLeft,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  PauseCircle,
  Power,
  ReceiptText,
  Save,
  ShieldCheck,
  Upload,
  UserCog,
  Users,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminBusinessDetail,
  updateAdminBusinessDetails,
  updateAdminOnboardingStatus,
  uploadBusinessLogo,
} from '@/services/superAdminService';
import type { BusinessStatus, BusinessType, OnboardingStage } from '@/types/pos';
import {
  BusinessStatusBadge,
  OnboardingStageBadge,
} from '@/components/admin/AdminStatusBadges';
import { ManageOwnerDialog } from '@/components/admin/ManageOwnerDialog';
import { StatusReasonDialog } from '@/components/admin/StatusReasonDialog';
import { SubscriptionManagementCard } from '@/components/admin/SubscriptionManagementCard';
import { RoleBadge } from '@/components/common/BrandMark';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

function formatDateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function BusinessDetailsPage() {
  const { businessId } = useParams<{ businessId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const detailQuery = useQuery({
    queryKey: ['admin-business-detail', businessId],
    queryFn: () => fetchAdminBusinessDetail(businessId!),
    enabled: Boolean(businessId),
  });

  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingOnboarding, setSavingOnboarding] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [targetStatus, setTargetStatus] = useState<BusinessStatus | null>(null);
  const [ownerDialogOpen, setOwnerDialogOpen] = useState(false);

  // Editable Business Profile State
  const [name, setName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('Hotel Restaurant');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [stateName, setStateName] = useState('');
  const [country, setCountry] = useState('India');
  const [pincode, setPincode] = useState('');
  const [legalName, setLegalName] = useState('');
  const [gstin, setGstin] = useState('');
  const [fssai, setFssai] = useState('');
  const [excise, setExcise] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  // Editable Onboarding State
  const [tablesConfigured, setTablesConfigured] = useState(false);
  const [menuConfigured, setMenuConfigured] = useState(false);
  const [staffAdded, setStaffAdded] = useState(false);
  const [taxConfigured, setTaxConfigured] = useState(false);
  const [onboardingStage, setOnboardingStage] = useState<OnboardingStage>('not_started');
  const [onboardingNotes, setOnboardingNotes] = useState('');

  useEffect(() => {
    if (!detailQuery.data) return;
    const { business, onboarding } = detailQuery.data;
    setName(business.name ?? '');
    setBusinessType(business.business_type ?? 'Hotel Restaurant');
    setPhone(business.phone ?? '');
    setEmail(business.email ?? '');
    setAddressLine(business.address_line ?? '');
    setCity(business.village_city ?? '');
    setDistrict(business.district ?? '');
    setStateName(business.state ?? '');
    setCountry(business.country ?? 'India');
    setPincode(business.pincode ?? '');
    setLegalName(business.legal_name ?? '');
    setGstin(business.gstin ?? '');
    setFssai(business.fssai_license ?? '');
    setExcise(business.excise_license ?? '');
    setLogoUrl(business.logo_url ?? '');

    setTablesConfigured(Boolean(onboarding?.tables_configured));
    setMenuConfigured(Boolean(onboarding?.menu_configured));
    setStaffAdded(Boolean(onboarding?.staff_added));
    setTaxConfigured(Boolean(onboarding?.tax_configured));
    setOnboardingStage(business.onboarding_status ?? 'not_started');
    setOnboardingNotes(onboarding?.notes ?? '');
  }, [detailQuery.data]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-business-detail', businessId] });
    queryClient.invalidateQueries({ queryKey: ['admin-businesses'] });
    queryClient.invalidateQueries({ queryKey: ['admin-platform-summary'] });
    queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId || !name.trim()) return;
    setSavingProfile(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updateAdminBusinessDetails({
        businessId,
        name,
        businessType,
        phone,
        email,
        addressLine,
        villageCity: city,
        district,
        state: stateName,
        country,
        pincode,
        legalName,
        gstin,
        fssaiLicense: fssai,
        exciseLicense: excise,
        logoUrl,
      });
      invalidateAll();
      setFeedback('Business profile updated and audit logged.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save business details.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId) return;
    setSavingOnboarding(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      await updateAdminOnboardingStatus({
        businessId,
        tablesConfigured,
        menuConfigured,
        staffAdded,
        taxConfigured,
        onboardingStage,
        notes: onboardingNotes,
      });
      invalidateAll();
      setFeedback('Onboarding status updated.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update onboarding status.');
    } finally {
      setSavingOnboarding(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !businessId) return;
    setUploadingLogo(true);
    setErrorMsg(null);
    try {
      const publicUrl = await uploadBusinessLogo(file, businessId);
      setLogoUrl(publicUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to upload logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  if (detailQuery.isLoading) {
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        Loading business configuration...
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="space-y-4">
        <Button variant="ghost" onClick={() => navigate('/admin')} className="gap-1.5">
          <ArrowLeft className="h-4 w-4" />
          Back to Businesses
        </Button>
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
          {(detailQuery.error as Error)?.message || 'Business details could not be loaded.'}
        </div>
      </div>
    );
  }

  const {
    business,
    members,
    audit_logs,
    plan_status,
    subscription,
    entitlements,
    available_plans,
  } = detailQuery.data;

  return (
    <div className="space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/admin')}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          {business.logo_url ? (
            <img
              src={business.logo_url}
              alt={business.name}
              className="h-12 w-12 rounded-xl border object-cover"
            />
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-sm font-bold text-primary">
              {business.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{business.name}</h1>
              <BusinessStatusBadge status={business.status} />
              <OnboardingStageBadge stage={business.onboarding_status} />
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {business.business_type} • /{business.business_slug} • {business.village_city},{' '}
              {business.state}
            </p>
          </div>
        </div>

        {/* Lifecycle Action Buttons */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            className="gap-1.5"
            onClick={() => navigate(`/admin/businesses/${business.id}/invoice`)}
          >
            <ReceiptText className="h-4 w-4" />
            Edit Invoice
          </Button>
          <Button variant="outline" className="gap-1.5" onClick={() => setOwnerDialogOpen(true)}>
            <UserCog className="h-4 w-4" />
            Manage Owner
          </Button>
          {business.status !== 'active' && (
            <Button className="gap-1.5" onClick={() => setTargetStatus('active')}>
              <Power className="h-4 w-4" />
              Activate
            </Button>
          )}
          {business.status !== 'suspended' && (
            <Button
              variant="outline"
              className="gap-1.5 text-amber-600"
              onClick={() => setTargetStatus('suspended')}
            >
              <PauseCircle className="h-4 w-4" />
              Suspend
            </Button>
          )}
          {business.status !== 'inactive' && (
            <Button
              variant="outline"
              className="gap-1.5 text-destructive"
              onClick={() => setTargetStatus('inactive')}
            >
              <XCircle className="h-4 w-4" />
              Deactivate
            </Button>
          )}
          {business.status !== 'archived' && (
            <Button variant="ghost" className="gap-1.5" onClick={() => setTargetStatus('archived')}>
              <Archive className="h-4 w-4" />
              Archive
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      )}

      {/* Account Dates & Plan Overview */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Registration Date</p>
            <p className="mt-1 text-sm font-semibold">{formatDateTime(business.created_at)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Activation Date</p>
            <p className="mt-1 text-sm font-semibold">{formatDateTime(business.activated_at)}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Active Users</p>
            <p className="mt-1 text-sm font-semibold">
              {members.filter((m) => m.is_active).length} assigned staff
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground">Subscription Status</p>
            <p className="mt-1 text-sm font-semibold">{plan_status}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Columns: Edit Business Info + Staff Directory */}
        <div className="space-y-6 lg:col-span-2">
          <Card id="edit-profile">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-primary" />
                <CardTitle>Business Information</CardTitle>
              </div>
              <CardDescription>
                Update hotel identity, contact address, and statutory licenses.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveProfile} className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-name">Business Name *</Label>
                  <Input
                    id="edit-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-type">Business Type</Label>
                  <Select
                    id="edit-type"
                    value={businessType}
                    onChange={(e) => setBusinessType(e.target.value as BusinessType)}
                  >
                    <option value="Hotel Restaurant">Hotel Restaurant</option>
                    <option value="Restaurant">Restaurant</option>
                    <option value="Bar / Permit Room">Bar / Permit Room</option>
                    <option value="Cafe">Cafe</option>
                    <option value="Other">Other</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-phone">Phone Number</Label>
                  <Input
                    id="edit-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-email">Business Email</Label>
                  <Input
                    id="edit-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="edit-addr">Address</Label>
                  <Input
                    id="edit-addr"
                    value={addressLine}
                    onChange={(e) => setAddressLine(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-city">City</Label>
                  <Input id="edit-city" value={city} onChange={(e) => setCity(e.target.value)} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-district">District</Label>
                  <Input
                    id="edit-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-state">State</Label>
                  <Input
                    id="edit-state"
                    value={stateName}
                    onChange={(e) => setStateName(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-country">Country</Label>
                  <Input
                    id="edit-country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-pincode">Pincode</Label>
                  <Input
                    id="edit-pincode"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-legal">Legal Name</Label>
                  <Input
                    id="edit-legal"
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-gstin">GSTIN</Label>
                  <Input id="edit-gstin" value={gstin} onChange={(e) => setGstin(e.target.value)} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-fssai">FSSAI License</Label>
                  <Input id="edit-fssai" value={fssai} onChange={(e) => setFssai(e.target.value)} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-excise">Excise License</Label>
                  <Input
                    id="edit-excise"
                    value={excise}
                    onChange={(e) => setExcise(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="edit-logo">Logo URL / Upload</Label>
                  <div className="flex gap-2">
                    <Input
                      id="edit-logo"
                      value={logoUrl}
                      onChange={(e) => setLogoUrl(e.target.value)}
                      placeholder="https://..."
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-secondary">
                      <Upload className="h-3.5 w-3.5" />
                      {uploadingLogo ? '...' : 'Upload'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/svg+xml"
                        className="hidden"
                        onChange={handleLogoUpload}
                        disabled={uploadingLogo}
                      />
                    </label>
                  </div>
                </div>

                <div className="sm:col-span-2 flex justify-end pt-2">
                  <Button type="submit" disabled={savingProfile} className="gap-1.5">
                    <Save className="h-4 w-4" />
                    {savingProfile ? 'Saving Changes...' : 'Save Business Details'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Subscription & Entitlements (Pre-billing management) */}
          <SubscriptionManagementCard
            businessId={business.id}
            subscription={subscription}
            entitlements={entitlements ?? []}
            plans={available_plans ?? []}
            onUpdated={(msg) => {
              setFeedback(msg);
              invalidateAll();
            }}
          />

          {/* Users Directory (Metadata only) */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Users className="h-5 w-5 text-primary" />
                  Assigned Users ({members.length})
                </CardTitle>
                <CardDescription>
                  Account roles & activation metadata for this tenant.
                </CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={() => setOwnerDialogOpen(true)}>
                Manage Owner
              </Button>
            </CardHeader>
            <CardContent>
              {members.length === 0 ? (
                <p className="text-sm text-muted-foreground">No staff assigned yet.</p>
              ) : (
                <div className="divide-y">
                  {members.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium">{m.full_name}</p>
                        <p className="text-xs text-muted-foreground">
                          {m.email || 'No email'} {m.phone ? `• ${m.phone}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <RoleBadge role={m.role} />
                        <Badge variant={m.is_active ? 'success' : 'secondary'}>
                          {m.is_active ? 'Active' : 'Disabled'}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Onboarding Checklist & Audit Logs */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-5 w-5 text-primary" />
                <CardTitle className="text-lg">Onboarding Setup Status</CardTitle>
              </div>
              <CardDescription>Track and verify go-live readiness milestones.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveOnboarding} className="space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span>Tables Configured</span>
                    <Switch checked={tablesConfigured} onCheckedChange={setTablesConfigured} />
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span>Menu Configured</span>
                    <Switch checked={menuConfigured} onCheckedChange={setMenuConfigured} />
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span>Owner / Staff Added</span>
                    <Switch checked={staffAdded} onCheckedChange={setStaffAdded} />
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span>Tax &amp; Invoice Prefixes Ready</span>
                    <Switch checked={taxConfigured} onCheckedChange={setTaxConfigured} />
                  </div>
                </div>

                <div className="space-y-1.5 border-t pt-3">
                  <Label htmlFor="ob-stage">Overall Stage</Label>
                  <Select
                    id="ob-stage"
                    value={onboardingStage}
                    onChange={(e) => setOnboardingStage(e.target.value as OnboardingStage)}
                  >
                    <option value="not_started">Not Started</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="ob-notes">Support / Onboarding Notes</Label>
                  <Input
                    id="ob-notes"
                    value={onboardingNotes}
                    onChange={(e) => setOnboardingNotes(e.target.value)}
                    placeholder="Printer setup, GST verified..."
                  />
                </div>

                <Button type="submit" className="w-full gap-1.5" disabled={savingOnboarding}>
                  <CheckCircle2 className="h-4 w-4" />
                  {savingOnboarding ? 'Saving Setup...' : 'Update Onboarding Status'}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-primary" />
                <CardTitle className="text-lg">Platform Activity Log</CardTitle>
              </div>
              <CardDescription>Recent Super Admin governance events for this tenant.</CardDescription>
            </CardHeader>
            <CardContent>
              {audit_logs.length === 0 ? (
                <p className="text-xs text-muted-foreground">No platform audit entries recorded yet.</p>
              ) : (
                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {audit_logs.map((log) => (
                    <div key={log.id} className="rounded-lg border bg-secondary/30 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>{log.action}</span>
                        <span className="text-[11px] font-normal text-muted-foreground">
                          {formatDateTime(log.created_at)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-muted-foreground">
                        By {log.actor_name} {log.reason ? `• Reason: ${log.reason}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {targetStatus && (
        <StatusReasonDialog
          open={Boolean(targetStatus)}
          onOpenChange={(open) => !open && setTargetStatus(null)}
          businessId={business.id}
          businessName={business.name}
          targetStatus={targetStatus}
          onSuccess={(msg) => {
            setFeedback(msg);
            invalidateAll();
          }}
        />
      )}

      <ManageOwnerDialog
        open={ownerDialogOpen}
        onOpenChange={setOwnerDialogOpen}
        businessId={business.id}
        businessName={business.name}
        currentOwnerName={business.owner_name}
        currentOwnerEmail={business.owner_email}
        onSuccess={(msg) => {
          setFeedback(msg);
          invalidateAll();
        }}
      />
    </div>
  );
}
