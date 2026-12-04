import { requireSupabase } from '@/supabase/client';
import type {
  BillingCategory,
  InventoryItem,
  InventoryMovement,
  InventoryMovementType,
  PaymentMethod,
  Purchase,
  Recipe,
  Supplier,
} from '@/types/pos';

export async function fetchInventoryItems(businessId: string): Promise<InventoryItem[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('inventory_items')
    .select('*, supplier:suppliers(id, name)')
    .eq('business_id', businessId)
    .is('deleted_at', null)
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as InventoryItem[];
}

export async function fetchSuppliers(businessId: string): Promise<Supplier[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('suppliers')
    .select('*')
    .eq('business_id', businessId)
    .is('deleted_at', null)
    .order('name', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Supplier[];
}

export async function fetchInventoryMovements(businessId: string): Promise<InventoryMovement[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('inventory_movements')
    .select(
      '*, inventory_item:inventory_items(id, name, unit, category_type), actor:profiles!inventory_movements_created_by_fkey(full_name)'
    )
    .eq('business_id', businessId)
    .order('created_at', { ascending: false })
    .limit(120);
  if (error) throw error;
  return (data ?? []) as InventoryMovement[];
}

export async function fetchRecipes(businessId: string): Promise<Recipe[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('recipes')
    .select(
      '*, recipe_ingredients(*, inventory_item:inventory_items(id, name, unit, last_purchase_rate))'
    )
    .eq('business_id', businessId);
  if (error) throw error;
  return (data ?? []) as Recipe[];
}

export async function fetchPurchases(businessId: string): Promise<Purchase[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('purchases')
    .select(
      '*, supplier:suppliers(id, name), purchase_items(*, inventory_item:inventory_items(id, name, unit))'
    )
    .eq('business_id', businessId)
    .order('purchase_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(80);
  if (error) throw error;
  return (data ?? []) as Purchase[];
}

export async function upsertSupplier(params: {
  businessId: string;
  supplierId?: string;
  name: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  categoryFocus?: string;
  isActive?: boolean;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('upsert_supplier', {
    p_business_id: params.businessId,
    p_supplier_id: params.supplierId ?? null,
    p_name: params.name,
    p_contact_person: params.contactPerson ?? null,
    p_phone: params.phone ?? null,
    p_email: params.email ?? null,
    p_gstin: params.gstin ?? null,
    p_address: params.address ?? null,
    p_category_focus: params.categoryFocus ?? 'general',
    p_is_active: params.isActive ?? true,
  });
  if (error) throw error;
  return data as Supplier;
}

export async function upsertInventoryItem(params: {
  businessId: string;
  itemId?: string;
  name: string;
  sku?: string;
  categoryType: BillingCategory;
  subCategory?: string;
  unit: string;
  openingStock?: number;
  minimumStock: number;
  lastPurchaseRate?: number | null;
  preferredSupplierId?: string | null;
  isActive?: boolean;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('upsert_inventory_item', {
    p_business_id: params.businessId,
    p_item_id: params.itemId ?? null,
    p_name: params.name,
    p_sku: params.sku ?? null,
    p_category_type: params.categoryType,
    p_sub_category: params.subCategory ?? null,
    p_unit: params.unit,
    p_opening_stock: params.openingStock ?? 0,
    p_minimum_stock: params.minimumStock,
    p_last_purchase_rate: params.lastPurchaseRate ?? null,
    p_preferred_supplier_id: params.preferredSupplierId ?? null,
    p_is_active: params.isActive ?? true,
  });
  if (error) throw error;
  return data as InventoryItem;
}

export async function adjustInventoryStock(params: {
  businessId: string;
  inventoryItemId: string;
  movementType: Extract<
    InventoryMovementType,
    'manual_addition' | 'manual_reduction' | 'wastage' | 'reversal'
  >;
  quantity: number;
  notes: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('adjust_inventory_stock', {
    p_business_id: params.businessId,
    p_inventory_item_id: params.inventoryItemId,
    p_movement_type: params.movementType,
    p_quantity: params.quantity,
    p_notes: params.notes,
  });
  if (error) throw error;
  return data as InventoryItem;
}

export async function upsertMenuRecipe(params: {
  businessId: string;
  menuItemId: string;
  ingredients: Array<{ inventory_item_id: string; quantity_required: number; unit: string }>;
  notes?: string;
  isActive?: boolean;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('upsert_menu_recipe', {
    p_business_id: params.businessId,
    p_menu_item_id: params.menuItemId,
    p_ingredients: params.ingredients,
    p_notes: params.notes ?? null,
    p_is_active: params.isActive ?? true,
  });
  if (error) throw error;
  return data as Recipe;
}

export async function recordPurchase(params: {
  businessId: string;
  supplierId: string | null;
  invoiceReference?: string;
  purchaseDate: string;
  categoryType: BillingCategory;
  paymentMethod: PaymentMethod;
  items: Array<{ inventory_item_id: string; quantity: number; unit_cost: number }>;
  notes?: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('record_purchase', {
    p_business_id: params.businessId,
    p_supplier_id: params.supplierId,
    p_invoice_reference: params.invoiceReference ?? null,
    p_purchase_date: params.purchaseDate,
    p_category_type: params.categoryType,
    p_payment_method: params.paymentMethod,
    p_items: params.items,
    p_notes: params.notes ?? null,
  });
  if (error) throw error;
  return data as Purchase;
}

export async function ownerDeleteInventoryItem(params: {
  businessId: string;
  itemId: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_delete_inventory_item', {
    p_business_id: params.businessId,
    p_item_id: params.itemId,
  });
  if (error) throw error;
  return Boolean(data);
}

export async function ownerDeleteSupplier(params: {
  businessId: string;
  supplierId: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_delete_supplier', {
    p_business_id: params.businessId,
    p_supplier_id: params.supplierId,
  });
  if (error) throw error;
  return Boolean(data);
}
