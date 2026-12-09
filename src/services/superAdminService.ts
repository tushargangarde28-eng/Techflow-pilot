import { requireSupabase } from '@/supabase/client';
import type {
  Business,
  BusinessSettings,
  BusinessStatus,
  BusinessType,
  InvoiceTemplateConfig,
  OnboardingStage,
  SubscriptionStatus,
} from '@/types/pos';
import type {
  AdminBusinessDetail,
  AdminBusinessEntitlement,
  AdminBusinessListItem,
  AdminBusinessSubscription,
  CreateBusinessInput,
  OnboardingChecklist,
  PlatformAuditLogEntry,
  PlatformDashboardSummary,
  SubscriptionPlan,
} from '@/types/admin';

export class ProvisioningError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'ProvisioningError';
    this.code = code;
  }
}

async function parseEdgeFunctionError(error: unknown, data: unknown): Promise<ProvisioningError> {
  if (data && typeof data === 'object' && 'error' in data) {
    const d = data as { error?: string; code?: string };
    return new ProvisioningError(d.error || 'Edge Function request failed', d.code);
  }

  if (error && typeof error === 'object' && 'context' in error) {
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const parsed = (await ctx.json()) as { error?: string; code?: string };
        if (parsed?.error) {
          return new ProvisioningError(parsed.error, parsed.code);
        }
      } catch {
        // Ignore non-JSON body
      }
    }
  }

  const rawMsg =
    error instanceof Error ? error.message : 'Unable to complete platform request.';
  if (rawMsg.toLowerCase().includes('failed to send a request to the edge function')) {
    return new ProvisioningError(
      'Edge Function "admin-provision-business" is not deployed or unreachable on Supabase. Deploy it via: npx supabase functions deploy admin-provision-business --project-ref ylrrbmrpxhmbmgjvenxd'
    );
  }

  return new ProvisioningError(rawMsg);
}

export async function fetchPlatformSummary(): Promise<PlatformDashboardSummary> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_get_dashboard_summary');
  if (error) throw error;
  return data as PlatformDashboardSummary;
}

export async function fetchAdminBusinesses(): Promise<AdminBusinessListItem[]> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_list_businesses');
  if (error) throw error;
  return (data ?? []) as AdminBusinessListItem[];
}

export async function fetchAdminBusinessDetail(businessId: string): Promise<AdminBusinessDetail> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_get_business_detail', {
    p_business_id: businessId,
  });
  if (error) throw error;
  return data as AdminBusinessDetail;
}

export async function updateAdminBusinessDetails(params: {
  businessId: string;
  name: string;
  businessType: BusinessType;
  phone?: string;
  email?: string;
  addressLine?: string;
  villageCity?: string;
  district?: string;
  state?: string;
  country?: string;
  pincode?: string;
  legalName?: string;
  gstin?: string;
  fssaiLicense?: string;
  exciseLicense?: string;
  logoUrl?: string;
  ownerName?: string;
  ownerEmail?: string;
}): Promise<Business> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_update_business_details', {
    p_business_id: params.businessId,
    p_name: params.name,
    p_business_type: params.businessType,
    p_phone: params.phone ?? null,
    p_email: params.email ?? null,
    p_address_line: params.addressLine ?? null,
    p_village_city: params.villageCity ?? null,
    p_district: params.district ?? null,
    p_state: params.state ?? null,
    p_country: params.country ?? 'India',
    p_pincode: params.pincode ?? null,
    p_legal_name: params.legalName ?? null,
    p_gstin: params.gstin ?? null,
    p_fssai_license: params.fssaiLicense ?? null,
    p_excise_license: params.exciseLicense ?? null,
    p_logo_url: params.logoUrl ?? null,
    p_owner_name: params.ownerName ?? null,
    p_owner_email: params.ownerEmail ?? null,
  });
  if (error) throw error;
  return data as Business;
}

export async function setAdminBusinessStatus(params: {
  businessId: string;
  status: BusinessStatus;
  reason?: string;
}): Promise<Business> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_set_business_status', {
    p_business_id: params.businessId,
    p_status: params.status,
    p_reason: params.reason ?? null,
  });
  if (error) throw error;
  return data as Business;
}

