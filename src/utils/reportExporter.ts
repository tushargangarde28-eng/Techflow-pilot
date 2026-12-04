import type { ComprehensiveReport } from '@/types/pos';

function num(val: number | null | undefined): string {
  return Number(val ?? 0).toFixed(2);
}

export async function exportReportToExcel(
  report: ComprehensiveReport,
  businessName: string
): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const summaryRows: Array<[string, string | number]> = [
    ['Business', businessName],
    ['Period From', report.from_date],
    ['Period To', report.to_date],
    ['', ''],
    ['SALES SUMMARY (INR)', ''],
    ['Gross Sales (Incl. Tax, Before Discount)', Number(num(report.sales_summary.gross_sales_incl_tax))],
    ['Subtotal (Excl. Tax)', Number(num(report.sales_summary.subtotal_excl_tax))],
    ['Discounts Given', Number(num(report.sales_summary.total_discounts))],
    ['Tax Collected (CGST+SGST)', Number(num(report.sales_summary.total_tax))],
    ['Net Billed Sales', Number(num(report.sales_summary.net_billed_sales))],
    ['Food Sales', Number(num(report.sales_summary.food_sales))],
    ['Liquor / Bar Sales', Number(num(report.sales_summary.liquor_sales))],
    ['Dine-in Sales', Number(num(report.order_type_split.dine_in))],
    ['Takeaway Sales', Number(num(report.order_type_split.takeaway))],
    ['Parcel Sales', Number(num(report.order_type_split.parcel))],
    ['', ''],
    ['BILLING & COLLECTIONS (INR)', ''],
    ['Total Bills', report.billing_summary.total_bills],
    ['Completed Bills', report.billing_summary.completed_bills],
    ['Pending Bills', report.billing_summary.pending_bills],
    ['Pending Balance', Number(num(report.billing_summary.pending_balance))],
    ['Cancelled Bills', report.billing_summary.cancelled_bills],
    ['Refunded Amount', Number(num(report.billing_summary.refunded_amount))],
    ['Cash Collected', Number(num(report.payment_methods.cash))],
    ['UPI Collected', Number(num(report.payment_methods.upi))],
    ['Card Collected', Number(num(report.payment_methods.card))],
    ['Other Collected', Number(num(report.payment_methods.other))],
  ];

  if (report.profit_summary) {
    summaryRows.push(
      ['', ''],
      ['ESTIMATED PROFIT SUMMARY (INR)', ''],
      ['Net Sales (Excl. Tax)', Number(num(report.profit_summary.net_sales_excl_tax))],
      ['Configured Cost of Goods (COGS)', Number(num(report.profit_summary.configured_cogs))],
      ['Estimated Gross Profit', Number(num(report.profit_summary.estimated_gross_profit))],
      ['Recorded Operating Expenses', Number(num(report.profit_summary.recorded_expenses))],
      ['Estimated Operating Result', Number(num(report.profit_summary.estimated_operating_result))]
    );
  }

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  const wsDaily = XLSX.utils.json_to_sheet(
    report.daily_series.map((d) => ({
      Date: d.date,
      Bills: d.bills,
      'Food Sales (INR)': Number(num(d.food)),
      'Liquor Sales (INR)': Number(num(d.liquor)),
      'Total Sales (INR)': Number(num(d.total)),
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily Sales');

  const wsStock = XLSX.utils.json_to_sheet(
    report.stock_usage.map((s) => ({
      Item: s.name,
      Category: s.category_type,
      Unit: s.unit,
      'Current Stock': s.current_stock,
      'Minimum Level': s.minimum_stock,
      'Purchased Qty': s.purchased_qty,
      'Sold Deducted Qty': s.sold_deducted_qty,
      'Manual / Wastage Adj': s.adjusted_qty,
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsStock, 'Stock Report');

  XLSX.writeFile(wb, `Hotel-New-Onkar-Report-${report.from_date}-to-${report.to_date}.xlsx`);
}

export async function exportReportToPdf(
  report: ComprehensiveReport,
  businessName: string
): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const { default: autoTable } = await import('jspdf-autotable');

  const doc = new jsPDF();
  doc.setFontSize(15);
  doc.text(`${businessName} — Business Report`, 14, 16);
  doc.setFontSize(10);
  doc.text(`Period: ${report.from_date} to ${report.to_date}`, 14, 23);

  autoTable(doc, {
    startY: 28,
    head: [['Metric', 'Value (INR / Count)']],
    body: [
      ['Net Billed Sales', `Rs. ${num(report.sales_summary.net_billed_sales)}`],
      ['Food Sales', `Rs. ${num(report.sales_summary.food_sales)}`],
      ['Liquor / Bar Sales', `Rs. ${num(report.sales_summary.liquor_sales)}`],
      ['Tax Collected (CGST+SGST)', `Rs. ${num(report.sales_summary.total_tax)}`],
      ['Discounts Given', `Rs. ${num(report.sales_summary.total_discounts)}`],
      ['Dine-in / Takeaway / Parcel', `Rs. ${num(report.order_type_split.dine_in)} / Rs. ${num(report.order_type_split.takeaway)} / Rs. ${num(report.order_type_split.parcel)}`],
      ['Completed Bills / Total Bills', `${report.billing_summary.completed_bills} / ${report.billing_summary.total_bills}`],
      ['Pending Payments', `Rs. ${num(report.billing_summary.pending_balance)}`],
      ['Collections (Cash / UPI / Card)', `Rs. ${num(report.payment_methods.cash)} / Rs. ${num(report.payment_methods.upi)} / Rs. ${num(report.payment_methods.card)}`],
      ...(report.profit_summary
        ? [
            ['Configured COGS', `Rs. ${num(report.profit_summary.configured_cogs)}`],
            ['Est. Gross Profit', `Rs. ${num(report.profit_summary.estimated_gross_profit)}`],
            ['Recorded Expenses', `Rs. ${num(report.profit_summary.recorded_expenses)}`],
            ['Est. Operating Result', `Rs. ${num(report.profit_summary.estimated_operating_result)}`],
          ]
        : []),
    ],
  });

  autoTable(doc, {
    head: [['Date', 'Bills', 'Food (Rs.)', 'Liquor (Rs.)', 'Total (Rs.)']],
    body: report.daily_series.map((d) => [
      d.date,
      String(d.bills),
      num(d.food),
      num(d.liquor),
      num(d.total),
    ]),
  });

  doc.save(`Hotel-New-Onkar-Report-${report.from_date}-to-${report.to_date}.pdf`);
}
