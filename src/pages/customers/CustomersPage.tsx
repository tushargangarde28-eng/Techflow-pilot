import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Printer, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import {
  fetchCustomerInvoices,
  fetchCustomers,
  ownerDeleteCustomer,
  upsertCustomer,
} from '@/services/customerService';
import type { Customer, Invoice } from '@/types/pos';
import { formatDateTime, formatINR } from '@/lib/utils';
import { ReceiptPreviewModal } from '@/components/billing/ReceiptPreviewModal';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function CustomersPage() {
  const queryClient = useQueryClient();
  const businessId = useAuthStore((s) => s.context?.business?.id);
  const isOwner = useAuthStore((s) => s.getRole() === 'owner');

  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [form, setForm] = useState({ fullName: '', phone: '', notes: '' });

  const customersQuery = useQuery({
    queryKey: ['customers', businessId],
    queryFn: () => fetchCustomers(businessId!),
    enabled: Boolean(businessId),
  });

  const historyQuery = useQuery({
    queryKey: ['customer-invoices', businessId, selectedCustomer?.id],
    queryFn: () =>
      fetchCustomerInvoices({ businessId: businessId!, customerId: selectedCustomer!.id }),
    enabled: Boolean(businessId && selectedCustomer),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (customersQuery.data ?? []).filter((c) => {
      if (!q) return true;
      return (
        c.full_name.toLowerCase().includes(q) || (c.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [customersQuery.data, search]);

  const saveMutation = useMutation({
    mutationFn: upsertCustomer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers', businessId] });
      setModalOpen(false);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: ownerDeleteCustomer,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers', businessId] });
      setSelectedCustomer(null);
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Customer Directory</h2>
          <p className="text-sm text-muted-foreground">
            Optional guest profiles, visit history, total spend, and bill lookup. Walk-in guests remain anonymous unless saved.
          </p>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setForm({ fullName: '', phone: '', notes: '' });
            setModalOpen(true);
          }}
        >
          <UserPlus className="h-4 w-4" />
          Add Customer
        </Button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search customer by name or phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {filtered.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center py-12 text-center text-sm text-muted-foreground">
            <Users className="mb-2 h-8 w-8" />
            No saved customers found. Attach a phone number during billing or click Add Customer.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((c) => (
            <Card
              key={c.id}
              onClick={() => setSelectedCustomer(c)}
              className="cursor-pointer transition-all hover:border-primary/60 hover:shadow-card-hover"
            >
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <CardTitle className="truncate text-base">{c.full_name}</CardTitle>
                    <CardDescription className="truncate">{c.phone || 'No phone number'}</CardDescription>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant="outline">{c.total_visits} visits</Badge>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!window.confirm(`Delete customer "${c.full_name}"?`)) return;
                          deleteMutation.mutate({ businessId: businessId!, customerId: c.id });
                        }}
                        className="rounded-lg p-1 text-destructive hover:bg-destructive/10"
                        aria-label={`Delete ${c.full_name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex items-center justify-between border-t pt-3 text-xs">
                <span className="text-muted-foreground">
                  Last: {c.last_visit_at ? formatDateTime(c.last_visit_at) : '—'}
                </span>
                <span className="text-sm font-bold tabular-nums">{formatINR(c.total_spent)}</span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* ADD / EDIT CUSTOMER MODAL */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-md" onClose={() => setModalOpen(false)}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-4 w-4" /> {editing ? 'Edit Customer' : 'Add Customer'}
            </DialogTitle>
            <DialogDescription>Store optional contact details for repeat guests.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!businessId || !form.fullName.trim()) return;
              saveMutation.mutate({
                businessId,
                customerId: editing?.id,
                fullName: form.fullName,
                phone: form.phone,
                notes: form.notes,
              });
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <Label>Full Name</Label>
              <Input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Phone Number</Label>
              <Input
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label>Notes</Label>
              <Input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                Save
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* CUSTOMER PREVIOUS BILLS MODAL */}
      <Dialog
        open={Boolean(selectedCustomer)}
        onOpenChange={(o) => !o && setSelectedCustomer(null)}
      >
        <DialogContent className="max-w-lg" onClose={() => setSelectedCustomer(null)}>
          {selectedCustomer && (
            <div className="space-y-4">
              <DialogHeader>
                <DialogTitle>{selectedCustomer.full_name}</DialogTitle>
                <DialogDescription>
                  {selectedCustomer.phone ?? 'No phone'} • {selectedCustomer.total_visits} visits •
                  Total: {formatINR(selectedCustomer.total_spent)}
                </DialogDescription>
              </DialogHeader>

              <div className="max-h-72 space-y-2 overflow-y-auto">
                {historyQuery.isLoading ? (
                  <p className="text-sm text-muted-foreground">Loading bills...</p>
                ) : (historyQuery.data ?? []).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No bills linked to this customer yet.</p>
                ) : (
                  historyQuery.data!.map((inv) => (
                    <div
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-xl border p-3 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{inv.invoice_number}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {formatDateTime(inv.issued_at)} • {inv.status.toUpperCase()}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-bold tabular-nums">{formatINR(inv.total_amount)}</span>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setPreviewInvoice(inv)}
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ReceiptPreviewModal
        open={Boolean(previewInvoice)}
        onOpenChange={(o) => !o && setPreviewInvoice(null)}
        invoice={previewInvoice}
      />
    </div>
  );
}
