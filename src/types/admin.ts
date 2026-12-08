import type {
  AppRole,
  Business,
  BusinessStatus,
  BusinessType,
  OnboardingStage,
  SubscriptionStatus,
} from '@/types/pos';

export interface PlatformDashboardSummary {
  total_businesses: number;
  active_businesses: number;
  inactive_businesses: number;
  suspended_businesses: number;
  pending_businesses: number;
  archived_businesses: number;
  awaiting_setup_businesses: number;
  recent_businesses: number;
  total_registered_users: number;
}

export interface AdminBusinessListItem {
  id: string;
  name: string;
  business_slug: string;
  business_type: BusinessType;
  owner_name: string | null;
  owner_email: string | null;
  phone: string | null;
  email: string | null;
  address_line: string;
  village_city: string;
  district: string;
  state: string;
  country: string;
  pincode: string | null;
  logo_url: string | null;
  status: BusinessStatus;
  onboarding_status: OnboardingStage;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  activated_at: string | null;
  deactivated_at: string | null;
  suspended_at: string | null;
  archived_at: string | null;
  user_count: number;
  plan_status: string;
  tables_configured: boolean;
  menu_configured: boolean;
  staff_added: boolean;
  tax_configured: boolean;
}

export interface OnboardingChecklist {
  business_id: string;
  tables_configured: boolean;
  menu_configured: boolean;
  staff_added: boolean;
  tax_configured: boolean;
  completed_at: string | null;
  notes: string | null;
  updated_at: string;
}

export interface AdminBusinessMemberSummary {
  id: string;
  user_id: string;
  role: AppRole;
  display_title: string | null;
  is_active: boolean;
  created_at: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  profile_active: boolean;
}

export interface PlatformAuditLogEntry {
  id: string;
  actor_id?: string | null;
  actor_name: string;
  actor_email: string | null;
  business_id?: string | null;
  business_name?: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reason: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: string;
}

export interface SubscriptionPlan {
  id: string;
  plan_code: string;
  name: string;
  description: string | null;
  billing_interval: 'free' | 'monthly' | 'yearly' | 'custom';
  price_inr: number;
  is_billing_enabled: boolean;
  is_public: boolean;
  is_active: boolean;
  sort_order: number;
  default_limits: Record<string, unknown>;
}

export interface AdminBusinessSubscription {
  id: string;
  business_id: string;
  plan_id: string;
  plan_code: string;
  plan_name: string;
  price_inr: number;
  billing_interval: 'free' | 'monthly' | 'yearly' | 'custom';
  status: SubscriptionStatus;
  billing_enabled: boolean;
  is_grandfathered: boolean;
  trial_starts_at: string | null;
  trial_ends_at: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
  notes: string | null;
  updated_at: string;
}

export interface AdminBusinessEntitlement {
  id: string;
  business_id: string;
  entitlement_key: string;
  is_enabled: boolean;
  limit_value: number | null;
  source: 'plan' | 'override';
  notes: string | null;
  updated_at: string;
}

export interface AdminBusinessDetail {
  business: Business & {
    suspended_at?: string | null;
    archived_at?: string | null;
  };
  onboarding: OnboardingChecklist | null;
  members: AdminBusinessMemberSummary[];
  audit_logs: PlatformAuditLogEntry[];
  plan_status: string;
  subscription?: AdminBusinessSubscription | null;
  entitlements?: AdminBusinessEntitlement[];
  available_plans?: SubscriptionPlan[];
}

export interface CreateBusinessInput {
  businessName: string;
  businessType: BusinessType;
  phone?: string;
  email?: string;
  addressLine: string;
  city: string;
  district?: string;
  state: string;
  country: string;
  pincode?: string;
  logoUrl?: string;
  ownerFullName: string;
  ownerEmail: string;
  ownerPhone?: string;
  ownerPassword?: string;
  initialStatus: Extract<BusinessStatus, 'pending' | 'active' | 'inactive'>;
  onboardingStatus: OnboardingStage;
  allowExistingOwner?: boolean;
}
