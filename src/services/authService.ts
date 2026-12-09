import { requireSupabase } from '@/supabase/client';
import type {
  AppRole,
  Business,
  BusinessContext,
  BusinessMember,
  BusinessSettings,
  RolePermissionRow,
} from '@/types/pos';

export async function signInWithEmail(email: string, password: string) {
  const sb = requireSupabase();
  const { data, error } = await sb.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signOutUser() {
  const sb = requireSupabase();
  const { error } = await sb.auth.signOut();
  if (error) throw error;
}

export async function fetchMyBusinessContext(
  selectedBusinessId?: string | null
): Promise<BusinessContext | null> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc(
    'get_my_business_context',
    selectedBusinessId ? { p_business_id: selectedBusinessId } : {}
  );
  if (error) throw error;
  return (data as BusinessContext | null) ?? null;
}

export async function fetchRolePermissions(businessId: string): Promise<RolePermissionRow[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('role_permissions')
    .select('*')
    .eq('business_id', businessId)
    .order('permission_key', { ascending: true });

  if (error) throw error;
  return (data ?? []) as RolePermissionRow[];
}

export async function updateRolePermission(params: {
  businessId: string;
  role: AppRole;
  permissionKey: string;
  isAllowed: boolean;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('update_role_permission', {
    p_business_id: params.businessId,
    p_role: params.role,
    p_permission_key: params.permissionKey,
    p_is_allowed: params.isAllowed,
  });
  if (error) throw error;
  return data as RolePermissionRow;
}

export async function fetchStaffRoster(businessId: string): Promise<BusinessMember[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('business_members')
    .select('*, profile:profiles(*)')
    .eq('business_id', businessId)
    .order('created_at', { ascending: true });

  if (error) throw error;
  return (data ?? []) as BusinessMember[];
}

export async function updateStaffMember(params: {
  businessId: string;
  memberId: string;
  role: AppRole;
  isActive: boolean;
  displayTitle?: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('update_staff_member', {
    p_business_id: params.businessId,
    p_member_id: params.memberId,
    p_role: params.role,
    p_is_active: params.isActive,
    p_display_title: params.displayTitle ?? null,
  });
  if (error) throw error;
  return data as BusinessMember;
}

export async function createStaffAccount(params: {
  businessId: string;
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  role: 'manager' | 'cashier';
  displayTitle?: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.functions.invoke('create-staff-user', {
    body: params,
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function updateBusinessDetails(
  businessId: string,
  updates: Partial<
    Pick<
      Business,
      | 'name'
      | 'legal_name'
      | 'business_type'
      | 'logo_url'
      | 'address_line'
      | 'village_city'
      | 'district'
      | 'state'
      | 'pincode'
      | 'phone'
      | 'email'
      | 'gstin'
      | 'fssai_license'
      | 'excise_license'
    >
  >
) {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('businesses')
    .update(updates)
    .eq('id', businessId)
    .select('*')
    .single();
  if (error) throw error;
  return data as Business;
}

export async function updateBusinessSettings(
  businessId: string,
  updates: Partial<
    Pick<
      BusinessSettings,
      | 'invoice_prefix_food'
      | 'invoice_prefix_liquor'
      | 'invoice_prefix_combined'
      | 'default_food_tax_percent'
      | 'default_liquor_tax_percent'
      | 'gst_enabled'
      | 'discount_enabled'
      | 'baki_enabled'
      | 'service_charge_percent'
      | 'prices_include_tax'
      | 'allow_combined_food_liquor_bill'
      | 'receipt_paper_width_mm'
      | 'receipt_footer_note'
      | 'upi_id'
      | 'upi_payee_name'
      | 'upi_qr_url'
      | 'invoice_template'
    >
  >
) {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('business_settings')
    .update(updates)
    .eq('business_id', businessId)
    .select('*')
    .single();
  if (error) throw error;
  return data as BusinessSettings;
}

export async function ownerRemoveStaffMember(params: {
  businessId: string;
  memberId: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_remove_staff_member', {
    p_business_id: params.businessId,
    p_member_id: params.memberId,
  });
  if (error) throw error;
  return Boolean(data);
}
