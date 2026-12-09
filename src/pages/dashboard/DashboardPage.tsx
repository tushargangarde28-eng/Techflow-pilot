import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ClipboardList,
  Grid2X2,
  IndianRupee,
  Radio,
  ReceiptText,
  Trash2,
  TrendingUp,
  Utensils,
  Wallet,
  Wine,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { usePosRealtime } from '@/hooks/usePosRealtime';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { fetchDashboardSummary } from '@/services/dashboardService';
import { ownerDeleteOrder } from '@/services/orderService';
import { ClearOrdersDialog } from '@/components/orders/ClearOrdersDialog';
import { formatDateTime, formatINR } from '@/lib/utils';
import { RoleBadge } from '@/components/common/BrandMark';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function DashboardPage() {
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const { context, getRole, hasPermission } = useAuthStore();
  const businessId = context?.business?.id;
  const role = getRole();
  const isOwner = role === 'owner';
  const syncState = usePosRealtime();

  const [clearOpen, setClearOpen] = useState(false);
  const [dashMsg, setDashMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const dashQuery = useQuery({
    queryKey: ['dashboard', businessId],
    queryFn: () => fetchDashboardSummary(businessId!),
    enabled: Boolean(businessId),
    refetchInterval: 60_000,
  });

  const invalidateDashboardData = () => {
    queryClient.invalidateQueries({ queryKey: ['dashboard', businessId] });
    queryClient.invalidateQueries({ queryKey: ['orders', businessId] });
    queryClient.invalidateQueries({ queryKey: ['invoices', businessId] });
    queryClient.invalidateQueries({ queryKey: ['tables', businessId] });
  };

  const deleteRecentOrderMutation = useMutation({
    mutationFn: ownerDeleteOrder,
    onSuccess: () => {
      invalidateDashboardData();
      setDashMsg({ type: 'ok', text: 'Order deleted from Recent Orders.' });
    },
    onError: (err) => {
      setDashMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete order.',
      });
    },
  });

  const data = dashQuery.data;

  // Dedicated clean & fast Mobile Home layout (Section 13)
  if (isMobile) {
    return (
      <div className="space-y-4">
        {/* Hero Today's Sales + Primary Quick Actions */}
        <div className="rounded-2xl bg-primary p-4 text-primary-foreground shadow-md">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium opacity-80">Today&apos;s Sales</span>
            <span className="text-[11px] opacity-80">
              {data?.completed_bills ?? 0} bills paid
            </span>
          </div>
          <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">
            {dashQuery.isLoading ? '...' : formatINR(data?.today_total_sales ?? 0)}
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <Link to="/tables">
              <Button
                variant="secondary"
                size="touch"
                className="w-full font-semibold"
              >
                <Grid2X2 className="h-4 w-4" />
                Tables
              </Button>
            </Link>
            <Link to="/billing">
              <Button
                variant="outline"
                size="touch"
                className="w-full border-white/30 bg-white/10 text-white hover:bg-white/20"
              >
                <ReceiptText className="h-4 w-4" />
                Quick Bill
              </Button>
            </Link>
          </div>
        </div>

        {/* Clean 2x2 Operational Summary */}
        <div className="grid grid-cols-2 gap-2.5">
          <Link
            to="/tables"
            className="flex flex-col justify-between rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3.5 dark:border-emerald-800 dark:bg-emerald-950/30"
          >
            <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
              Available Tables
            </p>
            <p className="mt-1.5 text-2xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {data?.table_counts.available ?? 0}
            </p>
          </Link>

          <Link
            to="/tables"
            className="flex flex-col justify-between rounded-2xl border border-red-200 bg-red-50/60 p-3.5 dark:border-red-800 dark:bg-red-950/30"
          >
            <p className="text-xs font-medium text-red-800 dark:text-red-300">
              Occupied Tables
            </p>
            <p className="mt-1.5 text-2xl font-bold text-red-700 dark:text-red-300 tabular-nums">
              {(data?.table_counts.occupied ?? 0) + (data?.table_counts.bill_pending ?? 0)}
            </p>
          </Link>

          <Link
            to="/billing"
            className="flex flex-col justify-between rounded-2xl border border-amber-200 bg-amber-50/60 p-3.5 dark:border-amber-800 dark:bg-amber-950/30"
          >
            <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
              Pending Bills
            </p>
            <p className="mt-1.5 text-xl font-bold text-amber-700 dark:text-amber-300 tabular-nums">
              {formatINR(data?.pending_payments ?? 0)}
            </p>
          </Link>

          <div className="flex flex-col justify-between rounded-2xl border bg-card p-3.5">
            <p className="text-xs font-medium text-muted-foreground">Food / Bar</p>
            <div className="mt-1.5 space-y-0.5 tabular-nums">
              <p className="text-sm font-bold text-foreground">
                Food: {formatINR(data?.food_sales ?? 0)}
              </p>
              <p className="text-xs font-semibold text-amber-600">
                Bar: {formatINR(data?.liquor_sales ?? 0)}
              </p>
            </div>
          </div>
        </div>

        {/* Compact Recent Orders */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-sm">Recent Orders</CardTitle>
              <div className="flex items-center gap-2">
                {isOwner && (data?.recent_orders ?? []).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setDashMsg(null);
                      setClearOpen(true);
                    }}
                    className="text-xs font-semibold text-destructive hover:underline"
                  >
                    Clear
                  </button>
                )}
                <Link to="/orders" className="text-xs font-semibold text-primary">
                  View All
                </Link>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {dashMsg && (
              <p
                className={`rounded-lg px-2.5 py-1.5 text-xs ${
                  dashMsg.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-destructive/10 text-destructive'
                }`}
              >
                {dashMsg.text}
              </p>
            )}
            {(data?.recent_orders ?? []).length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground">No orders yet today.</p>
            ) : (
              data!.recent_orders.slice(0, 4).map((ord) => (
                <div
                  key={ord.id}
                  className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-sm"
                >
                  <Link
                    to={ord.table_number ? '/tables' : '/orders'}
                    className="min-w-0 flex-1"
                  >
                    <p className="font-semibold truncate">
                      {ord.table_number ? `Table ${ord.table_number}` : ord.order_type.toUpperCase()}
                    </p>
                    <p className="text-[11px] text-muted-foreground">{ord.order_number}</p>
                  </Link>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <p className="font-bold tabular-nums">{formatINR(ord.total_amount)}</p>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {ord.status.replace('_', ' ')}
                      </Badge>
                    </div>
                    {isOwner && (
                      <button
                        type="button"
                        aria-label={`Delete order ${ord.order_number}`}
                        disabled={deleteRecentOrderMutation.isPending}
                        onClick={() => {
                          if (!window.confirm(`Delete order ${ord.order_number}?`)) return;
                          deleteRecentOrderMutation.mutate({
                            businessId: businessId!,
                            orderId: ord.id,
                          });
                        }}
                        className="rounded-lg p-1.5 text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {businessId && (
          <ClearOrdersDialog
            open={clearOpen}
            onOpenChange={setClearOpen}
            businessId={businessId}
            onCleared={(msg) => {
              setDashMsg({ type: 'ok', text: msg });
              invalidateDashboardData();
            }}
          />
        )}
      </div>
    );
  }

  const foodVsLiquorData = [
    {
      name: "Today's Split",
      Food: data?.food_sales ?? 0,
      Liquor: data?.liquor_sales ?? 0,
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header & Quick Actions */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border bg-card p-5 shadow-card sm:flex-row sm:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight">
              Welcome, {context?.profile?.full_name ?? 'Staff'}
            </h2>
            <RoleBadge role={role} />
            <Badge variant={syncState === 'live' ? 'success' : 'warning'} className="gap-1 text-[11px]">
              <Radio className="h-3 w-3" />
              {syncState === 'live' ? 'Realtime Active' : syncState}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            {context?.business?.name || context?.business?.legal_name || 'Techflow Pilot POS'} •{' '}
            {[context?.business?.village_city, context?.business?.district]
              .filter(Boolean)
              .join(', ')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link to="/tables">
            <Button size="default" className="gap-2">
              <Grid2X2 className="h-4 w-4" />
              Open Tables
            </Button>
          </Link>
          <Link to="/orders">
            <Button variant="outline" size="default" className="gap-2">
              <ClipboardList className="h-4 w-4" />
              Orders
            </Button>
          </Link>
          <Link to="/billing">
            <Button variant="outline" size="default" className="gap-2">
              <ReceiptText className="h-4 w-4" />
              POS Billing
            </Button>
          </Link>
        </div>
      </div>

      {dashQuery.isError && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          Unable to load live dashboard metrics. Confirm migration `202612040005` is applied in Supabase.
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between gap-2">
              <span>Today&apos;s Total Sales</span>
              <IndianRupee className="h-4 w-4 shrink-0 text-primary" />
            </CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">
              {dashQuery.isLoading ? '...' : formatINR(data?.today_total_sales ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {data?.completed_bills ?? 0} completed bill(s) today
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between gap-2">
              <span>Food vs Liquor</span>
              <Utensils className="h-4 w-4 shrink-0 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">
              {formatINR(data?.food_sales ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <Wine className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            Bar: {formatINR(data?.liquor_sales ?? 0)}
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between gap-2">
              <span>Live Tables</span>
              <Grid2X2 className="h-4 w-4 shrink-0 text-primary" />
            </CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums">
              {data?.table_counts.occupied ?? 0} / {data?.table_counts.total ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {data?.table_counts.available ?? 0} available • {data?.table_counts.bill_pending ?? 0}{' '}
            bill pending
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between gap-2">
              <span>Pending Payments</span>
              <Wallet className="h-4 w-4 shrink-0 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-xl font-bold tabular-nums text-amber-600">
              {dashQuery.isLoading ? '...' : formatINR(data?.pending_payments ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Outstanding unpaid/partial bills
          </CardContent>
        </Card>
      </div>

      {/* Secondary Financial & Stock Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between gap-2">
              <span>Today&apos;s Expenses</span>
              <Wallet className="h-4 w-4 shrink-0 text-destructive" />
            </CardDescription>
            <CardTitle className="text-lg font-bold tabular-nums">
              {formatINR(data?.today_expenses ?? 0)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Recorded daily cash/UPI/card expenses
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between gap-2">
              <span>Est. Gross Profit (Today)</span>
              <TrendingUp className="h-4 w-4 shrink-0 text-success" />
            </CardDescription>
            <CardTitle className="text-lg font-bold tabular-nums text-success">
              {hasPermission('reports.view_financial')
                ? formatINR(data?.estimated_gross_profit ?? 0)
                : 'Restricted'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Sales minus configured item purchase costs
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between gap-2">
              <span>Low-Stock Alerts</span>
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-lg font-bold tabular-nums">
              {data?.low_stock_items.length ?? 0} Item(s)
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {data?.low_stock_items.length
              ? data.low_stock_items.map((i) => i.name).slice(0, 3).join(', ')
              : 'All tracked inventory above minimum stock'}
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Weekly Sales (Food vs Liquor)</CardTitle>
            <CardDescription>Last 7 days live invoice revenue (IST)</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data?.weekly_sales ?? []}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey="date" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Legend />
                <Bar dataKey="food" name="Food (₹)" stackId="a" fill="#0F2942" radius={[0, 0, 0, 0]} />
                <Bar dataKey="liquor" name="Liquor (₹)" stackId="a" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Food vs Liquor Today</CardTitle>
            <CardDescription>Today&apos;s category split</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={foodVsLiquorData}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey="name" fontSize={12} />
                <YAxis fontSize={12} />
                <Tooltip />
                <Legend />
                <Bar dataKey="Food" fill="#0F2942" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Liquor" fill="#D97706" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Today's Hourly Chart + Recent Orders & Bills */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Today&apos;s Hourly Sales</CardTitle>
            <CardDescription>24-hour revenue curve</CardDescription>
          </CardHeader>
          <CardContent className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data?.hourly_sales ?? []}>
                <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                <XAxis dataKey="hour" fontSize={10} interval={3} />
                <YAxis fontSize={11} />
                <Tooltip />
                <Area
                  type="monotone"
                  dataKey="sales"
                  name="Sales (₹)"
                  stroke="#0F2942"
                  fill="#0F2942"
                  fillOpacity={0.18}
                />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle>Recent Orders</CardTitle>
              <CardDescription>Latest live table &amp; counter orders</CardDescription>
            </div>
            {isOwner && (data?.recent_orders ?? []).length > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5 text-destructive border-destructive/40"
                onClick={() => {
                  setDashMsg(null);
                  setClearOpen(true);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </Button>
            )}
          </CardHeader>
          <CardContent className="max-h-64 space-y-2.5 overflow-y-auto">
            {dashMsg && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  dashMsg.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-destructive/10 text-destructive'
                }`}
              >
                {dashMsg.text}
              </div>
            )}
            {(data?.recent_orders ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No orders recorded yet.</p>
            ) : (
              data!.recent_orders.map((ord) => (
                <div
                  key={ord.id}
                  className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">
                      {ord.order_number}{' '}
                      {ord.table_number ? `• T-${ord.table_number}` : `• ${ord.order_type}`}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(ord.opened_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <p className="font-bold tabular-nums">{formatINR(ord.total_amount)}</p>
                      <Badge variant="outline" className="text-[10px] capitalize">
                        {ord.status.replace('_', ' ')}
                      </Badge>
                    </div>
                    {isOwner && (
                      <button
                        type="button"
                        title={`Delete order ${ord.order_number}`}
                        disabled={deleteRecentOrderMutation.isPending}
                        onClick={() => {
                          if (!window.confirm(`Delete order ${ord.order_number}?`)) return;
                          deleteRecentOrderMutation.mutate({
                            businessId: businessId!,
                            orderId: ord.id,
                          });
                        }}
                        className="rounded-lg p-1.5 text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Bills</CardTitle>
            <CardDescription>Latest issued invoices</CardDescription>
          </CardHeader>
          <CardContent className="max-h-64 space-y-2.5 overflow-y-auto">
            {(data?.recent_bills ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No invoices generated yet.
              </p>
            ) : (
              data!.recent_bills.map((bill) => (
                <div
                  key={bill.id}
                  className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{bill.invoice_number}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {bill.table_number_snapshot ? `Table ${bill.table_number_snapshot} • ` : ''}
                      {formatDateTime(bill.issued_at)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-bold tabular-nums">{formatINR(bill.total_amount)}</p>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {bill.status.replace('_', ' ')}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {businessId && (
        <ClearOrdersDialog
          open={clearOpen}
          onOpenChange={setClearOpen}
          businessId={businessId}
          onCleared={(msg) => {
            setDashMsg({ type: 'ok', text: msg });
            invalidateDashboardData();
          }}
        />
      )}
    </div>
  );
}
