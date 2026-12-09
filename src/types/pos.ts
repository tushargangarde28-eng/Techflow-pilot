export type AppRole = 'owner' | 'manager' | 'cashier';

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'other';

export type PermissionKey =
  | 'tables.view'
  | 'tables.configure'
  | 'tables.update_status'
  | 'orders.create'
  | 'orders.update'
  | 'orders.remove_item'
  | 'orders.cancel'
  | 'billing.view'
  | 'billing.generate'
  | 'billing.apply_discount'
  | 'billing.accept_payment'
  | 'billing.reprint'
  | 'billing.cancel_or_refund'
  | 'menu.view'
  | 'menu.toggle_availability'
  | 'menu.manage'
  | 'inventory.view'
  | 'inventory.manage'
  | 'expenses.view'
  | 'expenses.manage'
  | 'customers.manage'
  | 'reports.view_operational'
  | 'reports.view_financial'
  | 'audit.view'
  | 'settings.manage';

export interface Profile {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  avatar_url: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type BusinessType =
  | 'Restaurant'
  | 'Hotel Restaurant'
  | 'Bar / Permit Room'
  | 'Cafe'
  | 'Other';

export type BusinessStatus = 'pending' | 'active' | 'suspended' | 'inactive' | 'archived';

export type OnboardingStage = 'not_started' | 'in_progress' | 'completed';

export interface Business {
  id: string;
  name: string;
  business_slug: string;
  business_type: BusinessType;
  owner_name: string | null;
  owner_email: string | null;
  logo_url: string | null;
  legal_name: string | null;
  address_line: string;
  village_city: string;
  district: string;
  state: string;
  country: string;
  pincode: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  fssai_license: string | null;
  excise_license: string | null;
  currency_code: string;
  timezone: string;
  status: BusinessStatus;
  onboarding_status: OnboardingStage;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
  activated_at?: string | null;
  deactivated_at?: string | null;
}

export interface MembershipSummary {
  membership_id: string;
  business_id: string;
  business_name: string;
  business_slug: string;
  business_type: BusinessType;
  business_status: BusinessStatus;
  logo_url: string | null;
  role: AppRole;
  display_title: string | null;
}

export interface BusinessMember {
  id: string;
  business_id: string;
  user_id: string;
  role: AppRole;
  display_title: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  profile?: Profile;
}

export interface InvoiceTemplateConfig {
  header_title?: string;
  custom_header_note?: string;
  show_logo?: boolean;
  show_legal_name?: boolean;
  show_address?: boolean;
  show_city_line?: boolean;
  show_phone?: boolean;
  show_gstin?: boolean;
  show_fssai?: boolean;
  show_excise?: boolean;
  show_table_or_order?: boolean;
  show_waiter?: boolean;
  show_covers?: boolean;
  show_customer_details?: boolean;
  show_category_headers?: boolean;
  show_item_notes?: boolean;
  show_item_rate_breakdown?: boolean;
  show_tax_breakdown?: boolean;
  show_service_charge?: boolean;
  tax_label_mode?: 'cgst_sgst' | 'gst_single';
  show_discount_line?: boolean;
  show_payment_status?: boolean;
  show_qr_code?: boolean;
  show_footer_note?: boolean;
  thank_you_text?: string;
  show_powered_by?: boolean;
}

export interface BusinessSettings {
  id: string;
  business_id: string;
  invoice_prefix_food: string;
  invoice_prefix_liquor: string;
  invoice_prefix_combined: string;
  default_food_tax_percent: number;
  default_liquor_tax_percent: number;
  gst_enabled?: boolean;
  discount_enabled?: boolean;
  baki_enabled?: boolean;
  service_charge_percent?: number;
  prices_include_tax: boolean;
  allow_combined_food_liquor_bill: boolean;
  receipt_paper_width_mm: 58 | 80;
  receipt_footer_note: string | null;
  upi_id?: string | null;
  upi_payee_name?: string | null;
  upi_qr_url?: string | null;
  enabled_payment_methods: PaymentMethod[];
  invoice_template?: InvoiceTemplateConfig;
}

export interface RolePermissionRow {
  id: string;
  business_id: string;
  role: AppRole;
  permission_key: string;
  description: string | null;
  is_allowed: boolean;
  updated_at: string;
}

export type SubscriptionStatus =
  | 'free_access'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'paused'
  | 'cancelled'
  | 'expired';

export interface BusinessEntitlementSummary {
  entitlement_key: string;
  is_enabled: boolean;
  limit_value: number | null;
  source: 'plan' | 'override';
}

export interface BusinessSubscriptionSummary {
  plan_code: string;
  plan_name: string;
  status: SubscriptionStatus;
  billing_enabled: boolean;
  is_grandfathered: boolean;
  trial_ends_at: string | null;
  current_period_end: string | null;
  entitlements: BusinessEntitlementSummary[];
}

export interface BusinessContext {
  is_platform_admin?: boolean;
  profile: Profile | null;
  memberships?: MembershipSummary[];
  membership: BusinessMember | null;
  business: Business | null;
  settings: BusinessSettings | null;
  permissions: Record<string, boolean>;
  subscription?: BusinessSubscriptionSummary | null;
}

// ============================================================================
// Phase 2: Tables, Orders, Menu Lookup & Dashboard Types
// ============================================================================

export type TableStatus = 'available' | 'occupied' | 'reserved' | 'bill_pending' | 'cleaning';
export type OrderType = 'dine_in' | 'takeaway' | 'parcel';
export type OrderStatus = 'new' | 'in_progress' | 'ready' | 'completed' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'partial' | 'paid' | 'refunded';
export type BillingCategory = 'food' | 'liquor';

export interface RestaurantTable {
  id: string;
  business_id: string;
  table_number: string;
  table_name: string;
  section: string;
  seating_capacity: number;
  status: TableStatus;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MenuCategory {
  id: string;
  business_id: string;
  name: string;
  billing_category: BillingCategory;
  sort_order: number;
  is_active: boolean;
}

export interface MenuItem {
  id: string;
  business_id: string;
  category_id: string;
  billing_category: BillingCategory;
  name: string;
  description: string | null;
  image_url: string | null;
  selling_price: number;
  purchase_cost: number | null;
  tax_percent: number;
  unit: string;
  is_veg: boolean | null;
  is_available: boolean;
  is_draft?: boolean;
}

export interface ItemPriceHistory {
  id: string;
  menu_item_id: string;
  old_price: number;
  new_price: number;
  changed_at: string;
  reason: string | null;
  changed_by_profile?: Pick<Profile, 'full_name'> | null;
}

export type BillScope = 'food' | 'liquor' | 'combined';
export type InvoiceStatus = 'draft' | 'issued' | 'partially_paid' | 'paid' | 'cancelled' | 'refunded';

export interface InvoiceItem {
  id: string;
  invoice_id: string;
  order_item_id: string | null;
  menu_item_id: string;
  item_name_snapshot: string;
  billing_category: BillingCategory;
  category_name_snapshot?: string | null;
  notes_snapshot?: string | null;
  unit_snapshot: string;
  unit_price: number;
  cost_price_snapshot: number | null;
  tax_percent: number;
  quantity: number;
  line_subtotal: number;
  line_tax: number;
  line_total: number;
}

export interface InvoicePaymentAllocation {
  allocated_amount: number;
  payment?: {
    payment_method: PaymentMethod;
    reference_number: string | null;
    paid_at: string;
    is_refund: boolean;
  } | null;
}

export interface Invoice {
  id: string;
  business_id: string;
  order_id: string;
  customer_id: string | null;
  invoice_number: string;
  bill_scope: BillScope;
  status: InvoiceStatus;
  is_baki?: boolean;
  subtotal: number;
  discount_amount: number;
  discount_reason: string | null;
  tax_amount: number;
  service_charge_amount?: number;
  total_amount: number;
  paid_amount: number;
  balance_amount: number;
  table_number_snapshot: string | null;
  covers_snapshot?: number | null;
  waiter_name_snapshot?: string | null;
  order_type_snapshot?: string | null;
  print_count?: number;
  last_printed_at?: string | null;
  hide_waiter?: boolean;
  business_snapshot: {
    name?: string;
    legal_name?: string | null;
    owner_name?: string | null;
    logo_url?: string | null;
    address_line?: string;
    village_city?: string;
    district?: string;
    state?: string;
    pincode?: string | null;
    phone?: string | null;
    gstin?: string | null;
    fssai_license?: string | null;
    excise_license?: string | null;
    paper_width_mm?: 58 | 80;
    prices_include_tax?: boolean;
    service_charge_percent?: number;
    upi_id?: string | null;
    upi_payee_name?: string | null;
    upi_qr_url?: string | null;
    footer_note?: string | null;
    invoice_template?: InvoiceTemplateConfig;
  };
  issued_at: string;
  issued_by: string;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  invoice_items?: InvoiceItem[];
  payment_allocations?: InvoicePaymentAllocation[];
  customer?: { id: string; full_name: string; phone: string | null } | null;
  order?: {
    id: string;
    order_number: string;
    order_type: OrderType;
    assigned_waiter_id?: string | null;
    covers?: number | null;
    waiter?: { id: string; full_name: string } | null;
  } | null;
}

export interface PaymentRecord {
  id: string;
  business_id: string;
  payment_method: PaymentMethod;
  amount: number;
  is_refund: boolean;
  reference_number: string | null;
  notes: string | null;
  paid_at: string;
}

// ============================================================================
// Phase 4: Inventory, Recipes, Suppliers, Purchases & Expenses Types
// ============================================================================

export type InventoryMovementType =
  | 'opening'
  | 'purchase'
  | 'sale_deduction'
  | 'manual_addition'
  | 'manual_reduction'
  | 'wastage'
  | 'reversal';

export interface Supplier {
  id: string;
  business_id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  category_focus: string | null;
  is_active: boolean;
}

export interface InventoryItem {
  id: string;
  business_id: string;
  name: string;
  sku: string | null;
  category_type: BillingCategory;
  sub_category: string | null;
  unit: string;
  opening_stock: number;
  current_stock: number;
  minimum_stock: number;
  last_purchase_rate: number | null;
  preferred_supplier_id: string | null;
  is_active: boolean;
  supplier?: Pick<Supplier, 'id' | 'name'> | null;
}

export interface InventoryMovement {
  id: string;
  business_id: string;
  inventory_item_id: string;
  movement_type: InventoryMovementType;
  quantity_delta: number;
  balance_after: number;
  reference_type: string | null;
  reference_id: string | null;
  notes: string | null;
  created_at: string;
  inventory_item?: Pick<InventoryItem, 'id' | 'name' | 'unit' | 'category_type'> | null;
  actor?: Pick<Profile, 'full_name'> | null;
}

export interface RecipeIngredient {
  id: string;
  recipe_id: string;
  inventory_item_id: string;
  quantity_required: number;
  unit: string;
  inventory_item?: Pick<InventoryItem, 'id' | 'name' | 'unit' | 'last_purchase_rate'> | null;
}

export interface Recipe {
  id: string;
  business_id: string;
  menu_item_id: string;
  notes: string | null;
  is_active: boolean;
  recipe_ingredients?: RecipeIngredient[];
}

export interface PurchaseItem {
  id: string;
  purchase_id: string;
  inventory_item_id: string;
  quantity: number;
  unit_cost: number;
  line_total: number;
  inventory_item?: Pick<InventoryItem, 'id' | 'name' | 'unit'> | null;
}

export interface Purchase {
  id: string;
  business_id: string;
  supplier_id: string | null;
  invoice_reference: string | null;
  purchase_date: string;
  category_type: BillingCategory;
  total_amount: number;
  payment_method: PaymentMethod;
  notes: string | null;
  created_at: string;
  supplier?: Pick<Supplier, 'id' | 'name'> | null;
  purchase_items?: PurchaseItem[];
}

export interface Expense {
  id: string;
  business_id: string;
  category: string;
  amount: number;
  expense_date: string;
  payment_method: PaymentMethod;
  description: string | null;
  added_by: string;
  created_at: string;
  added_by_profile?: Pick<Profile, 'full_name'> | null;
}

// ============================================================================
// Phase 5: Reports, Customers & Audit History Types
// ============================================================================

export interface ComprehensiveReport {
  from_date: string;
  to_date: string;
  sales_summary: {
    gross_sales_incl_tax: number;
    subtotal_excl_tax: number;
    total_discounts: number;
    total_tax: number;
    net_billed_sales: number;
    food_sales: number;
    liquor_sales: number;
    food_tax: number;
    liquor_tax: number;
  };
  order_type_split: {
    dine_in: number;
    takeaway: number;
    parcel: number;
  };
  billing_summary: {
    total_bills: number;
    completed_bills: number;
    pending_bills: number;
    pending_balance: number;
    cancelled_bills: number;
    cancelled_amount: number;
    refunded_bills: number;
    refunded_amount: number;
  };
  payment_methods: {
    cash: number;
    upi: number;
    card: number;
    other: number;
    refunds_out: number;
  };
  daily_series: Array<{
    date: string;
    label: string;
    food: number;
    liquor: number;
    total: number;
    bills: number;
  }>;
  stock_summary: {
    total_items: number;
    low_stock_count: number;
    estimated_stock_value: number;
    period_purchases_total: number;
  };
  stock_usage: Array<{
    item_id: string;
    name: string;
    unit: string;
    category_type: BillingCategory;
    current_stock: number;
    minimum_stock: number;
    purchased_qty: number;
    sold_deducted_qty: number;
    adjusted_qty: number;
  }>;
  profit_summary: {
    net_sales_excl_tax: number;
    tax_collected: number;
    discounts_given: number;
    configured_cogs: number;
    estimated_gross_profit: number;
    recorded_expenses: number;
    estimated_operating_result: number;
  } | null;
}

export interface Customer {
  id: string;
  business_id: string;
  full_name: string;
  phone: string | null;
  notes: string | null;
  total_visits: number;
  total_spent: number;
  last_visit_at: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  business_id: string;
  actor_id: string | null;
  actor_role: AppRole | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  created_at: string;
  actor?: Pick<Profile, 'full_name' | 'email'> | null;
}

export interface OrderItem {
  id: string;
  business_id: string;
  order_id: string;
  menu_item_id: string;
  item_name_snapshot: string;
  billing_category: BillingCategory;
  unit_price: number;
  tax_percent: number;
  quantity: number;
  line_subtotal: number;
  line_tax: number;
  line_total: number;
  notes: string | null;
  is_cancelled: boolean;
  created_at: string;
}

export interface Order {
  id: string;
  business_id: string;
  order_number: string;
  order_type: OrderType;
  table_id: string | null;
  customer_id: string | null;
  assigned_waiter_id: string | null;
  covers?: number;
  status: OrderStatus;
  payment_status: PaymentStatus;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  notes: string | null;
  opened_at: string;
  completed_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  table?: Pick<RestaurantTable, 'id' | 'table_number' | 'table_name' | 'section'> | null;
  waiter?: Pick<Profile, 'id' | 'full_name'> | null;
  order_items?: OrderItem[];
}

export interface TableWithActiveOrder extends RestaurantTable {
  active_order: Order | null;
}

export interface OrderItemInput {
  menu_item_id: string;
  quantity: number;
  notes?: string;
}

export interface DashboardSummary {
  today_total_sales: number;
  food_sales: number;
  liquor_sales: number;
  completed_bills: number;
  pending_payments: number;
  today_expenses: number;
  estimated_gross_profit: number;
  table_counts: {
    total: number;
    available: number;
    occupied: number;
    bill_pending: number;
    reserved: number;
    cleaning: number;
  };
  low_stock_items: Array<{
    id: string;
    name: string;
    current_stock: number;
    minimum_stock: number;
    unit: string;
    category_type: BillingCategory;
  }>;
  hourly_sales: Array<{ hour: string; sales: number }>;
  weekly_sales: Array<{ date: string; food: number; liquor: number; total: number }>;
  recent_bills: Array<{
    id: string;
    invoice_number: string;
    bill_scope: string;
    status: string;
    total_amount: number;
    paid_amount: number;
    table_number_snapshot: string | null;
    issued_at: string;
  }>;
  recent_orders: Array<{
    id: string;
    order_number: string;
    order_type: OrderType;
    status: OrderStatus;
    total_amount: number;
    opened_at: string;
    table_number: string | null;
  }>;
}