export async function updateAdminOnboardingStatus(params: {
  businessId: string;
  tablesConfigured: boolean;
  menuConfigured: boolean;
  staffAdded: boolean;
  taxConfigured: boolean;
  onboardingStage: OnboardingStage;
  notes?: string;
}): Promise<OnboardingChecklist> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_update_onboarding_status', {
    p_business_id: params.businessId,
    p_tables_configured: params.tablesConfigured,
    p_menu_configured: params.menuConfigured,
    p_staff_added: params.staffAdded,
    p_tax_configured: params.taxConfigured,
    p_onboarding_stage: params.onboardingStage,
    p_notes: params.notes ?? null,
  });
  if (error) throw error;
  return data as OnboardingChecklist;
}

export async function fetchPlatformAuditLogs(params?: {
  businessId?: string;
  limit?: number;
}): Promise<PlatformAuditLogEntry[]> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_list_platform_audit_logs', {
    p_business_id: params?.businessId ?? null,
    p_limit: params?.limit ?? 100,
  });
  if (error) throw error;
  return (data ?? []) as PlatformAuditLogEntry[];
}

export async function uploadBusinessLogo(file: File, folderKey: string): Promise<string> {
  const sb = requireSupabase();
  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const safeFolder = folderKey.replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `${safeFolder}/logo-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from('business-logos').upload(path, file, {
    upsert: true,
    contentType: file.type,
  });
  if (error) throw error;
  const { data } = sb.storage.from('business-logos').getPublicUrl(path);
  return data.publicUrl;
}

export async function provisionNewBusiness(input: CreateBusinessInput): Promise<{
  business: Business;
  ownerMode: 'created' | 'existing_assigned';
  message: string;
}> {
  const sb = requireSupabase();

  const { data, error } = await sb.functions.invoke('admin-provision-business', {
    body: {
      action: 'create_business',
      ...input,
    },
  });

  if (error || data?.error) {
    throw await parseEdgeFunctionError(error, data);
  }
  return data as {
    business: Business;
    ownerMode: 'created' | 'existing_assigned';
    message: string;
  };
}

export async function resetOwnerPassword(params: {
  businessId: string;
  ownerEmail: string;
  newPassword: string;
}): Promise<{ message: string }> {
  const sb = requireSupabase();

  const { data, error } = await sb.functions.invoke('admin-provision-business', {
    body: {
      action: 'manage_owner',
      businessId: params.businessId,
      mode: 'set_password',
      ownerEmail: params.ownerEmail,
      ownerPassword: params.newPassword,
    },
  });

  if (error || data?.error) {
    throw await parseEdgeFunctionError(error, data);
  }
  return data as { message: string };
}

export async function assignBusinessOwner(params: {
  businessId: string;
  ownerEmail: string;
  ownerFullName?: string;
  ownerPhone?: string;
  ownerPassword?: string;
  allowExistingOwner?: boolean;
}): Promise<{ message: string; assignMode: 'created' | 'existing_assigned' }> {
  const sb = requireSupabase();

  const { data, error } = await sb.functions.invoke('admin-provision-business', {
    body: {
      action: 'manage_owner',
      businessId: params.businessId,
      mode: 'assign_owner',
      ownerEmail: params.ownerEmail,
      ownerFullName: params.ownerFullName,
      ownerPhone: params.ownerPhone,
      ownerPassword: params.ownerPassword,
      allowExistingOwner: params.allowExistingOwner,
    },
  });

  if (error || data?.error) {
    throw await parseEdgeFunctionError(error, data);
  }
  return data as { message: string; assignMode: 'created' | 'existing_assigned' };
}

export async function fetchSubscriptionPlans(): Promise<SubscriptionPlan[]> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_list_subscription_plans');
  if (error) throw error;
  return (data ?? []) as SubscriptionPlan[];
}

export async function assignBusinessSubscription(params: {
  businessId: string;
  planId: string;
  status: SubscriptionStatus;
  isGrandfathered?: boolean;
  trialEndsAt?: string | null;
  notes?: string;
}): Promise<AdminBusinessSubscription> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_assign_business_subscription', {
    p_business_id: params.businessId,
    p_plan_id: params.planId,
    p_status: params.status,
    p_is_grandfathered: Boolean(params.isGrandfathered),
    p_trial_ends_at: params.trialEndsAt ?? null,
    p_notes: params.notes ?? null,
  });
  if (error) throw error;
  return data as AdminBusinessSubscription;
}

export async function upsertBusinessEntitlement(params: {
  businessId: string;
  entitlementKey: string;
  isEnabled: boolean;
  limitValue?: number | null;
  notes?: string;
}): Promise<AdminBusinessEntitlement> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_upsert_business_entitlement', {
    p_business_id: params.businessId,
    p_entitlement_key: params.entitlementKey,
    p_is_enabled: params.isEnabled,
    p_limit_value: params.limitValue ?? null,
    p_notes: params.notes ?? null,
  });
  if (error) throw error;
  return data as AdminBusinessEntitlement;
}

export interface AdminBusinessInvoiceConfig {
  business: Business;
  settings: BusinessSettings | null;
}

export async function fetchAdminBusinessInvoiceConfig(
  businessId: string
): Promise<AdminBusinessInvoiceConfig> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_get_business_invoice_config', {
    p_business_id: businessId,
  });
  if (error) throw error;
  return data as AdminBusinessInvoiceConfig;
}

export async function updateAdminBusinessInvoiceConfig(params: {
  businessId: string;
  name: string;
  legalName?: string;
  addressLine?: string;
  villageCity?: string;
  district?: string;
  state?: string;
  pincode?: string;
  phone?: string;
  gstin?: string;
  fssaiLicense?: string;
  exciseLicense?: string;
  logoUrl?: string;
  invoicePrefixFood: string;
  invoicePrefixLiquor: string;
  invoicePrefixCombined: string;
  defaultFoodTaxPercent: number;
  defaultLiquorTaxPercent: number;
  gstEnabled?: boolean;
  discountEnabled?: boolean;
  bakiEnabled?: boolean;
  serviceChargePercent?: number;
  pricesIncludeTax: boolean;
  allowCombinedFoodLiquorBill: boolean;
  receiptPaperWidthMm: 58 | 80;
  receiptFooterNote?: string;
  upiId?: string;
  upiPayeeName?: string;
  upiQrUrl?: string;
  invoiceTemplate: InvoiceTemplateConfig;
}): Promise<AdminBusinessInvoiceConfig> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_update_business_invoice_config', {
    p_business_id: params.businessId,
    p_name: params.name,
    p_legal_name: params.legalName ?? null,
    p_address_line: params.addressLine ?? null,
    p_village_city: params.villageCity ?? null,
    p_district: params.district ?? null,
    p_state: params.state ?? null,
    p_phone: params.phone ?? null,
    p_gstin: params.gstin ?? null,
    p_fssai_license: params.fssaiLicense ?? null,
    p_excise_license: params.exciseLicense ?? null,
    p_logo_url: params.logoUrl ?? null,
    p_invoice_prefix_food: params.invoicePrefixFood,
    p_invoice_prefix_liquor: params.invoicePrefixLiquor,
    p_invoice_prefix_combined: params.invoicePrefixCombined,
    p_default_food_tax_percent: params.defaultFoodTaxPercent,
    p_default_liquor_tax_percent: params.defaultLiquorTaxPercent,
    p_prices_include_tax: params.pricesIncludeTax,
    p_allow_combined_food_liquor_bill: params.allowCombinedFoodLiquorBill,
    p_receipt_paper_width_mm: params.receiptPaperWidthMm,
    p_receipt_footer_note: params.receiptFooterNote ?? null,
    p_invoice_template: params.invoiceTemplate,
    p_pincode: params.pincode ?? null,
    p_upi_id: params.upiId ?? null,
    p_upi_payee_name: params.upiPayeeName ?? null,
    p_upi_qr_url: params.upiQrUrl ?? null,
    p_service_charge_percent: params.serviceChargePercent ?? 0,
    p_gst_enabled: params.gstEnabled ?? true,
    p_discount_enabled: params.discountEnabled ?? true,
    p_baki_enabled: params.bakiEnabled ?? true,
  });
  if (error) {
    const msg = error.message?.toLowerCase() ?? '';
    if (error.code === 'PGRST202' || msg.includes('could not find the function')) {
      throw new Error(
        'Database migration 202612040023_baki_pending_option.sql must be applied in Supabase SQL Editor to save the Baki toggle.'
      );
    }
    throw error;
  }
  return data as AdminBusinessInvoiceConfig;
}
