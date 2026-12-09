import { useMemo, useState } from 'react';
import { Minus, Plus, Search, Wine, Utensils } from 'lucide-react';
import type { BillingCategory, MenuCategory, MenuItem } from '@/types/pos';
import { cn, formatINR } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

interface MenuItemPickerProps {
  categories: MenuCategory[];
  items: MenuItem[];
  stagedItems: Record<string, number>;
  onChangeQuantity: (menuItemId: string, nextQty: number) => void;
  singleColumn?: boolean;
}

export function MenuItemPicker({
  categories,
  items,
  stagedItems,
  onChangeQuantity,
  singleColumn = false,
}: MenuItemPickerProps) {
  const [search, setSearch] = useState('');
  const [billingFilter, setBillingFilter] = useState<'all' | BillingCategory>('all');
  const [categoryId, setCategoryId] = useState<string>('all');

  const visibleCategories = useMemo(() => {
    if (billingFilter === 'all') return categories;
    return categories.filter((c) => c.billing_category === billingFilter);
  }, [categories, billingFilter]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (!item.is_available) return false;
      if (billingFilter !== 'all' && item.billing_category !== billingFilter) return false;
      if (categoryId !== 'all' && item.category_id !== categoryId) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, billingFilter, categoryId, search]);

  return (
    <div className="space-y-3">
      {/* Search & Food/Bar Split */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search food or bar items..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="grid grid-cols-3 gap-1.5 rounded-xl border bg-secondary/50 p-1">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'food', label: 'Food' },
              { id: 'liquor', label: 'Bar' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setBillingFilter(tab.id);
                setCategoryId('all');
              }}
              className={cn(
                'rounded-lg px-3 py-2 text-xs font-semibold transition-colors',
                billingFilter === tab.id
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Category Chips */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:flex-wrap">
        <button
          type="button"
          onClick={() => setCategoryId('all')}
          className={cn(
            'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
            categoryId === 'all'
              ? 'border-primary bg-primary text-primary-foreground'
              : 'bg-card text-muted-foreground hover:bg-secondary'
          )}
        >
          All Categories
        </button>
        {visibleCategories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategoryId(cat.id)}
            className={cn(
              'shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
              categoryId === cat.id
                ? 'border-primary bg-primary text-primary-foreground'
                : 'bg-card text-muted-foreground hover:bg-secondary'
            )}
          >
            {cat.name}
          </button>
        ))}
      </div>

      {/* Item Cards */}
      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
          No matching available items found.
        </div>
      ) : (
        <div
          className={cn(
            'grid max-h-[340px] gap-2 overflow-y-auto pr-1',
            !singleColumn && 'sm:grid-cols-2'
          )}
        >
          {filteredItems.map((item) => {
            const qty = stagedItems[item.id] ?? 0;
            return (
              <div
                key={item.id}
                className={cn(
                  'flex items-center justify-between gap-2 rounded-xl border p-3 transition-colors',
                  qty > 0 ? 'border-primary bg-primary/5' : 'bg-card'
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {item.billing_category === 'liquor' ? (
                      <Wine className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    ) : (
                      <span
                        className={cn(
                          'inline-block h-2.5 w-2.5 shrink-0 rounded-full',
                          item.is_veg === false ? 'bg-red-600' : 'bg-emerald-600'
                        )}
                        title={item.is_veg === false ? 'Non-Veg' : 'Veg'}
                      />
                    )}
                    <p className="truncate text-sm font-semibold">{item.name}</p>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground tabular-nums">
                      {formatINR(item.selling_price)}
                    </span>
                    <span>/ {item.unit}</span>
                    {item.billing_category === 'liquor' && (
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                        <Utensils className="hidden" /> Bar
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Touch-Friendly Qty Controls */}
                <div className="flex items-center gap-1.5">
                  {qty > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => onChangeQuantity(item.id, Math.max(qty - 1, 0))}
                        aria-label={`Decrease ${item.name}`}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border bg-card text-foreground hover:bg-secondary active:scale-95"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-7 text-center text-sm font-bold tabular-nums">
                        {qty}
                      </span>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onChangeQuantity(item.id, qty + 1)}
                    aria-label={`Add ${item.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-95"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

