import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Building2,
  CreditCard,
  KeyRound,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { AUTH_CONTEXT_QUERY_KEY } from '@/hooks/useAuthContext';
import {
  createStaffAccount,
  fetchRolePermissions,
  fetchStaffRoster,
  ownerRemoveStaffMember,
  updateBusinessDetails,
  updateBusinessSettings,
  updateRolePermission,
  updateStaffMember,
} from '@/services/authService';
import { uploadBusinessLogo } from '@/services/superAdminService';
import type { AppRole, Invoice, InvoiceTemplateConfig } from '@/types/pos';
import { DEFAULT_INVOICE_TEMPLATE, resolveInvoiceTemplate } from '@/utils/receiptFormatter';
import { ThermalReceiptView } from '@/components/billing/ThermalReceiptView';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Select } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type SettingsTab = 'staff' | 'permissions' | 'business' | 'subscription';

const newStaffSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  email: z.string().trim().email('Valid email required'),
  phone: z.string().trim().optional(),
  role: z.enum(['manager', 'cashier']),
  displayTitle: z.string().trim().optional(),
  password: z.string().min(8, 'Temporary password must be at least 8 characters'),
});

type NewStaffFormValues = z.infer<typeof newStaffSchema>;

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { context } = useAuthStore();
  const business = context?.business;
  const settings = context?.settings;
  const businessId = business?.id;

  const [activeTab, setActiveTab] = useState<SettingsTab>('staff');
  const [addStaffOpen, setAddStaffOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Staff roster query
  const staffQuery = useQuery({
    queryKey: ['settings', 'staff', businessId],
    queryFn: () => fetchStaffRoster(businessId!),
    enabled: Boolean(businessId),
  });

  // Role permissions query
  const permsQuery = useQuery({
    queryKey: ['settings', 'permissions', businessId],
    queryFn: () => fetchRolePermissions(businessId!),
    enabled: Boolean(businessId),
  });

  // Toggle permission mutation
  const permMutation = useMutation({
    mutationFn: updateRolePermission,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings', 'permissions', businessId] });
      queryClient.invalidateQueries({ queryKey: AUTH_CONTEXT_QUERY_KEY });
      setFeedback({ type: 'ok', msg: 'Role permission updated and recorded in audit log.' });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to update permission',
      });
    },
  });

  // Update staff role/status mutation
  const staffUpdateMutation = useMutation({
    mutationFn: updateStaffMember,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings', 'staff', businessId] });
      setFeedback({ type: 'ok', msg: 'Staff member updated and logged.' });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to update staff account',
      });
    },
  });

  const staffRemoveMutation = useMutation({
    mutationFn: ownerRemoveStaffMember,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings', 'staff', businessId] });
      setFeedback({ type: 'ok', msg: 'Staff member removed from business.' });
    },
    onError: (err) => {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to remove staff member',
      });
    },
  });

  // Create staff form
  const {
    register: registerStaff,
    handleSubmit: handleStaffSubmit,
    reset: resetStaffForm,
    formState: { errors: staffErrors, isSubmitting: creatingStaff },
  } = useForm<NewStaffFormValues>({
    resolver: zodResolver(newStaffSchema),
    defaultValues: { role: 'cashier' },
  });

  const onCreateStaff = async (values: NewStaffFormValues) => {
    if (!businessId) return;
    setFeedback(null);
    try {
      await createStaffAccount({
        businessId,
        email: values.email,
        password: values.password,
        fullName: values.fullName,
        phone: values.phone,
        role: values.role,
        displayTitle: values.displayTitle,
      });
      setFeedback({ type: 'ok', msg: `Created ${values.role} account for ${values.fullName}.` });
      resetStaffForm({ role: 'cashier', fullName: '', email: '', phone: '', displayTitle: '', password: '' });
      setAddStaffOpen(false);
      queryClient.invalidateQueries({ queryKey: ['settings', 'staff', businessId] });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Could not create staff account. Ensure the create-staff-user Edge Function is deployed.',
      });
    }
  };

  // Business & Tax form state
  const [bizForm, setBizForm] = useState({
    name: business?.name ?? '',
    legal_name: business?.legal_name ?? '',
    logo_url: business?.logo_url ?? '',
    address_line: business?.address_line ?? '',
    village_city: business?.village_city ?? '',
    district: business?.district ?? '',
    state: business?.state ?? '',
    pincode: business?.pincode ?? '',
    phone: business?.phone ?? '',
    email: business?.email ?? '',
    gstin: business?.gstin ?? '',
    fssai_license: business?.fssai_license ?? '',
    excise_license: business?.excise_license ?? '',
    invoice_prefix_food: settings?.invoice_prefix_food ?? 'RP-F',
    invoice_prefix_liquor: settings?.invoice_prefix_liquor ?? 'RP-L',
    invoice_prefix_combined: settings?.invoice_prefix_combined ?? 'RP',
    default_food_tax_percent: String(settings?.default_food_tax_percent ?? 5),
    default_liquor_tax_percent: String(settings?.default_liquor_tax_percent ?? 0),
    gst_enabled: settings?.gst_enabled ?? true,
    discount_enabled: settings?.discount_enabled ?? true,
    service_charge_percent: String(settings?.service_charge_percent ?? 0),
    prices_include_tax: settings?.prices_include_tax ?? false,
    allow_combined_food_liquor_bill: settings?.allow_combined_food_liquor_bill ?? true,
    receipt_paper_width_mm: settings?.receipt_paper_width_mm ?? 80,
    receipt_footer_note: settings?.receipt_footer_note ?? '',
    upi_id: settings?.upi_id ?? '',
    upi_payee_name: settings?.upi_payee_name ?? '',
    upi_qr_url: settings?.upi_qr_url ?? '',
  });
  const [tplForm, setTplForm] = useState<Required<InvoiceTemplateConfig>>(() =>
    resolveInvoiceTemplate(settings?.invoice_template)
  );
  const [savingBiz, setSavingBiz] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  useEffect(() => {
    if (!business) return;
    setBizForm({
      name: business.name ?? '',
      legal_name: business.legal_name ?? '',
      logo_url: business.logo_url ?? '',
      address_line: business.address_line ?? '',
      village_city: business.village_city ?? '',
      district: business.district ?? '',
      state: business.state ?? '',
      pincode: business.pincode ?? '',
      phone: business.phone ?? '',
      email: business.email ?? '',
      gstin: business.gstin ?? '',
      fssai_license: business.fssai_license ?? '',
      excise_license: business.excise_license ?? '',
      invoice_prefix_food: settings?.invoice_prefix_food ?? 'RP-F',
      invoice_prefix_liquor: settings?.invoice_prefix_liquor ?? 'RP-L',
      invoice_prefix_combined: settings?.invoice_prefix_combined ?? 'RP',
      default_food_tax_percent: String(settings?.default_food_tax_percent ?? 5),
      default_liquor_tax_percent: String(settings?.default_liquor_tax_percent ?? 0),
      gst_enabled: settings?.gst_enabled ?? true,
      discount_enabled: settings?.discount_enabled ?? true,
      service_charge_percent: String(settings?.service_charge_percent ?? 0),
      prices_include_tax: settings?.prices_include_tax ?? false,
      allow_combined_food_liquor_bill: settings?.allow_combined_food_liquor_bill ?? true,
      receipt_paper_width_mm: settings?.receipt_paper_width_mm ?? 80,
      receipt_footer_note: settings?.receipt_footer_note ?? '',
      upi_id: settings?.upi_id ?? '',
      upi_payee_name: settings?.upi_payee_name ?? '',
      upi_qr_url: settings?.upi_qr_url ?? '',
    });
    setTplForm(resolveInvoiceTemplate(settings?.invoice_template));
  }, [business, settings]);

  const handleOwnerLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !businessId) return;
    setUploadingLogo(true);
    setFeedback(null);
    try {
      const publicUrl = await uploadBusinessLogo(file, businessId);
      setBizForm((prev) => ({ ...prev, logo_url: publicUrl }));
      setFeedback({ type: 'ok', msg: 'Logo uploaded. Save Business Settings to apply.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Logo upload failed.',
      });
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId) return;
    setSavingBiz(true);
    setFeedback(null);
    try {
      await updateBusinessDetails(businessId, {
        name: bizForm.name,
        legal_name: bizForm.legal_name || null,
        logo_url: bizForm.logo_url || null,
        address_line: bizForm.address_line,
        village_city: bizForm.village_city,
        district: bizForm.district,
        state: bizForm.state,
        pincode: bizForm.pincode || null,
        phone: bizForm.phone || null,
        email: bizForm.email || null,
        gstin: bizForm.gstin || null,
        fssai_license: bizForm.fssai_license || null,
        excise_license: bizForm.excise_license || null,
      });
      await updateBusinessSettings(businessId, {
        invoice_prefix_food: bizForm.invoice_prefix_food,
        invoice_prefix_liquor: bizForm.invoice_prefix_liquor,
        invoice_prefix_combined: bizForm.invoice_prefix_combined,
        default_food_tax_percent: bizForm.gst_enabled ? Number(bizForm.default_food_tax_percent) || 0 : 0,
        default_liquor_tax_percent: bizForm.gst_enabled ? Number(bizForm.default_liquor_tax_percent) || 0 : 0,
        gst_enabled: bizForm.gst_enabled,
        discount_enabled: bizForm.discount_enabled,
        service_charge_percent: Math.max(0, Number(bizForm.service_charge_percent) || 0),
        prices_include_tax: bizForm.prices_include_tax,
        allow_combined_food_liquor_bill: bizForm.allow_combined_food_liquor_bill,
        receipt_paper_width_mm: bizForm.receipt_paper_width_mm as 58 | 80,
        receipt_footer_note: bizForm.receipt_footer_note || null,
        upi_id: bizForm.upi_id.trim() || null,
        upi_payee_name: bizForm.upi_payee_name.trim() || null,
        upi_qr_url: bizForm.upi_qr_url.trim() || null,
        invoice_template: tplForm,
      });
      queryClient.invalidateQueries({ queryKey: AUTH_CONTEXT_QUERY_KEY });
      setFeedback({ type: 'ok', msg: 'Business details and POS billing settings saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to save settings',
      });
    } finally {
      setSavingBiz(false);
    }
  };

  const samplePreviewInvoice: Invoice = useMemo(
    () => ({
      id: 'settings-preview',
      business_id: businessId ?? 'preview',
      order_id: 'preview-order',
      customer_id: null,
      invoice_number: `${bizForm.invoice_prefix_combined || 'RP'}-0042`,
      bill_scope: 'combined',
      status: 'paid',
      subtotal: 405,
      discount_amount: 0,
      discount_reason: null,
      tax_amount:
        Number(bizForm.default_food_tax_percent) > 0
          ? Number(((405 * Number(bizForm.default_food_tax_percent)) / 100).toFixed(2))
          : 0,
      service_charge_amount:
        Number(bizForm.service_charge_percent) > 0
          ? Number(((405 * Number(bizForm.service_charge_percent)) / 100).toFixed(2))
          : 0,
      total_amount: Number(
        (
          405 +
          (Number(bizForm.default_food_tax_percent) > 0
            ? (405 * Number(bizForm.default_food_tax_percent)) / 100
            : 0) +
          (Number(bizForm.service_charge_percent) > 0
            ? (405 * Number(bizForm.service_charge_percent)) / 100
            : 0)
        ).toFixed(2)
      ),
      paid_amount: Number(
        (
          405 +
          (Number(bizForm.default_food_tax_percent) > 0
            ? (405 * Number(bizForm.default_food_tax_percent)) / 100
            : 0) +
          (Number(bizForm.service_charge_percent) > 0
            ? (405 * Number(bizForm.service_charge_percent)) / 100
            : 0)
        ).toFixed(2)
      ),
      balance_amount: 0,
      table_number_snapshot: '1',
      covers_snapshot: 2,
      waiter_name_snapshot: 'TANHAJI',
      order_type_snapshot: 'dine_in',
      business_snapshot: {
        name: bizForm.name || 'HOTEL POS',
        legal_name: bizForm.legal_name || null,
        logo_url: bizForm.logo_url || null,
        address_line: bizForm.address_line,
        village_city: bizForm.village_city,
        district: bizForm.district,
        state: bizForm.state,
        pincode: bizForm.pincode || null,
        phone: bizForm.phone || null,
        gstin: bizForm.gstin || null,
        fssai_license: bizForm.fssai_license || null,
        excise_license: bizForm.excise_license || null,
        paper_width_mm: bizForm.receipt_paper_width_mm as 58 | 80,
        upi_id: bizForm.upi_id || null,
        upi_payee_name: bizForm.upi_payee_name || bizForm.name || null,
        upi_qr_url: bizForm.upi_qr_url || null,
        footer_note: bizForm.receipt_footer_note || null,
        invoice_template: tplForm,
      },
      issued_at: new Date().toISOString(),
      issued_by: 'owner',
      cancelled_at: null,
      cancellation_reason: null,
      invoice_items: [
        {
          id: 'p1',
          invoice_id: 'settings-preview',
          order_item_id: null,
          menu_item_id: 'm1',
          item_name_snapshot: 'Mineral Water',
          billing_category: 'food',
          unit_snapshot: 'btl',
          unit_price: 20,
          cost_price_snapshot: null,
          tax_percent: 0,
          quantity: 1,
          line_subtotal: 20,
          line_tax: 0,
          line_total: 20,
        },
        {
          id: 'p2',
          invoice_id: 'settings-preview',
          order_item_id: null,
          menu_item_id: 'm2',
          item_name_snapshot: 'Lasooni Methi',
          billing_category: 'food',
          notes_snapshot: 'Medium spicy',
          unit_snapshot: 'plate',
          unit_price: 160,
          cost_price_snapshot: null,
          tax_percent: 0,
          quantity: 1,
          line_subtotal: 160,
          line_tax: 0,
          line_total: 160,
        },
        {
          id: 'p3',
          invoice_id: 'settings-preview',
          order_item_id: null,
          menu_item_id: 'm3',
          item_name_snapshot: 'Roti',
          billing_category: 'food',
          unit_snapshot: 'pc',
          unit_price: 17,
          cost_price_snapshot: null,
          tax_percent: 0,
          quantity: 5,
          line_subtotal: 85,
          line_tax: 0,
          line_total: 85,
        },
        {
          id: 'p4',
          invoice_id: 'settings-preview',
          order_item_id: null,
          menu_item_id: 'm4',
          item_name_snapshot: 'Jeera Rice Half',
          billing_category: 'food',
          unit_snapshot: 'plate',
          unit_price: 70,
          cost_price_snapshot: null,
          tax_percent: 0,
          quantity: 2,
          line_subtotal: 140,
          line_tax: 0,
          line_total: 140,
        },
      ],
    }),
    [businessId, bizForm, tplForm]
  );

  // Group role_permissions by permission_key
  const permissionMatrix = (() => {
    const rows = permsQuery.data ?? [];
    const grouped = new Map<
      string,
      {
        permissionKey: string;
        description: string;
        roles: Partial<Record<AppRole, boolean>>;
      }
    >();
    for (const row of rows) {
      const existing = grouped.get(row.permission_key) ?? {
        permissionKey: row.permission_key,
        description: row.description ?? row.permission_key,
        roles: {},
      };
      existing.roles[row.role] = row.is_allowed;
      grouped.set(row.permission_key, existing);
    }
    return Array.from(grouped.values());
  })();

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Settings &amp; Access Control</h2>
          <p className="text-sm text-muted-foreground">
            Owner-only management of staff accounts, server-enforced permissions, and GST/invoice settings.
          </p>
        </div>

        {activeTab === 'staff' && (
          <Button onClick={() => setAddStaffOpen(true)} className="gap-2">
            <UserPlus className="h-4 w-4" />
            Add Staff Account
          </Button>
        )}
      </div>

      {feedback && (
        <div
          className={cn(
            'rounded-xl border px-4 py-3 text-sm font-medium',
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          )}
        >
          {feedback.msg}
        </div>
      )}

      {/* Responsive Tab Selector */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar border-b pb-3">
        {[
          { id: 'staff' as const, label: 'Staff Accounts', icon: Users },
          { id: 'permissions' as const, label: 'Role Permissions', icon: KeyRound },
          { id: 'business' as const, label: 'Business & Tax', icon: Building2 },
          { id: 'subscription' as const, label: 'Plan & Access', icon: CreditCard },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors',
                active
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'bg-card text-muted-foreground border hover:bg-secondary hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: STAFF ACCOUNTS */}
      {activeTab === 'staff' && (
        <Card>
          <CardHeader>
            <CardTitle>Staff Members</CardTitle>
            <CardDescription>
              Only the Owner can create or modify Manager and Cashier accounts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {staffQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading staff roster...</p>
            ) : staffQuery.isError ? (
              <p className="text-sm text-destructive">Failed to load staff roster.</p>
            ) : (
              <div className="space-y-3">
                {(staffQuery.data ?? []).map((member) => {
                  const isSelf = member.user_id === context?.profile?.id;
                  return (
                    <div
                      key={member.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-semibold">
                            {member.profile?.full_name ?? 'Staff User'}
                          </span>
                          <Badge variant={member.is_active ? 'success' : 'destructive'}>
                            {member.is_active ? 'Active' : 'Disabled'}
                          </Badge>
                          {isSelf && <Badge variant="outline">You</Badge>}
                        </div>
                        <p className="truncate text-xs text-muted-foreground">
                          {member.profile?.email} {member.profile?.phone ? `• ${member.profile.phone}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <Select
                          value={member.role}
                          disabled={isSelf || staffUpdateMutation.isPending}
                          onChange={(e) =>
                            staffUpdateMutation.mutate({
                              businessId: businessId!,
                              memberId: member.id,
                              role: e.target.value as AppRole,
                              isActive: member.is_active,
                            })
                          }
                          className="w-36 h-9"
                        >
                          <option value="owner">Owner</option>
                          <option value="manager">Manager</option>
                          <option value="cashier">Cashier</option>
                        </Select>

                        <div className="flex items-center gap-2">
                          <span className="text-xs text-muted-foreground">Active</span>
                          <Switch
                            checked={member.is_active}
                            disabled={isSelf || staffUpdateMutation.isPending}
                            onCheckedChange={(checked) =>
                              staffUpdateMutation.mutate({
                                businessId: businessId!,
                                memberId: member.id,
                                role: member.role,
                                isActive: checked,
                              })
                            }
                          />
                        </div>

                        {!isSelf && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-destructive"
                            disabled={staffRemoveMutation.isPending}
                            onClick={() => {
                              if (
                                !window.confirm(
                                  `Remove ${member.profile?.full_name ?? 'this staff member'} from ${business?.name ?? 'this business'}?`
                                )
                              ) {
                                return;
                              }
                              staffRemoveMutation.mutate({
                                businessId: businessId!,
                                memberId: member.id,
                              });
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 2: ROLE PERMISSIONS MATRIX */}
      {activeTab === 'permissions' && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Server-Enforced Role Permissions
            </CardTitle>
            <CardDescription>
              Changes apply directly to PostgreSQL RLS policies and RPC checks. Owner always retains full access.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {permsQuery.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading permissions...</p>
            ) : (
              <div className="space-y-2.5">
                {permissionMatrix.map((item) => (
                  <div
                    key={item.permissionKey}
                    className="flex flex-col justify-between gap-3 rounded-xl border p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold">{item.description}</p>
                      <p className="truncate font-mono text-xs text-muted-foreground">
                        {item.permissionKey}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2 border-t pt-2.5 sm:flex sm:shrink-0 sm:items-center sm:gap-4 sm:border-t-0 sm:pt-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Owner</span>
                        <Switch checked={true} disabled />
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Manager</span>
                        <Switch
                          checked={Boolean(item.roles.manager)}
                          disabled={permMutation.isPending}
                          onCheckedChange={(val) =>
                            permMutation.mutate({
                              businessId: businessId!,
                              role: 'manager',
                              permissionKey: item.permissionKey,
                              isAllowed: val,
                            })
                          }
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-muted-foreground">Cashier</span>
                        <Switch
                          checked={Boolean(item.roles.cashier)}
                          disabled={permMutation.isPending}
                          onCheckedChange={(val) =>
                            permMutation.mutate({
                              businessId: businessId!,
                              role: 'cashier',
                              permissionKey: item.permissionKey,
                              isAllowed: val,
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* TAB 3: BUSINESS & TAX SETTINGS */}
      {activeTab === 'business' && (
        <form onSubmit={handleSaveBusiness} className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Hotel &amp; License Details</CardTitle>
              <CardDescription>Printed on invoices and PDF reports.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Display Name</Label>
                <Input
                  value={bizForm.name}
                  onChange={(e) => setBizForm({ ...bizForm, name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Legal Business Name</Label>
                <Input
                  value={bizForm.legal_name}
                  onChange={(e) => setBizForm({ ...bizForm, legal_name: e.target.value })}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Business Logo (Upload or URL)</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    className="flex-1"
                    value={bizForm.logo_url}
                    placeholder="https://... (optional)"
                    onChange={(e) => setBizForm({ ...bizForm, logo_url: e.target.value })}
                  />
                  <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-secondary">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingLogo ? 'Uploading...' : 'Upload Logo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      className="hidden"
                      onChange={handleOwnerLogoUpload}
                      disabled={uploadingLogo}
                    />
                  </label>
                  {bizForm.logo_url && (
                    <img
                      src={bizForm.logo_url}
                      alt="Business logo"
                      className="h-10 w-10 rounded-lg border object-cover"
                    />
                  )}
                </div>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Address Line</Label>
                <Input
                  value={bizForm.address_line}
                  onChange={(e) => setBizForm({ ...bizForm, address_line: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>City / Town</Label>
                <Input
                  value={bizForm.village_city}
                  onChange={(e) => setBizForm({ ...bizForm, village_city: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>District</Label>
                <Input
                  value={bizForm.district}
                  onChange={(e) => setBizForm({ ...bizForm, district: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>State</Label>
                <Input
                  value={bizForm.state}
                  onChange={(e) => setBizForm({ ...bizForm, state: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Pincode</Label>
                <Input
                  value={bizForm.pincode}
                  onChange={(e) => setBizForm({ ...bizForm, pincode: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Contact Phone</Label>
                <Input
                  value={bizForm.phone}
                  onChange={(e) => setBizForm({ ...bizForm, phone: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Business Email</Label>
                <Input
                  type="email"
                  value={bizForm.email}
                  onChange={(e) => setBizForm({ ...bizForm, email: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>GSTIN</Label>
                <Input
                  value={bizForm.gstin}
                  onChange={(e) => setBizForm({ ...bizForm, gstin: e.target.value })}
                  placeholder="27XXXXX..."
                />
              </div>
              <div className="space-y-1.5">
                <Label>FSSAI License No.</Label>
                <Input
                  value={bizForm.fssai_license}
                  onChange={(e) => setBizForm({ ...bizForm, fssai_license: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>State Excise / Bar License</Label>
                <Input
                  value={bizForm.excise_license}
                  onChange={(e) => setBizForm({ ...bizForm, excise_license: e.target.value })}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Tax, Invoice &amp; Thermal Printer Configuration</CardTitle>
              <CardDescription>
                Defaults for Food &amp; Liquor billing and 58mm/80mm thermal receipts.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <Label>Food Invoice Prefix</Label>
                <Input
                  value={bizForm.invoice_prefix_food}
                  onChange={(e) => setBizForm({ ...bizForm, invoice_prefix_food: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label>Liquor Invoice Prefix</Label>
                <Input
                  value={bizForm.invoice_prefix_liquor}
                  onChange={(e) =>
                    setBizForm({ ...bizForm, invoice_prefix_liquor: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Combined Bill Prefix</Label>
                <Input
                  value={bizForm.invoice_prefix_combined}
                  onChange={(e) =>
                    setBizForm({ ...bizForm, invoice_prefix_combined: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Default Food Tax (%)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={bizForm.default_food_tax_percent}
                  onChange={(e) =>
                    setBizForm({ ...bizForm, default_food_tax_percent: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Default Liquor Tax (%)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={bizForm.default_liquor_tax_percent}
                  onChange={(e) =>
                    setBizForm({ ...bizForm, default_liquor_tax_percent: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Thermal Paper Width</Label>
                <Select
                  value={String(bizForm.receipt_paper_width_mm)}
                  onChange={(e) =>
                    setBizForm({
                      ...bizForm,
                      receipt_paper_width_mm: Number(e.target.value) as 58 | 80,
                    })
                  }
                >
                  <option value="80">80mm Thermal</option>
                  <option value="58">58mm Thermal</option>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Service Charge (%)</Label>
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={bizForm.service_charge_percent}
                  onChange={(e) =>
                    setBizForm({ ...bizForm, service_charge_percent: e.target.value })
                  }
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label>UPI ID (for Receipt Payment QR)</Label>
                <Input
                  value={bizForm.upi_id}
                  onChange={(e) => setBizForm({ ...bizForm, upi_id: e.target.value })}
                  placeholder="hotel@okaxis"
                />
              </div>
              <div className="space-y-1.5">
                <Label>UPI Payee Name (Optional)</Label>
                <Input
                  value={bizForm.upi_payee_name}
                  onChange={(e) => setBizForm({ ...bizForm, upi_payee_name: e.target.value })}
                  placeholder={bizForm.name || 'Hotel Name'}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <Label>Custom Static UPI QR Image URL (Optional — auto-generated from UPI ID if blank)</Label>
                <Input
                  value={bizForm.upi_qr_url}
                  onChange={(e) => setBizForm({ ...bizForm, upi_qr_url: e.target.value })}
                  placeholder="https://... (optional)"
                />
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border p-3 sm:col-span-2 lg:col-span-3">
                <div>
                  <p className="text-sm font-medium">Allow Combined Food + Liquor Bills</p>
                  <p className="text-xs text-muted-foreground">
                    Enable generating a combined invoice alongside separate Food and Bar bills.
                  </p>
                </div>
                <Switch
                  checked={bizForm.allow_combined_food_liquor_bill}
                  onCheckedChange={(v) =>
                    setBizForm({ ...bizForm, allow_combined_food_liquor_bill: v })
                  }
                />
              </div>
              <div className="space-y-1.5 lg:col-span-2">
                <Label>Thank You Greeting</Label>
                <Input
                  value={tplForm.thank_you_text}
                  onChange={(e) =>
                    setTplForm((prev) => ({ ...prev, thank_you_text: e.target.value }))
                  }
                  placeholder="THANK YOU! VISIT AGAIN!"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-1">
                <Label>Tax Label Mode</Label>
                <Select
                  value={tplForm.tax_label_mode}
                  onChange={(e) =>
                    setTplForm((prev) => ({
                      ...prev,
                      tax_label_mode: e.target.value === 'gst_single' ? 'gst_single' : 'cgst_sgst',
                    }))
                  }
                >
                  <option value="cgst_sgst">CGST + SGST</option>
                  <option value="gst_single">Single GST</option>
                </Select>
              </div>
              <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                <Label>Receipt Footer Message (Optional)</Label>
                <Input
                  value={bizForm.receipt_footer_note}
                  onChange={(e) => setBizForm({ ...bizForm, receipt_footer_note: e.target.value })}
                  placeholder="Optional custom note below THANK YOU"
                />
              </div>

              {/* Thermal Receipt Visibility Controls */}
              <div className="border-t pt-4 sm:col-span-2 lg:col-span-3">
                <p className="mb-2.5 text-sm font-semibold">Thermal Receipt Fields</p>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {[
                    { key: 'show_logo' as const, label: 'Show Restaurant Logo' },
                    { key: 'show_waiter' as const, label: 'Show Waiter Name' },
                    { key: 'show_table_or_order' as const, label: 'Show Table / Order No.' },
                    { key: 'show_covers' as const, label: 'Show Number of Covers' },
                    { key: 'show_gstin' as const, label: 'Show GSTIN Header' },
                    { key: 'show_tax_breakdown' as const, label: 'Show GST Breakdown' },
                    { key: 'show_qr_code' as const, label: 'Show UPI Payment QR' },
                    { key: 'show_footer_note' as const, label: 'Show Footer Message' },
                    { key: 'show_item_notes' as const, label: 'Show Item Modifiers / Notes' },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium"
                    >
                      <span>{item.label}</span>
                      <Switch
                        checked={Boolean(tplForm[item.key])}
                        onCheckedChange={(v) =>
                          setTplForm((prev) => ({ ...prev, [item.key]: v }))
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle>Thermal Receipt Preview ({bizForm.receipt_paper_width_mm}mm)</CardTitle>
                  <CardDescription>
                    Live black-and-white receipt preview reflecting your current settings.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="self-start sm:self-auto"
                  onClick={() => setTplForm(DEFAULT_INVOICE_TEMPLATE)}
                >
                  Reset Layout Defaults
                </Button>
              </div>
            </CardHeader>
            <CardContent className="mx-4 mb-4 flex justify-center overflow-x-auto rounded-xl bg-slate-100 p-4 pt-4 dark:bg-slate-900 sm:mx-5 sm:mb-5">
              <ThermalReceiptView
                invoice={samplePreviewInvoice}
                paperWidthMm={(bizForm.receipt_paper_width_mm as 58 | 80) || 80}
              />
            </CardContent>
          </Card>

          <div className="flex justify-end">
            <Button type="submit" size="lg" disabled={savingBiz}>
              {savingBiz ? 'Saving Settings...' : 'Save Business Settings'}
            </Button>
          </div>
        </form>
      )}

      {/* TAB 4: SUBSCRIPTION & PLAN INFORMATION */}
      {activeTab === 'subscription' && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-primary" />
                  Account Plan &amp; Entitlements
                </CardTitle>
                <CardDescription>
                  Read-only summary of your Techflow Pilot plan and active module limits.
                </CardDescription>
              </div>
              <Badge variant="success">
                {context?.subscription?.billing_enabled ? 'Billing Active' : 'Free Early Access'}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border bg-secondary/40 p-3.5">
                <p className="text-xs text-muted-foreground">Current Plan</p>
                <p className="mt-1 text-sm font-semibold">
                  {context?.subscription?.plan_name ?? 'Techflow Pilot Early Access (Free)'}
                </p>
              </div>
              <div className="rounded-xl border bg-secondary/40 p-3.5">
                <p className="text-xs text-muted-foreground">Account Mode</p>
                <p className="mt-1 text-sm font-semibold capitalize">
                  {context?.subscription?.status?.replace('_', ' ') ?? 'Free Access'}
                  {context?.subscription?.is_grandfathered ? ' (Founding Business)' : ''}
                </p>
              </div>
              <div className="rounded-xl border bg-secondary/40 p-3.5">
                <p className="text-xs text-muted-foreground">Billing Collection</p>
                <p className="mt-1 text-sm font-semibold">
                  {context?.subscription?.billing_enabled ? 'Enabled' : 'Not Activated (Free)'}
                </p>
              </div>
            </div>

            {context?.subscription?.entitlements && context.subscription.entitlements.length > 0 && (
              <div className="rounded-xl border divide-y">
                {context.subscription.entitlements.map((ent) => (
                  <div
                    key={ent.entitlement_key}
                    className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm"
                  >
                    <span className="min-w-0 truncate font-medium">{ent.entitlement_key}</span>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        {ent.limit_value === null ? 'Unlimited' : `Limit: ${ent.limit_value}`}
                      </span>
                      <Badge variant={ent.is_enabled ? 'success' : 'secondary'}>
                        {ent.is_enabled ? 'Enabled' : 'Disabled'}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ADD STAFF MODAL */}
      <Dialog open={addStaffOpen} onOpenChange={setAddStaffOpen}>
        <DialogContent onClose={() => setAddStaffOpen(false)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" /> Create Staff Account
            </DialogTitle>
            <DialogDescription>
              Creates a Supabase Auth login via the secure Edge Function and assigns their role.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleStaffSubmit(onCreateStaff)} className="space-y-3.5">
            <div className="space-y-1">
              <Label>Full Name</Label>
              <Input placeholder="e.g. Ganesh Shinde" {...registerStaff('fullName')} />
              {staffErrors.fullName && (
                <p className="text-xs text-destructive">{staffErrors.fullName.message}</p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Email</Label>
                <Input type="email" placeholder="staff@hotelnewonkar.in" {...registerStaff('email')} />
                {staffErrors.email && (
                  <p className="text-xs text-destructive">{staffErrors.email.message}</p>
                )}
              </div>
              <div className="space-y-1">
                <Label>Phone (Optional)</Label>
                <Input placeholder="98XXXXXXXX" {...registerStaff('phone')} />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Role</Label>
                <Select {...registerStaff('role')}>
                  <option value="cashier">Cashier</option>
                  <option value="manager">Manager</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Title (Optional)</Label>
                <Input placeholder="e.g. Bar Cashier" {...registerStaff('displayTitle')} />
              </div>
            </div>

            <div className="space-y-1">
              <Label>Temporary Password</Label>
              <Input type="password" placeholder="Min 8 characters" {...registerStaff('password')} />
              {staffErrors.password && (
                <p className="text-xs text-destructive">{staffErrors.password.message}</p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddStaffOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={creatingStaff}>
                {creatingStaff ? 'Creating...' : 'Create Account'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
