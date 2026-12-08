import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  Clock3,
  Edit3,
  Eye,
  Lock,
  PauseCircle,
  PlusCircle,
  Power,
  ReceiptText,
  Search,
  Sparkles,
  UserCog,
  Users,
  XCircle,
} from 'lucide-react';
import {
  fetchAdminBusinesses,
  fetchPlatformSummary,
} from '@/services/superAdminService';
import type { AdminBusinessListItem } from '@/types/admin';
import type { BusinessStatus, BusinessType, OnboardingStage } from '@/types/pos';
import {
  BusinessStatusBadge,
  OnboardingStageBadge,
} from '@/components/admin/AdminStatusBadges';
import { ManageOwnerDialog } from '@/components/admin/ManageOwnerDialog';
import { StatusReasonDialog } from '@/components/admin/StatusReasonDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';

function formatDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function AdminDashboardPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BusinessStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | BusinessType>('all');
  const [onboardingFilter, setOnboardingFilter] = useState<'all' | OnboardingStage>('all');
  const [feedback, setFeedback] = useState<string | null>(null);

  const [statusDialog, setStatusDialog] = useState<{
    business: AdminBusinessListItem;
    targetStatus: BusinessStatus;
  } | null>(null);

  const [ownerDialogBiz, setOwnerDialogBiz] = useState<AdminBusinessListItem | null>(null);

  const summaryQuery = useQuery({
    queryKey: ['admin-platform-summary'],
    queryFn: fetchPlatformSummary,
  });

  const businessesQuery = useQuery({
    queryKey: ['admin-businesses'],
    queryFn: fetchAdminBusinesses,
  });

  const refreshAdminQueries = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-platform-summary'] });
    queryClient.invalidateQueries({ queryKey: ['admin-businesses'] });
    queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
  };

  const filteredBusinesses = useMemo(() => {
    const list = businessesQuery.data ?? [];
    const term = search.trim().toLowerCase();
    return list.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (typeFilter !== 'all' && b.business_type !== typeFilter) return false;
      if (onboardingFilter !== 'all' && b.onboarding_status !== onboardingFilter) return false;
      if (!term) return true;
      return (
        b.name.toLowerCase().includes(term) ||
        b.business_slug.toLowerCase().includes(term) ||
        (b.owner_name ?? '').toLowerCase().includes(term) ||
        (b.owner_email ?? '').toLowerCase().includes(term) ||
        b.village_city.toLowerCase().includes(term)
      );
    });
  }, [businessesQuery.data, search, statusFilter, typeFilter, onboardingFilter]);

  const s = summaryQuery.data;

  const kpiCards = [
    {
      label: 'Total Businesses',
      value: s?.total_businesses ?? 0,
      icon: Building2,
      tone: 'text-primary bg-primary/10',
    },
    {
      label: 'Active Businesses',
      value: s?.active_businesses ?? 0,
      icon: CheckCircle2,
      tone: 'text-emerald-600 bg-emerald-500/10',
    },
    {
      label: 'Inactive Businesses',
      value: s?.inactive_businesses ?? 0,
      icon: XCircle,
      tone: 'text-slate-600 bg-slate-500/10',
    },
    {
      label: 'Suspended Businesses',
      value: s?.suspended_businesses ?? 0,
      icon: PauseCircle,
      tone: 'text-destructive bg-destructive/10',
    },
    {
      label: 'Total Registered Users',
      value: s?.total_registered_users ?? 0,
      icon: Users,
      tone: 'text-sky-600 bg-sky-500/10',
    },
    {
      label: 'Recently Added (30d)',
      value: s?.recent_businesses ?? 0,
      icon: Sparkles,
      tone: 'text-violet-600 bg-violet-500/10',
    },
    {
      label: 'Businesses Awaiting Setup',
      value: s?.awaiting_setup_businesses ?? 0,
      icon: Clock3,
      tone: 'text-amber-600 bg-amber-500/10',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Techflow Pilot Control Center</h1>
          <p className="text-sm text-muted-foreground">
            Manage registered hotels, restaurants, bars, owner onboarding, and account lifecycle.
          </p>
        </div>
        <Button onClick={() => navigate('/admin/businesses/new')} className="gap-2">
          <PlusCircle className="h-4 w-4" />
          Add New Business
        </Button>
      </div>

      {/* Tenant Financial Isolation Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs text-muted-foreground">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p>
          <strong className="text-foreground">Tenant Financial Isolation Active:</strong> This
          Super Admin dashboard displays platform account, onboarding, and staff count metadata only.
          Tenant orders, invoices, payments, expenses, and customer records remain strictly isolated.
        </p>
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
          <span>{feedback}</span>
          <button
            type="button"
            className="text-xs font-semibold underline"
            onClick={() => setFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 7 KPI Cards */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label} className="shadow-sm">
              <CardContent className="p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground leading-tight">
                    {card.label}
                  </span>
                  <div className={`rounded-lg p-1.5 ${card.tone}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <p className="mt-2 text-2xl font-bold tabular-nums">
                  {summaryQuery.isLoading ? '—' : card.value}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Filters & Business Directory */}
      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Registered Businesses</CardTitle>
              <CardDescription>
                {filteredBusinesses.length} of {businessesQuery.data?.length ?? 0} tenant accounts
              </CardDescription>
            </div>
          </div>

          <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative md:col-span-1">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search business, owner, city..."
                className="pl-9"
              />
            </div>

            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | BusinessStatus)}
            >
              <option value="all">All Account Statuses</option>
              <option value="active">Active</option>
              <option value="pending">Pending</option>
              <option value="suspended">Suspended</option>
              <option value="inactive">Inactive</option>
              <option value="archived">Archived</option>
            </Select>

            <Select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | BusinessType)}
            >
              <option value="all">All Business Types</option>
              <option value="Hotel Restaurant">Hotel Restaurant</option>
              <option value="Restaurant">Restaurant</option>
              <option value="Bar / Permit Room">Bar / Permit Room</option>
              <option value="Cafe">Cafe</option>
              <option value="Other">Other</option>
            </Select>

            <Select
              value={onboardingFilter}
              onChange={(e) => setOnboardingFilter(e.target.value as 'all' | OnboardingStage)}
            >
              <option value="all">All Onboarding Stages</option>
              <option value="completed">Setup Complete</option>
              <option value="in_progress">In Progress</option>
              <option value="not_started">Awaiting Setup</option>
            </Select>
          </div>
        </CardHeader>

        <CardContent>
          {businessesQuery.isLoading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Loading registered businesses...
            </div>
          ) : businessesQuery.isError ? (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive">
              {(businessesQuery.error as Error)?.message || 'Failed to load businesses.'}
            </div>
          ) : filteredBusinesses.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No businesses match your current filters.
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto lg:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-xs uppercase text-muted-foreground">
                      <th className="pb-3 pr-3 font-medium">Business Name</th>
                      <th className="pb-3 pr-3 font-medium">Owner</th>
                      <th className="pb-3 pr-3 font-medium">Business Type</th>
                      <th className="pb-3 pr-3 font-medium">City</th>
                      <th className="pb-3 pr-3 font-medium">Registered</th>
                      <th className="pb-3 pr-3 font-medium">Account Status</th>
                      <th className="pb-3 pr-3 font-medium text-right">Users</th>
                      <th className="pb-3 pr-3 font-medium">Plan / Setup</th>
                      <th className="pb-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredBusinesses.map((biz) => (
                      <tr key={biz.id} className="hover:bg-secondary/30">
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-2.5">
                            {biz.logo_url ? (
                              <img
                                src={biz.logo_url}
                                alt={biz.name}
                                className="h-9 w-9 rounded-lg border object-cover"
                              />
                            ) : (
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary">
                                {biz.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                            <div>
                              <Link
                                to={`/admin/businesses/${biz.id}`}
                                className="font-semibold hover:text-primary hover:underline"
                              >
                                {biz.name}
                              </Link>
                              <p className="text-xs text-muted-foreground">/{biz.business_slug}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-medium">{biz.owner_name || 'Unassigned'}</p>
                          <p className="text-xs text-muted-foreground">{biz.owner_email || '—'}</p>
                        </td>
                        <td className="py-3 pr-3 text-xs">{biz.business_type}</td>
                        <td className="py-3 pr-3">{biz.village_city}</td>
                        <td className="py-3 pr-3 text-xs text-muted-foreground">
                          {formatDate(biz.created_at)}
                        </td>
                        <td className="py-3 pr-3">
                          <BusinessStatusBadge status={biz.status} />
                        </td>
                        <td className="py-3 pr-3 text-right font-semibold tabular-nums">
                          {biz.user_count}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="space-y-1">
                            <OnboardingStageBadge stage={biz.onboarding_status} />
                            <p className="text-[11px] text-muted-foreground">{biz.plan_status}</p>
                          </div>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="sm"
                              variant="ghost"
                              title="View Details"
                              onClick={() => navigate(`/admin/businesses/${biz.id}`)}
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Edit Business"
                              onClick={() => navigate(`/admin/businesses/${biz.id}#edit-profile`)}
                            >
                              <Edit3 className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Edit Invoice Layout & Tax"
                              onClick={() => navigate(`/admin/businesses/${biz.id}/invoice`)}
                            >
                              <ReceiptText className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Manage Owner"
                              onClick={() => setOwnerDialogBiz(biz)}
                            >
                              <UserCog className="h-4 w-4" />
                            </Button>
                            {biz.status !== 'active' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-emerald-600 hover:text-emerald-700"
                                title="Activate Business"
                                onClick={() =>
                                  setStatusDialog({ business: biz, targetStatus: 'active' })
                                }
                              >
                                <Power className="h-4 w-4" />
                              </Button>
                            )}
                            {biz.status === 'active' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-amber-600 hover:text-amber-700"
                                title="Suspend Business"
                                onClick={() =>
                                  setStatusDialog({ business: biz, targetStatus: 'suspended' })
                                }
                              >
                                <PauseCircle className="h-4 w-4" />
                              </Button>
                            )}
                            {biz.status !== 'inactive' && biz.status !== 'archived' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-destructive hover:text-destructive"
                                title="Deactivate Business"
                                onClick={() =>
                                  setStatusDialog({ business: biz, targetStatus: 'inactive' })
                                }
                              >
                                <XCircle className="h-4 w-4" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="space-y-3 lg:hidden">
                {filteredBusinesses.map((biz) => (
                  <div key={biz.id} className="rounded-xl border bg-card p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Link
                          to={`/admin/businesses/${biz.id}`}
                          className="text-base font-semibold hover:text-primary"
                        >
                          {biz.name}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {biz.business_type} • {biz.village_city}
                        </p>
                      </div>
                      <BusinessStatusBadge status={biz.status} />
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-muted-foreground">Owner:</span>{' '}
                        <span className="font-medium">{biz.owner_name || 'Unassigned'}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Users:</span>{' '}
                        <span className="font-semibold">{biz.user_count}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">Registered:</span>{' '}
                        <span>{formatDate(biz.created_at)}</span>
                      </div>
                      <div>
                        <OnboardingStageBadge stage={biz.onboarding_status} />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/admin/businesses/${biz.id}`)}
                      >
                        View Details
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/admin/businesses/${biz.id}/invoice`)}
                      >
                        Edit Invoice
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setOwnerDialogBiz(biz)}>
                        Manage Owner
                      </Button>
                      {biz.status !== 'active' ? (
                        <Button
                          size="sm"
                          variant="default"
                          onClick={() => setStatusDialog({ business: biz, targetStatus: 'active' })}
                        >
                          Activate
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() =>
                            setStatusDialog({ business: biz, targetStatus: 'suspended' })
                          }
                        >
                          Suspend
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {statusDialog && (
        <StatusReasonDialog
          open={Boolean(statusDialog)}
          onOpenChange={(open) => !open && setStatusDialog(null)}
          businessId={statusDialog.business.id}
          businessName={statusDialog.business.name}
          targetStatus={statusDialog.targetStatus}
          onSuccess={(msg) => {
            setFeedback(msg);
            refreshAdminQueries();
          }}
        />
      )}

      {ownerDialogBiz && (
        <ManageOwnerDialog
          open={Boolean(ownerDialogBiz)}
          onOpenChange={(open) => !open && setOwnerDialogBiz(null)}
          businessId={ownerDialogBiz.id}
          businessName={ownerDialogBiz.name}
          currentOwnerName={ownerDialogBiz.owner_name}
          currentOwnerEmail={ownerDialogBiz.owner_email}
          onSuccess={(msg) => {
            setFeedback(msg);
            refreshAdminQueries();
          }}
        />
      )}
    </div>
  );
}
