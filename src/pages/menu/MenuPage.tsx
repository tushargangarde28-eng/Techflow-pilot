import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Edit3,
  FolderPlus,
  History,
  Layers,
  Plus,
  Search,
  Trash2,
  Wine,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import {
  bulkUpdateMenuPrices,
  deleteDraftMenuItem,
  fetchFullMenu,
  fetchItemPriceHistory,
  ownerDeleteMenuCategory,
  ownerDeleteMenuItem,
  toggleMenuItemAvailability,
  upsertMenuCategory,
  upsertMenuItem,
} from '@/services/menuService';
import type { BillingCategory, MenuItem } from '@/types/pos';
import { cn, formatDateTime, formatINR } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function MenuPage() {
  const queryClient = useQueryClient();
  const { context, getRole, hasPermission } = useAuthStore();
  const businessId = context?.business?.id;
  const settings = context?.settings;
  const isOwner = getRole() === 'owner';
  const canManage = hasPermission('menu.manage');
  const canToggle = hasPermission('menu.toggle_availability') || canManage;

  const [billingFilter, setBillingFilter] = useState<'all' | BillingCategory>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkPrices, setBulkPrices] = useState<Record<string, string>>({});
  const [bulkReason, setBulkReason] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Item modal state
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [itemForm, setItemForm] = useState({
    name: '',
    categoryId: '',
    billingCategory: 'food' as BillingCategory,
    description: '',
    imageUrl: '',
    sellingPrice: '',
    purchaseCost: '',
    taxPercent: '5',
    unit: 'plate',
    vegType: 'veg' as 'veg' | 'non_veg' | 'na',
    isAvailable: true,
    isDraft: false,
    priceChangeReason: '',
  });

  // Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catForm, setCatForm] = useState({
    name: '',
    billingCategory: 'food' as BillingCategory,
    sortOrder: '10',
  });

  // Price history modal state
  const [historyItem, setHistoryItem] = useState<MenuItem | null>(null);

  const menuQuery = useQuery({
    queryKey: ['menu-full', businessId],
    queryFn: () => fetchFullMenu(businessId!),
    enabled: Boolean(businessId),
  });

  const historyQuery = useQuery({
    queryKey: ['menu-price-history', historyItem?.id],
    queryFn: () => fetchItemPriceHistory(historyItem!.id),
    enabled: Boolean(historyItem),
  });

  const categories = useMemo(() => menuQuery.data?.categories ?? [], [menuQuery.data]);
  const items = useMemo(() => menuQuery.data?.items ?? [], [menuQuery.data]);

  const categoryNameMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories]
  );

  const visibleCategories = useMemo(
    () =>
      billingFilter === 'all'
        ? categories
        : categories.filter((c) => c.billing_category === billingFilter),
    [categories, billingFilter]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (billingFilter !== 'all' && item.billing_category !== billingFilter) return false;
      if (categoryFilter !== 'all' && item.category_id !== categoryFilter) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, billingFilter, categoryFilter, search]);

  const invalidateMenu = () => {
    queryClient.invalidateQueries({ queryKey: ['menu-full', businessId] });
    queryClient.invalidateQueries({ queryKey: ['menu-catalog', businessId] });
  };

  const toggleMutation = useMutation({
    mutationFn: toggleMenuItemAvailability,
    onSuccess: invalidateMenu,
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to toggle' }),
  });

  const saveItemMutation = useMutation({
    mutationFn: upsertMenuItem,
    onSuccess: () => {
      invalidateMenu();
      setItemModalOpen(false);
      setFeedback({ type: 'ok', msg: 'Menu item saved.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to save item' }),
  });

  const saveCatMutation = useMutation({
    mutationFn: upsertMenuCategory,
    onSuccess: () => {
      invalidateMenu();
      setCatModalOpen(false);
      setCatForm({ name: '', billingCategory: 'food', sortOrder: '10' });
      setFeedback({ type: 'ok', msg: 'Category added.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to save category' }),
  });

  const bulkMutation = useMutation({
    mutationFn: bulkUpdateMenuPrices,
    onSuccess: (count) => {
      invalidateMenu();
      setBulkMode(false);
      setBulkPrices({});
      setBulkReason('');
      setFeedback({ type: 'ok', msg: `Updated prices for ${count} menu item(s).` });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Bulk update failed' }),
  });

  const deleteDraftMutation = useMutation({
    mutationFn: deleteDraftMenuItem,
    onSuccess: () => {
      invalidateMenu();
      setFeedback({ type: 'ok', msg: 'Unused draft item deleted.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Cannot delete item' }),
  });

  const ownerDeleteItemMutation = useMutation({
    mutationFn: ownerDeleteMenuItem,
    onSuccess: () => {
      invalidateMenu();
      setFeedback({ type: 'ok', msg: 'Menu item deleted (historical invoices preserved).' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Delete failed' }),
  });

  const ownerDeleteCatMutation = useMutation({
    mutationFn: ownerDeleteMenuCategory,
    onSuccess: () => {
      invalidateMenu();
      setCategoryFilter('all');
      setFeedback({ type: 'ok', msg: 'Category deleted.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Cannot delete category' }),
  });

  const openNewItemModal = () => {
    const defaultCat = categories[0];
    const defaultBilling = defaultCat?.billing_category ?? 'food';
    setEditingItem(null);
    setItemForm({
      name: '',
      categoryId: defaultCat?.id ?? '',
      billingCategory: defaultBilling,
      description: '',
      imageUrl: '',
      sellingPrice: '',
      purchaseCost: '',
      taxPercent: String(
        settings?.gst_enabled === false
          ? 0
          : defaultBilling === 'liquor'
            ? (settings?.default_liquor_tax_percent ?? 0)
            : (settings?.default_food_tax_percent ?? 5)
      ),
      unit: defaultBilling === 'liquor' ? '60ml' : 'plate',
      vegType: defaultBilling === 'liquor' ? 'na' : 'veg',
      isAvailable: true,
      isDraft: false,
      priceChangeReason: '',
    });
    setItemModalOpen(true);
  };

  const openEditItemModal = (item: MenuItem) => {
    setEditingItem(item);
    setItemForm({
      name: item.name,
      categoryId: item.category_id,
      billingCategory: item.billing_category,
      description: item.description ?? '',
      imageUrl: item.image_url ?? '',
      sellingPrice: String(item.selling_price),
      purchaseCost: item.purchase_cost !== null ? String(item.purchase_cost) : '',
      taxPercent: String(item.tax_percent),
      unit: item.unit,
      vegType: item.is_veg === true ? 'veg' : item.is_veg === false ? 'non_veg' : 'na',
      isAvailable: item.is_available,
      isDraft: Boolean(item.is_draft),
      priceChangeReason: '',
    });
    setItemModalOpen(true);
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessId || !itemForm.categoryId || !itemForm.name.trim()) return;
    saveItemMutation.mutate({
      businessId,
      itemId: editingItem?.id,
      categoryId: itemForm.categoryId,
      billingCategory: itemForm.billingCategory,
      name: itemForm.name,
      description: itemForm.description,
      imageUrl: itemForm.imageUrl,
      sellingPrice: Number(itemForm.sellingPrice) || 0,
      purchaseCost: itemForm.purchaseCost.trim() ? Number(itemForm.purchaseCost) : null,
      taxPercent: Number(itemForm.taxPercent) || 0,
      unit: itemForm.unit,
      isVeg: itemForm.vegType === 'na' ? null : itemForm.vegType === 'veg',
      isAvailable: itemForm.isAvailable,
      isDraft: itemForm.isDraft,
      priceChangeReason: itemForm.priceChangeReason,
    });
  };

  const handleBulkSave = () => {
    if (!businessId) return;
    const updates = Object.entries(bulkPrices)
      .map(([id, val]) => ({ id, selling_price: Number(val) }))
      .filter((u) => Number.isFinite(u.selling_price) && u.selling_price >= 0);

    if (updates.length === 0) {
      setBulkMode(false);
      return;
    }
    bulkMutation.mutate({ businessId, updates, reason: bulkReason });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Menu Management</h2>
          <p className="text-sm text-muted-foreground">
            Manage Food &amp; Liquor categories, selling prices, taxes, and availability.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant={bulkMode ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => {
                setBulkMode((v) => !v);
                setBulkPrices({});
              }}
            >
              <Layers className="h-4 w-4" />
              {bulkMode ? 'Exit Bulk Edit' : 'Bulk Price Edit'}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setCatModalOpen(true)}>
              <FolderPlus className="h-4 w-4" />
              Add Category
            </Button>
            <Button type="button" size="sm" onClick={openNewItemModal}>
              <Plus className="h-4 w-4" />
              Add Item
            </Button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={cn(
            'rounded-xl border px-4 py-2.5 text-sm font-medium',
            feedback.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          )}
        >
          {feedback.msg}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search menu items..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-xl border bg-card p-1">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'food', label: 'Food Menu' },
              { id: 'liquor', label: 'Bar / Liquor' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setBillingFilter(t.id);
                setCategoryFilter('all');
              }}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                billingFilter === t.id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap">
        <button
          type="button"
          onClick={() => setCategoryFilter('all')}
          className={cn(
            'shrink-0 rounded-full border px-3 py-1 text-xs font-medium',
            categoryFilter === 'all'
              ? 'border-primary bg-primary/10 text-primary font-semibold'
              : 'bg-card text-muted-foreground'
          )}
        >
          All Categories ({items.length})
        </button>
        {visibleCategories.map((c) => (
          <div key={c.id} className="inline-flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => setCategoryFilter(c.id)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-xs font-medium',
                categoryFilter === c.id
                  ? 'border-primary bg-primary/10 text-primary font-semibold'
                  : 'bg-card text-muted-foreground'
              )}
            >
              {c.name}
            </button>
            {isOwner && categoryFilter === c.id && (
              <button
                type="button"
                title={`Delete category ${c.name}`}
                onClick={() => {
                  if (!window.confirm(`Delete category "${c.name}"?`)) return;
                  ownerDeleteCatMutation.mutate({ businessId: businessId!, categoryId: c.id });
                }}
                className="rounded-full p-1 text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>

      {bulkMode && (
        <Card className="border-primary/40 bg-primary/5">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <Input
              placeholder="Reason for bulk price update (optional)"
              value={bulkReason}
              onChange={(e) => setBulkReason(e.target.value)}
              className="flex-1"
            />
            <Button onClick={handleBulkSave} disabled={bulkMutation.isPending}>
              {bulkMutation.isPending ? 'Saving...' : 'Save Changed Prices'}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Menu Grid */}
      {menuQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-32 animate-pulse rounded-2xl border bg-card" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredItems.map((item) => (
            <Card key={item.id} className={cn('flex flex-col justify-between', !item.is_available && 'opacity-70')}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      {item.billing_category === 'liquor' ? (
                        <Wine className="h-4 w-4 shrink-0 text-amber-600" />
                      ) : (
                        <span
                          className={cn(
                            'h-2.5 w-2.5 shrink-0 rounded-full',
                            item.is_veg === false ? 'bg-red-600' : 'bg-emerald-600'
                          )}
                        />
                      )}
                      <CardTitle className="truncate text-base">{item.name}</CardTitle>
                    </div>
                    <CardDescription className="mt-0.5 truncate">
                      {categoryNameMap.get(item.category_id) ?? 'Uncategorized'} • /{item.unit}
                    </CardDescription>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.is_draft && <Badge variant="warning">Draft</Badge>}
                    <Badge variant={item.billing_category === 'liquor' ? 'warning' : 'secondary'}>
                      {item.billing_category === 'liquor' ? 'Bar' : 'Food'}
                    </Badge>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  {bulkMode ? (
                    <Input
                      type="number"
                      step="0.01"
                      className="h-9 w-32 font-semibold tabular-nums"
                      value={bulkPrices[item.id] ?? String(item.selling_price)}
                      onChange={(e) =>
                        setBulkPrices((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                    />
                  ) : (
                    <div>
                      <span className="text-lg font-bold tabular-nums">
                        {formatINR(item.selling_price)}
                      </span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        Tax {item.tax_percent}%
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {item.is_available ? 'Available' : 'Off'}
                    </span>
                    <Switch
                      checked={item.is_available}
                      disabled={!canToggle || toggleMutation.isPending}
                      onCheckedChange={(val) =>
                        toggleMutation.mutate({
                          businessId: businessId!,
                          itemId: item.id,
                          isAvailable: val,
                        })
                      }
                    />
                  </div>
                </div>

                {canManage && (
                  <div className="flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
                    <span>
                      {item.purchase_cost !== null ? `Cost: ${formatINR(item.purchase_cost)}` : 'Cost: —'}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2"
                        onClick={() => setHistoryItem(item)}
                      >
                        <History className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2"
                        onClick={() => openEditItemModal(item)}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      {(isOwner || item.is_draft) && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-destructive"
                          onClick={() => {
                            if (item.is_draft) {
                              deleteDraftMutation.mutate({ businessId: businessId!, itemId: item.id });
                              return;
                            }
                            if (!window.confirm(`Delete "${item.name}" from menu?`)) return;
                            ownerDeleteItemMutation.mutate({ businessId: businessId!, itemId: item.id });
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* ADD / EDIT MENU ITEM MODAL */}
      <Dialog open={itemModalOpen} onOpenChange={setItemModalOpen}>
        <DialogContent className="max-w-lg" onClose={() => setItemModalOpen(false)}>
          <DialogHeader>
            <DialogTitle>{editingItem ? 'Edit Menu Item' : 'Add Menu Item'}</DialogTitle>
            <DialogDescription>
              Price changes do not alter active orders or completed historical bills.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveItem} className="space-y-3">
            <div className="space-y-1">
              <Label>Item Name</Label>
              <Input
                required
                value={itemForm.name}
                onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })}
                placeholder="e.g. Mutton Thali / Royal Stag 60ml"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Category</Label>
                <Select
                  value={itemForm.categoryId}
                  onChange={(e) => {
                    const cat = categories.find((c) => c.id === e.target.value);
                    setItemForm({
                      ...itemForm,
                      categoryId: e.target.value,
                      billingCategory: cat?.billing_category ?? itemForm.billingCategory,
                    });
                  }}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.billing_category === 'liquor' ? 'Bar' : 'Food'})
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Billing Category</Label>
                <Select
                  value={itemForm.billingCategory}
                  onChange={(e) =>
                    setItemForm({
                      ...itemForm,
                      billingCategory: e.target.value as BillingCategory,
                    })
                  }
                >
                  <option value="food">Food Billing</option>
                  <option value="liquor">Liquor / Bar Billing</option>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Selling Price (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  required
                  value={itemForm.sellingPrice}
                  onChange={(e) => setItemForm({ ...itemForm, sellingPrice: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Purchase Cost (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={itemForm.purchaseCost}
                  onChange={(e) => setItemForm({ ...itemForm, purchaseCost: e.target.value })}
                  placeholder="Optional"
                />
              </div>
              <div className="space-y-1">
                <Label>Tax (%)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={itemForm.taxPercent}
                  onChange={(e) => setItemForm({ ...itemForm, taxPercent: e.target.value })}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Unit</Label>
                <Input
                  value={itemForm.unit}
                  onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })}
                  placeholder="plate / bottle / 60ml / glass"
                />
              </div>
              <div className="space-y-1">
                <Label>Dietary Indicator</Label>
                <Select
                  value={itemForm.vegType}
                  onChange={(e) =>
                    setItemForm({
                      ...itemForm,
                      vegType: e.target.value as 'veg' | 'non_veg' | 'na',
                    })
                  }
                >
                  <option value="veg">Veg</option>
                  <option value="non_veg">Non-Veg</option>
                  <option value="na">Not Applicable (Bar/Drinks)</option>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label>Description (Optional)</Label>
              <Input
                value={itemForm.description}
                onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })}
              />
            </div>

            {editingItem && Number(itemForm.sellingPrice) !== editingItem.selling_price && (
              <div className="space-y-1">
                <Label>Price Change Reason</Label>
                <Input
                  value={itemForm.priceChangeReason}
                  onChange={(e) =>
                    setItemForm({ ...itemForm, priceChangeReason: e.target.value })
                  }
                  placeholder="e.g. Seasonal supplier rate update"
                />
              </div>
            )}

            <div className="flex items-center justify-between rounded-xl border p-3">
              <span className="text-sm font-medium">Available for ordering</span>
              <Switch
                checked={itemForm.isAvailable}
                onCheckedChange={(v) => setItemForm({ ...itemForm, isAvailable: v })}
              />
            </div>

            <div className="flex items-center justify-between rounded-xl border p-3">
              <span className="text-sm font-medium">Save as Draft (hidden from POS)</span>
              <Switch
                checked={itemForm.isDraft}
                onCheckedChange={(v) => setItemForm({ ...itemForm, isDraft: v })}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setItemModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveItemMutation.isPending}>
                {saveItemMutation.isPending ? 'Saving...' : 'Save Item'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ADD CATEGORY MODAL */}
      <Dialog open={catModalOpen} onOpenChange={setCatModalOpen}>
        <DialogContent className="max-w-md" onClose={() => setCatModalOpen(false)}>
          <DialogHeader>
            <DialogTitle>Add Menu Category</DialogTitle>
            <DialogDescription>Group items under Food or Liquor / Bar billing.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!businessId || !catForm.name.trim()) return;
              saveCatMutation.mutate({
                businessId,
                name: catForm.name,
                billingCategory: catForm.billingCategory,
                sortOrder: parseInt(catForm.sortOrder, 10) || 10,
              });
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <Label>Category Name</Label>
              <Input
                required
                placeholder="e.g. Tandoor / Cocktails"
                value={catForm.name}
                onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Billing Category</Label>
              <Select
                value={catForm.billingCategory}
                onChange={(e) =>
                  setCatForm({
                    ...catForm,
                    billingCategory: e.target.value as BillingCategory,
                  })
                }
              >
                <option value="food">Food</option>
                <option value="liquor">Liquor / Bar</option>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCatModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveCatMutation.isPending}>
                Save Category
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* PRICE HISTORY MODAL */}
      <Dialog open={Boolean(historyItem)} onOpenChange={(o) => !o && setHistoryItem(null)}>
        <DialogContent className="max-w-md" onClose={() => setHistoryItem(null)}>
          <DialogHeader>
            <DialogTitle>Price History: {historyItem?.name}</DialogTitle>
            <DialogDescription>Audit trail of selling price changes.</DialogDescription>
          </DialogHeader>
          {historyQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading history...</p>
          ) : (historyQuery.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No price changes recorded yet.</p>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {historyQuery.data!.map((h) => (
                <div key={h.id} className="rounded-xl border p-3 text-sm">
                  <div className="flex items-center justify-between font-semibold tabular-nums">
                    <span>
                      {formatINR(h.old_price)} → {formatINR(h.new_price)}
                    </span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {formatDateTime(h.changed_at)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    By {h.changed_by_profile?.full_name ?? 'Owner'}
                    {h.reason ? ` • ${h.reason}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
