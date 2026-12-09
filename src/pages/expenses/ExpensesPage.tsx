import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Trash2, Wallet } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import {
  EXPENSE_CATEGORIES,
  fetchExpenses,
  softDeleteExpense,
  upsertExpense,
} from '@/services/expenseService';
import type { Expense, PaymentMethod } from '@/types/pos';
import { cn, formatINR } from '@/lib/utils';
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

export function ExpensesPage() {
  const queryClient = useQueryClient();
  const { context, getRole, hasPermission } = useAuthStore();
  const businessId = context?.business?.id;
  const isOwner = getRole() === 'owner';
  const canManage = hasPermission('expenses.manage');

  const [categoryFilter, setCategoryFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [form, setForm] = useState({
    category: 'Raw Materials',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'cash' as PaymentMethod,
    description: '',
  });
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const expensesQuery = useQuery({
    queryKey: ['expenses', businessId, fromDate, toDate, categoryFilter],
    queryFn: () =>
      fetchExpenses({
        businessId: businessId!,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        category: categoryFilter,
      }),
    enabled: Boolean(businessId),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (expensesQuery.data ?? []).filter((e) => {
      if (!q) return true;
      return (
        e.category.toLowerCase().includes(q) ||
        (e.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [expensesQuery.data, search]);

  const totalAmount = useMemo(
    () => filtered.reduce((s, e) => s + Number(e.amount), 0),
    [filtered]
  );

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['expenses', businessId] });
    queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
  };

  const saveMutation = useMutation({
    mutationFn: upsertExpense,
    onSuccess: () => {
      invalidate();
      setModalOpen(false);
      setFeedback({ type: 'ok', msg: 'Expense saved.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to save expense' }),
  });

  const deleteMutation = useMutation({
    mutationFn: softDeleteExpense,
    onSuccess: () => {
      invalidate();
      setFeedback({ type: 'ok', msg: 'Expense removed and logged in audit trail.' });
    },
    onError: (e) =>
      setFeedback({ type: 'err', msg: e instanceof Error ? e.message : 'Failed to delete expense' }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Expense Management</h2>
          <p className="text-sm text-muted-foreground">
            Track daily raw material, liquor, electricity, staff, and maintenance expenses.
          </p>
        </div>

        {canManage && (
          <Button
            onClick={() => {
              setEditing(null);
              setForm({
                category: 'Raw Materials',
                amount: '',
                expenseDate: new Date().toISOString().slice(0, 10),
                paymentMethod: 'cash',
                description: '',
              });
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Add Expense
          </Button>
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

      {/* Filters & Total Summary */}
      <div className="grid gap-3 lg:grid-cols-12">
        <Card className="lg:col-span-9">
          <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search description..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              aria-label="From date"
            />
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              aria-label="To date"
            />
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader className="pb-1 pt-4">
            <CardDescription className="flex items-center justify-between">
              <span>Filtered Total</span>
              <Wallet className="h-4 w-4 text-primary" />
            </CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">
              {formatINR(totalAmount)}
            </CardTitle>
          </CardHeader>
          <CardContent className="pb-3 text-xs text-muted-foreground">
            {filtered.length} recorded expense(s)
          </CardContent>
        </Card>
      </div>

      {/* Expense List */}
      {filtered.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            No expenses recorded for the selected filters.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((exp) => (
            <Card key={exp.id}>
              <CardContent className="flex flex-col justify-between gap-2 p-4 sm:flex-row sm:items-center">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{exp.category}</span>
                    <Badge variant="outline" className="uppercase text-[10px]">
                      {exp.payment_method}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{exp.expense_date}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {exp.description || 'No description'} • Added by{' '}
                    {exp.added_by_profile?.full_name ?? 'Staff'}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 border-t pt-2 sm:border-t-0 sm:pt-0">
                  <span className="text-base font-bold tabular-nums">{formatINR(exp.amount)}</span>
                  {canManage && (
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setEditing(exp);
                          setForm({
                            category: exp.category,
                            amount: String(exp.amount),
                            expenseDate: exp.expense_date,
                            paymentMethod: exp.payment_method,
                            description: exp.description ?? '',
                          });
                          setModalOpen(true);
                        }}
                      >
                        Edit
                      </Button>
                      {isOwner && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => {
                            if (!window.confirm(`Delete expense "${exp.category}" (${formatINR(exp.amount)})?`)) return;
                            deleteMutation.mutate({ businessId: businessId!, expenseId: exp.id });
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* ADD / EDIT EXPENSE MODAL */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md" onClose={() => setModalOpen(false)}>
          <DialogHeader>
            <DialogTitle>{editing ? 'Edit Expense' : 'Add Daily Expense'}</DialogTitle>
            <DialogDescription>All expenses are tracked with date, method, and staff attribution.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!businessId) return;
              saveMutation.mutate({
                businessId,
                expenseId: editing?.id,
                category: form.category,
                amount: Number(form.amount) || 0,
                expenseDate: form.expenseDate,
                paymentMethod: form.paymentMethod,
                description: form.description,
              });
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <Label>Category</Label>
              <Select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Amount (₹)</Label>
                <Input
                  type="number"
                  step="0.01"
                  required
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Date</Label>
                <Input
                  type="date"
                  required
                  value={form.expenseDate}
                  onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Payment Method</Label>
              <Select
                value={form.paymentMethod}
                onChange={(e) =>
                  setForm({ ...form, paymentMethod: e.target.value as PaymentMethod })
                }
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="other">Other</option>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Description</Label>
              <Input
                placeholder="e.g. Sabji & dairy morning purchase"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                Save Expense
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
