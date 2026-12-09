import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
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
  BarChart3,
  FileSpreadsheet,
  FileText,
  Lock,
  Package,
  ReceiptText,
  TrendingUp,
} from 'lucide-react';
import { useAuthStore } from '@/stores/authStore';
import { fetchComprehensiveReport } from '@/services/reportService';
import { exportReportToExcel, exportReportToPdf } from '@/utils/reportExporter';
import { cn, formatINR } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type ReportTab = 'sales' | 'billing' | 'stock' | 'profit';

function todayIST(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function addDays(dateStr: string, delta: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function ReportsPage() {
  const { context, hasPermission } = useAuthStore();
  const businessId = context?.business?.id;
  const businessName = context?.business?.name ?? 'Techflow Pilot Business';
  const canFinancial = hasPermission('reports.view_financial');

  const today = todayIST();
  const [fromDate, setFromDate] = useState(addDays(today, -6));
  const [toDate, setToDate] = useState(today);
  const [tab, setTab] = useState<ReportTab>('sales');
  const [exporting, setExporting] = useState<'pdf' | 'xlsx' | null>(null);

  const reportQuery = useQuery({
    queryKey: ['reports', businessId, fromDate, toDate],
    queryFn: () =>
      fetchComprehensiveReport({
        businessId: businessId!,
        fromDate,
        toDate,
      }),
    enabled: Boolean(businessId),
  });

  const r = reportQuery.data;

  const handleExportPdf = async () => {
    if (!r) return;
    try {
      setExporting('pdf');
      await exportReportToPdf(r, businessName);
    } finally {
      setExporting(null);
    }
  };

  const handleExportExcel = async () => {
    if (!r) return;
    try {
      setExporting('xlsx');
      await exportReportToExcel(r, businessName);
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Exports */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-xl font-bold tracking-tight">Reports &amp; Analytics</h2>
          <p className="text-sm text-muted-foreground">
            Server-computed sales, billing, stock, and estimated profit reports.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!r || exporting !== null}
            onClick={handleExportExcel}
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
            {exporting === 'xlsx' ? 'Exporting...' : 'Export Excel'}
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!r || exporting !== null}
            onClick={handleExportPdf}
          >
            <FileText className="h-4 w-4" />
            {exporting === 'pdf' ? 'Exporting...' : 'Export PDF'}
          </Button>
        </div>
      </div>

      {/* Date Presets & Custom Range */}
      <Card>
        <CardContent className="flex flex-col justify-between gap-3 p-4 lg:flex-row lg:items-center">
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={fromDate === today && toDate === today ? 'default' : 'outline'}
              onClick={() => {
                setFromDate(today);
                setToDate(today);
              }}
            >
              Today (Daily)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={fromDate === addDays(today, -6) && toDate === today ? 'default' : 'outline'}
              onClick={() => {
                setFromDate(addDays(today, -6));
                setToDate(today);
              }}
            >
              Last 7 Days (Weekly)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={
                fromDate === `${today.slice(0, 7)}-01` && toDate === today ? 'default' : 'outline'
              }
              onClick={() => {
                setFromDate(`${today.slice(0, 7)}-01`);
                setToDate(today);
              }}
            >
              This Month
            </Button>
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:flex sm:flex-wrap">
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-9 min-w-0 text-xs sm:w-auto"
            />
            <span className="text-center text-xs text-muted-foreground">to</span>
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-9 min-w-0 text-xs sm:w-auto"
            />
          </div>
        </CardContent>
      </Card>

      {/* Report Tabs */}
      <div className="flex gap-2 overflow-x-auto no-scrollbar border-b pb-3">
        {(
          [
            { id: 'sales', label: 'Sales Reports', icon: BarChart3 },
            { id: 'billing', label: 'Billing & Payments', icon: ReceiptText },
            { id: 'stock', label: 'Stock Reports', icon: Package },
            { id: 'profit', label: 'Profit & Costs', icon: TrendingUp },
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

      {reportQuery.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl border bg-card" />
          ))}
        </div>
      ) : reportQuery.isError || !r ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          Failed to generate report. Verify migration `202612040009` is applied.
        </div>
      ) : (
        <>
          {/* TAB 1: SALES */}
          {tab === 'sales' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Net Billed Sales</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums">
                      {formatINR(r.sales_summary.net_billed_sales)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground tabular-nums">
                    Excl. Tax: {formatINR(r.sales_summary.subtotal_excl_tax)} • Tax:{' '}
                    {formatINR(r.sales_summary.total_tax)}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Food Sales</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums">
                      {formatINR(r.sales_summary.food_sales)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground tabular-nums">
                    Tax: {formatINR(r.sales_summary.food_tax)}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Liquor / Bar Sales</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums text-amber-600">
                      {formatINR(r.sales_summary.liquor_sales)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground tabular-nums">
                    Tax: {formatINR(r.sales_summary.liquor_tax)}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Order Type Split</CardDescription>
                    <CardTitle className="text-sm font-bold tabular-nums">
                      Dine-In: {formatINR(r.order_type_split.dine_in)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground tabular-nums">
                    Takeaway: {formatINR(r.order_type_split.takeaway)} • Parcel:{' '}
                    {formatINR(r.order_type_split.parcel)}
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Daily Food vs Liquor Trend</CardTitle>
                  <CardDescription>
                    {r.from_date} to {r.to_date} (Cancelled/Refunded bills excluded)
                  </CardDescription>
                </CardHeader>
                <CardContent className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={r.daily_series}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                      <XAxis dataKey="label" fontSize={12} />
                      <YAxis fontSize={12} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="food" name="Food (₹)" stackId="a" fill="#0F2942" />
                      <Bar
                        dataKey="liquor"
                        name="Liquor (₹)"
                        stackId="a"
                        fill="#D97706"
                        radius={[4, 4, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>
            </div>
          )}

          {/* TAB 2: BILLING & PAYMENTS */}
          {tab === 'billing' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Bills Summary</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums">
                      {r.billing_summary.completed_bills} / {r.billing_summary.total_bills}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    Completed vs total issued
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Pending Balance</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums text-amber-600">
                      {formatINR(r.billing_summary.pending_balance)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {r.billing_summary.pending_bills} unpaid/partial bill(s)
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Cancelled Bills</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums">
                      {r.billing_summary.cancelled_bills}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground tabular-nums">
                    Value: {formatINR(r.billing_summary.cancelled_amount)}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Refunds</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums text-destructive">
                      {formatINR(r.payment_methods.refunds_out)}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-xs text-muted-foreground">
                    {r.billing_summary.refunded_bills} refunded bill(s)
                  </CardContent>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Payment Method Breakdown</CardTitle>
                  <CardDescription>Actual recorded payment receipts in period</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(
                    [
                      { label: 'Cash', val: r.payment_methods.cash },
                      { label: 'UPI', val: r.payment_methods.upi },
                      { label: 'Card', val: r.payment_methods.card },
                      { label: 'Other', val: r.payment_methods.other },
                    ] as const
                  ).map((pm) => (
                    <div key={pm.label} className="rounded-xl border p-4">
                      <p className="text-xs text-muted-foreground">{pm.label}</p>
                      <p className="mt-1 text-lg font-bold tabular-nums">{formatINR(pm.val)}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}

          {/* TAB 3: STOCK */}
          {tab === 'stock' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Tracked Items</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums">
                      {r.stock_summary.total_items}
                    </CardTitle>
                  </CardHeader>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Low Stock Alerts</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums text-amber-600">
                      {r.stock_summary.low_stock_count}
                    </CardTitle>
                  </CardHeader>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Est. Stock Value</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums">
                      {formatINR(r.stock_summary.estimated_stock_value)}
                    </CardTitle>
                  </CardHeader>
                </Card>
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Period Purchases</CardDescription>
                    <CardTitle className="text-xl font-bold tabular-nums">
                      {formatINR(r.stock_summary.period_purchases_total)}
                    </CardTitle>
                  </CardHeader>
                </Card>
              </div>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Stock Usage &amp; Movement Summary</CardTitle>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs text-muted-foreground whitespace-nowrap">
                        <th className="py-2 pr-3">Item</th>
                        <th className="py-2 pr-3">Type</th>
                        <th className="py-2 pr-3 text-right">Current</th>
                        <th className="py-2 pr-3 text-right">Purchased</th>
                        <th className="py-2 pr-3 text-right">Sale Usage</th>
                        <th className="py-2 text-right">Adj/Wastage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {r.stock_usage.map((s) => (
                        <tr key={s.item_id}>
                          <td className="py-2.5 pr-3 font-medium">
                            {s.name}{' '}
                            {s.current_stock <= s.minimum_stock && (
                              <Badge variant="warning" className="ml-1 text-[10px]">
                                Low
                              </Badge>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 capitalize text-xs text-muted-foreground">
                            {s.category_type}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            {s.current_stock} {s.unit}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums text-success">
                            +{s.purchased_qty}
                          </td>
                          <td className="py-2.5 pr-3 text-right tabular-nums">
                            -{s.sold_deducted_qty}
                          </td>
                          <td className="py-2.5 text-right tabular-nums">{s.adjusted_qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>
            </div>
          )}

          {/* TAB 4: PROFIT (Strictly transparent accounting distinction) */}
          {tab === 'profit' && (
            <>
              {!canFinancial || !r.profit_summary ? (
                <Card>
                  <CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground">
                    <Lock className="h-5 w-5 text-destructive" />
                    <span>
                      Detailed Profit &amp; Margin reports require the{' '}
                      <code className="font-mono text-xs">reports.view_financial</code> permission
                      (Owner access).
                    </span>
                  </CardContent>
                </Card>
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">
                      Sales, Cost &amp; Estimated Operating Result
                    </CardTitle>
                    <CardDescription>
                      Taxes collected and discounts are separated from product revenue. Operating result is an estimate based on configured item costs and recorded expenses (excluding unconfigured item costs or unrecorded overheads).
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2.5 text-sm">
                    {[
                      {
                        label: 'Net Sales (Excluding Tax, After Discounts)',
                        val: r.profit_summary.net_sales_excl_tax,
                      },
                      {
                        label: 'Tax Collected (CGST + SGST liability)',
                        val: r.profit_summary.tax_collected,
                      },
                      {
                        label: 'Discounts Given',
                        val: -r.profit_summary.discounts_given,
                      },
                      {
                        label: 'Configured Cost of Goods Sold (COGS)',
                        val: -r.profit_summary.configured_cogs,
                      },
                      {
                        label: 'Estimated Gross Profit (Net Excl. Tax Sales − Configured COGS)',
                        val: r.profit_summary.estimated_gross_profit,
                        bold: true,
                      },
                      {
                        label: 'Recorded Operating Expenses (Period)',
                        val: -r.profit_summary.recorded_expenses,
                      },
                      {
                        label: 'Estimated Operating Result (Est. Gross Profit − Recorded Expenses)',
                        val: r.profit_summary.estimated_operating_result,
                        bold: true,
                        highlight: true,
                      },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className={cn(
                          'flex items-center justify-between gap-3 rounded-xl border px-4 py-3 tabular-nums',
                          row.highlight && 'border-primary bg-primary/5'
                        )}
                      >
                        <span className={cn('min-w-0', row.bold ? 'font-semibold' : 'text-muted-foreground')}>
                          {row.label}
                        </span>
                        <span
                          className={cn(
                            'shrink-0 font-bold',
                            row.val < 0 ? 'text-destructive' : row.bold ? 'text-primary' : ''
                          )}
                        >
                          {formatINR(row.val)}
                        </span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
