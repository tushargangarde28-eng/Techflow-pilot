import { requireSupabase } from '@/supabase/client';
import type { BillingCategory, ItemPriceHistory, MenuCategory, MenuItem } from '@/types/pos';

export async function fetchFullMenu(businessId: string): Promise<{
  categories: MenuCategory[];
  items: MenuItem[];
}> {
  const sb = requireSupabase();
  const [catRes, itemRes] = await Promise.all([
    sb
      .from('menu_categories')
      .select('*')
      .eq('business_id', businessId)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true }),
    sb
      .from('menu_items')
      .select('*')
      .eq('business_id', businessId)
      .is('deleted_at', null)
      .order('name', { ascending: true }),
  ]);

  if (catRes.error) throw catRes.error;
  if (itemRes.error) throw itemRes.error;

  return {
    categories: (catRes.data ?? []) as MenuCategory[],
    items: (itemRes.data ?? []) as MenuItem[],
  };
}

export async function upsertMenuCategory(params: {
  businessId: string;
  categoryId?: string;
  name: string;
  billingCategory: BillingCategory;
  sortOrder?: number;
  isActive?: boolean;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('upsert_menu_category', {
    p_business_id: params.businessId,
    p_category_id: params.categoryId ?? null,
    p_name: params.name,
    p_billing_category: params.billingCategory,
    p_sort_order: params.sortOrder ?? 0,
    p_is_active: params.isActive ?? true,
  });
  if (error) throw error;
  return data as MenuCategory;
}

export async function upsertMenuItem(params: {
  businessId: string;
  itemId?: string;
  categoryId: string;
  billingCategory: BillingCategory;
  name: string;
  description?: string;
  imageUrl?: string;
  sellingPrice: number;
  purchaseCost?: number | null;
  taxPercent: number;
  unit: string;
  isVeg: boolean | null;
  isAvailable: boolean;
  isDraft: boolean;
  priceChangeReason?: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('upsert_menu_item', {
    p_business_id: params.businessId,
    p_item_id: params.itemId ?? null,
    p_category_id: params.categoryId,
    p_billing_category: params.billingCategory,
    p_name: params.name,
    p_description: params.description ?? null,
    p_image_url: params.imageUrl ?? null,
    p_selling_price: params.sellingPrice,
    p_purchase_cost: params.purchaseCost ?? null,
    p_tax_percent: params.taxPercent,
    p_unit: params.unit,
    p_is_veg: params.isVeg,
    p_is_available: params.isAvailable,
    p_is_draft: params.isDraft,
    p_price_change_reason: params.priceChangeReason ?? null,
  });
  if (error) throw error;
  return data as MenuItem;
}

export async function toggleMenuItemAvailability(params: {
  businessId: string;
  itemId: string;
  isAvailable: boolean;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('toggle_menu_item_availability', {
    p_business_id: params.businessId,
    p_item_id: params.itemId,
    p_is_available: params.isAvailable,
  });
  if (error) throw error;
  return data as MenuItem;
}

export async function bulkUpdateMenuPrices(params: {
  businessId: string;
  updates: Array<{ id: string; selling_price: number }>;
  reason?: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('bulk_update_menu_prices', {
    p_business_id: params.businessId,
    p_updates: params.updates,
    p_reason: params.reason ?? null,
  });
  if (error) throw error;
  return Number(data ?? 0);
}

export async function deleteDraftMenuItem(params: {
  businessId: string;
  itemId: string;
}) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('delete_draft_menu_item', {
    p_business_id: params.businessId,
    p_item_id: params.itemId,
  });
  if (error) throw error;
  return Boolean(data);
}

export async function fetchItemPriceHistory(menuItemId: string): Promise<ItemPriceHistory[]> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('item_price_history')
    .select('*, changed_by_profile:profiles!item_price_history_changed_by_fkey(full_name)')
    .eq('menu_item_id', menuItemId)
    .order('changed_at', { ascending: false })
    .limit(20);
  if (error) throw error;
  return (data ?? []) as ItemPriceHistory[];
}

export async function ownerDeleteMenuItem(params: {
  businessId: string;
  itemId: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_delete_menu_item', {
    p_business_id: params.businessId,
    p_item_id: params.itemId,
  });
  if (error) throw error;
  return Boolean(data);
}

export async function ownerDeleteMenuCategory(params: {
  businessId: string;
  categoryId: string;
}): Promise<boolean> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('owner_delete_menu_category', {
    p_business_id: params.businessId,
    p_category_id: params.categoryId,
  });
  if (error) throw error;
  return Boolean(data);
}
