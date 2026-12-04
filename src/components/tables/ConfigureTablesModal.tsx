import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Settings2, Trash2 } from 'lucide-react';
import type { TableWithActiveOrder } from '@/types/pos';
import { useAuthStore } from '@/stores/authStore';
import { ownerDeleteTable, upsertRestaurantTable } from '@/services/tableService';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';

export function ConfigureTablesModal({
  open,
  onOpenChange,
  tables,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tables: TableWithActiveOrder[];
}) {
  const queryClient = useQueryClient();
  const businessId = useAuthStore((s) => s.context?.business?.id);
  const isOwner = useAuthStore((s) => s.getRole() === 'owner');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [tableNumber, setTableNumber] = useState('');
  const [tableName, setTableName] = useState('');
  const [section, setSection] = useState('Main Hall');
  const [capacity, setCapacity] = useState('4');
  const [sortOrder, setSortOrder] = useState('10');
  const [isActive, setIsActive] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: upsertRestaurantTable,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
      setEditingId(null);
      setTableNumber('');
      setTableName('');
      setSection('Main Hall');
      setCapacity('4');
      setIsActive(true);
      setErr(null);
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Failed to save table'),
  });

  const deleteMutation = useMutation({
    mutationFn: ownerDeleteTable,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
      queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
      setErr(null);
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Failed to delete table'),
  });

  if (!businessId) return null;

  const startEdit = (t: TableWithActiveOrder) => {
    setEditingId(t.id);
    setTableNumber(t.table_number);
    setTableName(t.table_name);
    setSection(t.section);
    setCapacity(String(t.seating_capacity));
    setSortOrder(String(t.sort_order));
    setIsActive(t.is_active);
    setErr(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!tableNumber.trim() || !tableName.trim()) {
      setErr('Table number and name are required.');
      return;
    }
    mutation.mutate({
      businessId,
      tableId: editingId ?? undefined,
      tableNumber: tableNumber.trim(),
      tableName: tableName.trim(),
      section: section.trim() || 'Main Hall',
      seatingCapacity: Math.max(1, parseInt(capacity, 10) || 4),
      sortOrder: parseInt(sortOrder, 10) || 0,
      isActive,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-primary" />
            Configure Dining &amp; Bar Tables
          </DialogTitle>
          <DialogDescription>
            Add new tables or update table names, sections, and seating capacities.
          </DialogDescription>
        </DialogHeader>

        {err && (
          <div className="mb-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {err}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border bg-secondary/30 p-3.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {editingId ? 'Edit Selected Table' : 'Add New Table'}
          </p>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1">
              <Label>Table No.</Label>
              <Input
                placeholder="e.g. 09 or B3"
                value={tableNumber}
                onChange={(e) => setTableNumber(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Display Name</Label>
              <Input
                placeholder="e.g. Table 09"
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Section</Label>
              <Input
                placeholder="Main Hall / Bar Lounge"
                value={section}
                onChange={(e) => setSection(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label>Seats</Label>
              <Input
                type="number"
                min={1}
                max={50}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <Switch checked={isActive} onCheckedChange={setIsActive} />
              <span className="text-xs font-medium">Table Active</span>
            </div>

            <div className="flex gap-2">
              {editingId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setEditingId(null);
                    setTableNumber('');
                    setTableName('');
                  }}
                >
                  Cancel Edit
                </Button>
              )}
              <Button type="submit" size="sm" disabled={mutation.isPending}>
                <Plus className="h-4 w-4" />
                {mutation.isPending ? 'Saving...' : editingId ? 'Update Table' : 'Add Table'}
              </Button>
            </div>
          </div>
        </form>

        <div className="mt-4 max-h-60 space-y-2 overflow-y-auto pr-1">
          {tables.map((t) => (
            <div
              key={t.id}
              className="flex items-center justify-between rounded-xl border px-3 py-2 text-sm"
            >
              <div>
                <span className="font-semibold">{t.table_name}</span>{' '}
                <span className="text-xs text-muted-foreground">
                  (#{t.table_number} • {t.section} • {t.seating_capacity} seats)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={() => startEdit(t)}>
                  Edit
                </Button>
                {isOwner && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-destructive"
                    disabled={deleteMutation.isPending}
                    onClick={() => {
                      if (!window.confirm(`Delete ${t.table_name}?`)) return;
                      deleteMutation.mutate({ businessId, tableId: t.id });
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
