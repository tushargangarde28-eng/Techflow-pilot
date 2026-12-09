import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownUp,
  BookOpen,
  History,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  Wine,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { usePosRealtime } from '@/hooks/usePosRealtime';
import {
  adjustInventoryStock,
  fetchInventoryItems,
  fetchInventoryMovements,
  fetchPurchases,
  fetchRecipes,
  fetchSuppliers,
  ownerDeleteInventoryItem,
  ownerDeleteSupplier,
  recordPurchase,
  upsertInventoryItem,
  upsertMenuRecipe,
  upsertSupplier,
} from '@/services/inventoryService';
import { fetchFullMenu } from '@/services/menuService';
import type {
  BillingCategory,
  InventoryItem,
  InventoryMovementType,
  PaymentMethod,
} from '@/types/pos';
import { cn, formatDateTime, formatINR } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

type InventoryTab = 'stock' | 'recipes' | 'purchases' | 'ledger';

export function InventoryPage() {
  const queryClient = useQueryClient();
  const { context, getRole, hasPermission } = useAuthStore();
  const businessId = context?.business?.id;
  const isOwner = getRole() === 'owner';
  const canManage = hasPermission('inventory.manage');
  usePosRealtime();

  const [tab, setTab] = useState<InventoryTab>('stock');
  const [catFilter, setCatFilter] = useState<'all' | BillingCategory>('all');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Add/Edit Stock Item Modal
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingStock, setEditingStock] = useState<InventoryItem | null>(null);
  const [stockForm, setStockForm] = useState({
    name: '',
    categoryType: 'food' as BillingCategory,
    subCategory: '',
    unit: 'kg',
    openingStock: '0',
    minimumStock: '1',
    lastPurchaseRate: '',
    preferredSupplierId: '',
  });

  // Adjust Stock Modal
  const [adjustTarget, setAdjustTarget] = useState<InventoryItem | null>(null);
  const [adjustType, setAdjustType] =
    useState<Extract<InventoryMovementType, 'manual_addition' | 'manual_reduction' | 'wastage'>>(
      'manual_addition'
    );
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');

  // Recipe Editor state
  const [selectedMenuId, setSelectedMenuId] = useState<string>('');
  const [recipeRows, setRecipeRows] = useState<
    Array<{ inventory_item_id: string; quantity_required: string; unit: string }>
  >([]);
  const [recipeNotes, setRecipeNotes] = useState('');

  // Supplier Modal
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    contactPerson: '',
    phone: '',
    gstin: '',
    categoryFocus: 'food',
  });

  // Purchase Modal
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [purchaseForm, setPurchaseForm] = useState({
    supplierId: '',
    invoiceRef: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    categoryType: 'food' as BillingCategory,
    paymentMethod: 'cash' as PaymentMethod,
    notes: '',
  });
  const [purchaseLines, setPurchaseLines] = useState<
    Array<{ inventory_item_id: string; quantity: string; unit_cost: string }>
  >([{ inventory_item_id: '', quantity: '', unit_cost: '' }]);

  const stockQuery = useQuery({
    queryKey: ['inventory-items', businessId],
    queryFn: () => fetchInventoryItems(businessId!),
    enabled: Boolean(businessId),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', businessId],
    queryFn: () => fetchSuppliers(businessId!),
    enabled: Boolean(businessId),
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory-movements', businessId],
    queryFn: () => fetchInventoryMovements(businessId!),
    enabled: Boolean(businessId) && tab === 'ledger',
  });

  const recipesQuery = useQuery({
    queryKey: ['recipes', businessId],
    queryFn: () => fetchRecipes(businessId!),
    enabled: Boolean(businessId),
  });

  const menuQuery = useQuery({
    queryKey: ['menu-full', businessId],
    queryFn: () => fetchFullMenu(businessId!),
    enabled: Boolean(businessId) && tab === 'recipes',
  });

  const purchasesQuery = useQuery({
    queryKey: ['purchases', businessId],
    queryFn: () => fetchPurchases(businessId!),
    enabled: Boolean(businessId) && tab === 'purchases',
  });

  const items = useMemo(() => stockQuery.data ?? [], [stockQuery.data]);
  const suppliers = useMemo(() => suppliersQuery.data ?? [], [suppliersQuery.data]);
  const recipes = useMemo(() => recipesQuery.data ?? [], [recipesQuery.data]);

  const lowStockItems = useMemo(
    () => items.filter((i) => i.is_active && Number(i.current_stock) <= Number(i.minimum_stock)),
    [items]
  );

  const filteredStock = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (catFilter !== 'all' && i.category_type !== catFilter) return false;
      if (q && !i.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, catFilter, search]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['inventory-items', businessId] });
    queryClient.invalidateQueries({ queryKey: ['inventory-movements', businessId] });
    queryClient.invalidateQueries({ queryKey: ['suppliers', businessId] });
    queryClient.invalidateQueries({ queryKey: ['recipes', businessId] });
    queryClient.invalidateQueries({ queryKey: ['purchases', businessId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
  };

  const saveStockMutation = useMutation({
    mutationFn: upsertInventoryItem,
    onSuccess: () => {
      invalidateAll();
      setItemModalOpen(false);
      setFeedback({ type: 'ok', msg: 'Stock item saved.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to save stock item' }),
  });

  const adjustMutation = useMutation({
    mutationFn: adjustInventoryStock,
    onSuccess: () => {
      invalidateAll();
      setAdjustTarget(null);
      setAdjustQty('');
      setAdjustNotes('');
      setFeedback({ type: 'ok', msg: 'Stock adjustment recorded in movement ledger.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Adjustment failed' }),
  });

  const saveRecipeMutation = useMutation({
    mutationFn: upsertMenuRecipe,
    onSuccess: () => {
      invalidateAll();
      setFeedback({ type: 'ok', msg: 'Recipe saved. Automatic stock deduction is active for this item.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to save recipe' }),
  });

  const saveSupplierMutation = useMutation({
    mutationFn: upsertSupplier,
    onSuccess: () => {
      invalidateAll();
      setSupplierModalOpen(false);
      setSupplierForm({ name: '', contactPerson: '', phone: '', gstin: '', categoryFocus: 'food' });
      setFeedback({ type: 'ok', msg: 'Supplier saved.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to save supplier' }),
  });

  const recordPurchaseMutation = useMutation({
    mutationFn: recordPurchase,
    onSuccess: () => {
      invalidateAll();
      setPurchaseModalOpen(false);
      setPurchaseLines([{ inventory_item_id: '', quantity: '', unit_cost: '' }]);
      setFeedback({ type: 'ok', msg: 'Purchase recorded and stock balances updated.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Purchase failed' }),
  });

  const deleteStockMutation = useMutation({
    mutationFn: ownerDeleteInventoryItem,
    onSuccess: () => {
      invalidateAll();
      setFeedback({ type: 'ok', msg: 'Stock item deleted.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Delete failed' }),
  });

  const deleteSupplierMutation = useMutation({
    mutationFn: ownerDeleteSupplier,
    onSuccess: () => {
      invalidateAll();
      setFeedback({ type: 'ok', msg: 'Supplier deleted.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Delete failed' }),
  });

  const handleSelectMenuForRecipe = (menuId: string) => {
    setSelectedMenuId(menuId);
    const existing = recipes.find((r) => r.menu_item_id === menuId);
    if (existing) {
      setRecipeNotes(existing.notes ?? '');
      setRecipeRows(
        (existing.recipe_ingredients ?? []).map((ing) => ({
          inventory_item_id: ing.inventory_item_id,
          quantity_required: String(ing.quantity_required),
          unit: ing.unit,
        }))
      );
    } else {
      setRecipeNotes('');
      setRecipeRows([]);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Stock &amp; Inventory</h2>
          <p className="text-sm text-muted-foreground">
            Food &amp; Liquor stock tracking, recipes, purchases, suppliers, and immutable ledger.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSupplierModalOpen(true)}
            >
              <Truck className="h-4 w-4" />
              Add Supplier
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPurchaseModalOpen(true)}
            >
              <ShoppingCart className="h-4 w-4" />
              Record Purchase
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setEditingStock(null);
                setStockForm({
                  name: '',
                  categoryType: 'food',
                  subCategory: '',
                  unit: 'kg',
                  openingStock: '0',
                  minimumStock: '1',
                  lastPurchaseRate: '',
                  preferredSupplierId: '',
                });
                setItemModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Add Stock Item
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

      {lowStockItems.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">
              Low Stock Alert: {lowStockItems.length} item(s) at or below minimum stock
            </p>
            <p className="text-xs opacity-90">
              {lowStockItems
                .slice(0, 5)
                .map((i) => `${i.name} (${i.current_stock} ${i.unit})`)
                .join(' • ')}
            </p>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar border-b pb-3">
        {(
          [
            { id: 'stock', label: `Stock Items (${items.length})`, icon: Package },
            { id: 'recipes', label: `Recipes (${recipes.length})`, icon: BookOpen },
            { id: 'purchases', label: 'Purchases & Suppliers', icon: ShoppingCart },
            { id: 'ledger', label: 'Movement Ledger', icon: History },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors',
                tab === t.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: STOCK ITEMS */}
      {tab === 'stock' && (
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search stock items..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-xl border bg-card p-1">
              {(
                [
                  { id: 'all', label: 'All Stock' },
                  { id: 'food', label: 'Kitchen / Food' },
                  { id: 'liquor', label: 'Bar / Liquor' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCatFilter(c.id)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 text-xs font-semibold',
                    catFilter === c.id
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground'
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          {filteredStock.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No inventory items yet. Add raw materials (Paneer, Chicken, Oil) and Bar stock (Whisky, Beer).
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredStock.map((item) => {
                const isLow = Number(item.current_stock) <= Number(item.minimum_stock);
                return (
                  <Card
                    key={item.id}
                    className={cn(isLow && 'border-amber-300 dark:border-amber-800')}
                  >
                    <CardHeader className="pb-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <CardTitle className="flex items-center gap-1.5 text-base">
                            {item.category_type === 'liquor' && (
                              <Wine className="h-4 w-4 text-amber-600" />
                            )}
                            {item.name}
                          </CardTitle>
                          <CardDescription>
                            Unit: {item.unit} • Min: {item.minimum_stock} {item.unit}
                          </CardDescription>
                        </div>
                        <Badge variant={isLow ? 'warning' : 'success'}>
                          {isLow ? 'Low Stock' : 'In Stock'}
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex items-baseline justify-between">
                        <span className="text-2xl font-bold tabular-nums">
                          {item.current_stock}{' '}
                          <span className="text-sm font-normal text-muted-foreground">
                            {item.unit}
                          </span>
                        </span>
                        {item.last_purchase_rate !== null && (
                          <span className="text-xs text-muted-foreground tabular-nums">
                            Last Rate: {formatINR(item.last_purchase_rate)}
                          </span>
                        )}
                      </div>

                      {canManage && (
                        <div className="flex gap-2 border-t pt-2.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1"
                            onClick={() => {
                              setEditingStock(item);
                              setStockForm({
                                name: item.name,
                                categoryType: item.category_type,
                                subCategory: item.sub_category ?? '',
                                unit: item.unit,
                                openingStock: String(item.opening_stock),
                                minimumStock: String(item.minimum_stock),
                                lastPurchaseRate:
                                  item.last_purchase_rate !== null
                                    ? String(item.last_purchase_rate)
                                    : '',
                                preferredSupplierId: item.preferred_supplier_id ?? '',
                              });
                              setItemModalOpen(true);
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            size="sm"
                            className="flex-1"
                            onClick={() => {
                              setAdjustTarget(item);
                              setAdjustType('manual_addition');
                              setAdjustQty('');
                              setAdjustNotes('');
                            }}
                          >
                            <ArrowDownUp className="h-3.5 w-3.5" />
                            Adjust
                          </Button>
                          {isOwner && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive px-2"
                              onClick={() => {
                                if (!window.confirm(`Delete stock item "${item.name}"?`)) return;
                                deleteStockMutation.mutate({
                                  businessId: businessId!,
                                  itemId: item.id,
                                });
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RECIPES */}
      {tab === 'recipes' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="text-base">Select Menu Item</CardTitle>
              <CardDescription>
                Configure ingredients deducted automatically when a bill is paid.
              </CardDescription>
            </CardHeader>
            <CardContent className="max-h-[420px] space-y-2 overflow-y-auto">
              {(menuQuery.data?.items ?? []).map((m) => {
                const hasRecipe = recipes.some(
                  (r) => r.menu_item_id === m.id && (r.recipe_ingredients?.length ?? 0) > 0
                );
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectMenuForRecipe(m.id)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm transition-colors',
                      selectedMenuId === m.id
                        ? 'border-primary bg-primary/5 ring-1 ring-primary'
                        : 'hover:bg-secondary/50'
                    )}
                  >
                    <span className="font-medium">{m.name}</span>
                    <Badge variant={hasRecipe ? 'success' : 'outline'}>
                      {hasRecipe ? 'Configured' : 'No Recipe'}
                    </Badge>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle className="text-base">Recipe Ingredients</CardTitle>
              <CardDescription>
                Supports automatic unit conversion (e.g., grams → kg, ml → liter / 750ml bottle).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!selectedMenuId ? (
                <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                  Choose a menu item on the left to define its ingredient consumption per 1 unit sold.
                </p>
              ) : (
                <>
                  <div className="space-y-2">
                    {recipeRows.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-12 items-center gap-2 rounded-xl border p-2 sm:border-0 sm:p-0">
                        <div className="col-span-12 sm:col-span-5">
                          <Select
                            value={row.inventory_item_id}
                            onChange={(e) => {
                              const inv = items.find((i) => i.id === e.target.value);
                              const next = [...recipeRows];
                              next[idx] = {
                                ...next[idx],
                                inventory_item_id: e.target.value,
                                unit: inv?.unit ?? next[idx].unit,
                              };
                              setRecipeRows(next);
                            }}
                          >
                            <option value="">Select stock item...</option>
                            {items.map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name} ({i.unit})
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="col-span-5 sm:col-span-3">
                          <Input
                            type="number"
                            step="0.001"
                            placeholder="Qty"
                            value={row.quantity_required}
                            onChange={(e) => {
                              const next = [...recipeRows];
                              next[idx].quantity_required = e.target.value;
                              setRecipeRows(next);
                            }}
                          />
                        </div>
                        <div className="col-span-5 sm:col-span-3">
                          <Select
                            value={row.unit}
                            onChange={(e) => {
                              const next = [...recipeRows];
                              next[idx].unit = e.target.value;
                              setRecipeRows(next);
                            }}
                          >
                            <option value="g">grams (g)</option>
                            <option value="kg">kg</option>
                            <option value="ml">ml</option>
                            <option value="liter">liter</option>
                            <option value="piece">piece</option>
                            <option value="bottle">bottle</option>
                          </Select>
                        </div>
                        <div className="col-span-2 flex justify-end sm:col-span-1">
                          <button
                            type="button"
                            onClick={() =>
                              setRecipeRows(recipeRows.filter((_, i) => i !== idx))
                            }
                            aria-label="Remove ingredient"
                            className="rounded-lg p-2 text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {canManage && (
                    <div className="flex flex-wrap justify-between gap-2 pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setRecipeRows([
                            ...recipeRows,
                            { inventory_item_id: '', quantity_required: '', unit: 'g' },
                          ])
                        }
                      >
                        <Plus className="h-4 w-4" />
                        Add Ingredient
                      </Button>

                      <Button
                        type="button"
                        disabled={saveRecipeMutation.isPending}
                        onClick={() => {
                          const clean = recipeRows
                            .filter(
                              (r) =>
                                r.inventory_item_id &&
                                Number(r.quantity_required) > 0
                            )
                            .map((r) => ({
                              inventory_item_id: r.inventory_item_id,
                              quantity_required: Number(r.quantity_required),
                              unit: r.unit,
                            }));
                          saveRecipeMutation.mutate({
                            businessId: businessId!,
                            menuItemId: selectedMenuId,
                            ingredients: clean,
                            notes: recipeNotes,
                          });
                        }}
                      >
                        {saveRecipeMutation.isPending ? 'Saving...' : 'Save Recipe'}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 3: PURCHASES & SUPPLIERS */}
      {tab === 'purchases' && (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle className="text-base">Recent Stock Purchases</CardTitle>
              <CardDescription>Each purchase automatically increments stock and logs movements.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {(purchasesQuery.data ?? []).length === 0 ? (
                <p className="text-sm text-muted-foreground">No purchases recorded yet.</p>
              ) : (
                purchasesQuery.data!.map((p) => (
                  <div key={p.id} className="rounded-xl border p-3 text-sm">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-semibold">
                          {p.supplier?.name ?? 'Direct Purchase'}{' '}
                          {p.invoice_reference ? `• #${p.invoice_reference}` : ''}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {p.purchase_date} • {p.category_type.toUpperCase()} • {p.payment_method.toUpperCase()}
                        </p>
                      </div>
                      <span className="font-bold tabular-nums">{formatINR(p.total_amount)}</span>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className="text-base">Suppliers ({suppliers.length})</CardTitle>
              <CardDescription>Kitchen and Bar wholesale vendors.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {suppliers.length === 0 ? (
                <p className="text-sm text-muted-foreground">No suppliers added yet.</p>
              ) : (
                suppliers.map((s) => (
                  <div key={s.id} className="flex items-center justify-between rounded-xl border p-3 text-sm">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{s.name}</span>
                        <Badge variant="outline" className="capitalize">
                          {s.category_focus ?? 'general'}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {s.contact_person ?? ''} {s.phone ? `• ${s.phone}` : ''}
                      </p>
                    </div>
                    {isOwner && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => {
                          if (!window.confirm(`Delete supplier "${s.name}"?`)) return;
                          deleteSupplierMutation.mutate({
                            businessId: businessId!,
                            supplierId: s.id,
                          });
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 4: MOVEMENT LEDGER */}
      {tab === 'ledger' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Immutable Inventory Movement Ledger</CardTitle>
            <CardDescription>
              Full trace of opening balances, purchases, sale deductions, and manual adjustments.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {(movementsQuery.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No stock movements logged yet.</p>
            ) : (
              movementsQuery.data!.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-col justify-between gap-2 rounded-xl border p-3 text-sm sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{m.inventory_item?.name ?? 'Item'}</span>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {m.movement_type.replace('_', ' ')}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(m.created_at)} • {m.notes ?? ''} • {m.actor?.full_name ?? 'System'}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t pt-1.5 tabular-nums sm:block sm:border-t-0 sm:pt-0 sm:text-right">
                    <span
                      className={cn(
                        'font-bold',
                        Number(m.quantity_delta) >= 0 ? 'text-success' : 'text-destructive'
                      )}
                    >
                      {Number(m.quantity_delta) >= 0 ? `+${m.quantity_delta}` : m.quantity_delta}{' '}
                      {m.inventory_item?.unit}
                    </span>
                    <p className="text-xs text-muted-foreground">
                      Balance: {m.balance_after} {m.inventory_item?.unit}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* ADD / EDIT STOCK ITEM MODAL */}
      <Dialog open={itemModalOpen} onOpenChange={setItemModalOpen}>
        <DialogContent className="max-w-md" onClose={() => setItemModalOpen(false)}>
          <DialogHeader>
            <DialogTitle>{editingStock ? 'Edit Stock Item' : 'Add Stock Item'}</DialogTitle>
            <DialogDescription>
              Track food ingredients and bar liquor bottles/units separately.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!businessId || !stockForm.name.trim()) return;
              saveStockMutation.mutate({
                businessId,
                itemId: editingStock?.id,
                name: stockForm.name,
                categoryType: stockForm.categoryType,
                subCategory: stockForm.subCategory,
                unit: stockForm.unit,
                openingStock: editingStock ? undefined : Number(stockForm.openingStock) || 0,
                minimumStock: Number(stockForm.minimumStock) || 0,
                lastPurchaseRate: stockForm.lastPurchaseRate
                  ? Number(stockForm.lastPurchaseRate)
                  : null,
                preferredSupplierId: stockForm.preferredSupplierId || null,
              });
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <Label>Item Name</Label>
              <Input
                required
                placeholder="e.g. Paneer / Chicken / Royal Stag 750ml"
                value={stockForm.name}
                onChange={(e) => setStockForm({ ...stockForm, name: e.target.value })}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Inventory Type</Label>
                <Select
                  value={stockForm.categoryType}
                  onChange={(e) =>
                    setStockForm({
                      ...stockForm,
                      categoryType: e.target.value as BillingCategory,
                    })
                  }
                >
                  <option value="food">Kitchen / Food</option>
                  <option value="liquor">Bar / Liquor</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Unit</Label>
                <Select
                  value={stockForm.unit}
                  onChange={(e) => setStockForm({ ...stockForm, unit: e.target.value })}
                >
                  <option value="kg">kg</option>
                  <option value="g">grams (g)</option>
                  <option value="liter">liter</option>
                  <option value="ml">ml</option>
                  <option value="bottle">bottle</option>
                  <option value="bottle_750ml">bottle_750ml</option>
                  <option value="piece">piece</option>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {!editingStock && (
                <div className="space-y-1">
                  <Label>Opening Stock</Label>
                  <Input
                    type="number"
                    step="0.001"
                    value={stockForm.openingStock}
                    onChange={(e) =>
                      setStockForm({ ...stockForm, openingStock: e.target.value })
                    }
                  />
                </div>
              )}
              <div className="space-y-1">
                <Label>Minimum Alert Level</Label>
                <Input
                  type="number"
                  step="0.001"
                  value={stockForm.minimumStock}
                  onChange={(e) =>
                    setStockForm({ ...stockForm, minimumStock: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setItemModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveStockMutation.isPending}>
                Save Item
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ADJUST STOCK MODAL */}
      <Dialog open={Boolean(adjustTarget)} onOpenChange={(o) => !o && setAdjustTarget(null)}>
        <DialogContent className="max-w-md" onClose={() => setAdjustTarget(null)}>
          {adjustTarget && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                adjustMutation.mutate({
                  businessId: businessId!,
                  inventoryItemId: adjustTarget.id,
                  movementType: adjustType,
                  quantity: Number(adjustQty) || 0,
                  notes: adjustNotes,
                });
              }}
              className="space-y-3"
            >
              <DialogHeader>
                <DialogTitle>Adjust Stock: {adjustTarget.name}</DialogTitle>
                <DialogDescription>
                  Current stock: {adjustTarget.current_stock} {adjustTarget.unit}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-1">
                <Label>Adjustment Type</Label>
                <Select
                  value={adjustType}
                  onChange={(e) =>
                    setAdjustType(
                      e.target.value as
                        | 'manual_addition'
                        | 'manual_reduction'
                        | 'wastage'
                    )
                  }
                >
                  <option value="manual_addition">Manual Addition (+)</option>
                  <option value="manual_reduction">Manual Reduction (-)</option>
                  <option value="wastage">Spoilage / Breakage / Wastage (-)</option>
                </Select>
              </div>

              <div className="space-y-1">
                <Label>Quantity ({adjustTarget.unit})</Label>
                <Input
                  type="number"
                  step="0.001"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label>Reason / Note</Label>
                <Input
                  required
                  placeholder="e.g. Bottle broken / Physical audit correction"
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setAdjustTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={adjustMutation.isPending}>
                  Record Adjustment
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ADD SUPPLIER MODAL */}
      <Dialog open={supplierModalOpen} onOpenChange={setSupplierModalOpen}>
        <DialogContent className="max-w-md" onClose={() => setSupplierModalOpen(false)}>
          <DialogHeader>
            <DialogTitle>Add Supplier</DialogTitle>
            <DialogDescription>Save vendor details for stock purchases.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!businessId || !supplierForm.name.trim()) return;
              saveSupplierMutation.mutate({
                businessId,
                name: supplierForm.name,
                contactPerson: supplierForm.contactPerson,
                phone: supplierForm.phone,
                gstin: supplierForm.gstin,
                categoryFocus: supplierForm.categoryFocus,
              });
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <Label>Supplier Name</Label>
              <Input
                required
                value={supplierForm.name}
                onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Contact Person</Label>
                <Input
                  value={supplierForm.contactPerson}
                  onChange={(e) =>
                    setSupplierForm({ ...supplierForm, contactPerson: e.target.value })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>Phone</Label>
                <Input
                  value={supplierForm.phone}
                  onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Supply Category</Label>
              <Select
                value={supplierForm.categoryFocus}
                onChange={(e) =>
                  setSupplierForm({ ...supplierForm, categoryFocus: e.target.value })
                }
              >
                <option value="food">Kitchen / Raw Materials</option>
                <option value="liquor">Liquor / Beverages</option>
                <option value="general">General</option>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setSupplierModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveSupplierMutation.isPending}>
                Save Supplier
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* RECORD PURCHASE MODAL */}
      <Dialog open={purchaseModalOpen} onOpenChange={setPurchaseModalOpen}>
        <DialogContent className="max-w-2xl" onClose={() => setPurchaseModalOpen(false)}>
          <DialogHeader>
            <DialogTitle>Record Stock Purchase</DialogTitle>
            <DialogDescription>
              Adds received quantities directly to stock and records purchase cost history.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!businessId) return;
              const valid = purchaseLines
                .filter(
                  (l) => l.inventory_item_id && Number(l.quantity) > 0 && Number(l.unit_cost) >= 0
                )
                .map((l) => ({
                  inventory_item_id: l.inventory_item_id,
                  quantity: Number(l.quantity),
                  unit_cost: Number(l.unit_cost),
                }));
              if (valid.length === 0) return;
              recordPurchaseMutation.mutate({
                businessId,
                supplierId: purchaseForm.supplierId || null,
                invoiceReference: purchaseForm.invoiceRef,
                purchaseDate: purchaseForm.purchaseDate,
                categoryType: purchaseForm.categoryType,
                paymentMethod: purchaseForm.paymentMethod,
                items: valid,
                notes: purchaseForm.notes,
              });
            }}
            className="space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Supplier</Label>
                <Select
                  value={purchaseForm.supplierId}
                  onChange={(e) =>
                    setPurchaseForm({ ...purchaseForm, supplierId: e.target.value })
                  }
                >
                  <option value="">Direct / Walk-in</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Bill / Ref No.</Label>
                <Input
                  value={purchaseForm.invoiceRef}
                  onChange={(e) =>
                    setPurchaseForm({ ...purchaseForm, invoiceRef: e.target.value })
                  }
                  placeholder="Optional"
                />
              </div>
              <div className="space-y-1">
                <Label>Date</Label>
                <Input
                  type="date"
                  value={purchaseForm.purchaseDate}
                  onChange={(e) =>
                    setPurchaseForm({ ...purchaseForm, purchaseDate: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="space-y-2">
              {purchaseLines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 items-center gap-2 rounded-xl border p-2 sm:border-0 sm:p-0">
                  <div className={cn('col-span-12', purchaseLines.length > 1 ? 'sm:col-span-5' : 'sm:col-span-6')}>
                    <Select
                      value={line.inventory_item_id}
                      onChange={(e) => {
                        const next = [...purchaseLines];
                        next[idx].inventory_item_id = e.target.value;
                        setPurchaseLines(next);
                      }}
                    >
                      <option value="">Select stock item...</option>
                      {items.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name} ({i.unit})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className={cn(purchaseLines.length > 1 ? 'col-span-5 sm:col-span-3' : 'col-span-6 sm:col-span-3')}>
                    <Input
                      type="number"
                      step="0.001"
                      placeholder="Qty"
                      value={line.quantity}
                      onChange={(e) => {
                        const next = [...purchaseLines];
                        next[idx].quantity = e.target.value;
                        setPurchaseLines(next);
                      }}
                    />
                  </div>
                  <div className={cn(purchaseLines.length > 1 ? 'col-span-5 sm:col-span-3' : 'col-span-6 sm:col-span-3')}>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Rate ₹"
                      value={line.unit_cost}
                      onChange={(e) => {
                        const next = [...purchaseLines];
                        next[idx].unit_cost = e.target.value;
                        setPurchaseLines(next);
                      }}
                    />
                  </div>
                  {purchaseLines.length > 1 && (
                    <div className="col-span-2 flex justify-end sm:col-span-1">
                      <button
                        type="button"
                        onClick={() =>
                          setPurchaseLines(purchaseLines.filter((_, i) => i !== idx))
                        }
                        aria-label="Remove purchase line"
                        className="rounded-lg p-2 text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setPurchaseLines([
                    ...purchaseLines,
                    { inventory_item_id: '', quantity: '', unit_cost: '' },
                  ])
                }
              >
                <Plus className="h-4 w-4" />
                Add Line
              </Button>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPurchaseModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={recordPurchaseMutation.isPending}>
                Save Purchase
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
