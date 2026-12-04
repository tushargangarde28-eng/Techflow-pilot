import type { Invoice } from '@/types/pos';
import { formatDateTime, formatINR } from '@/lib/utils';

function centerLine(text: string, width: number): string {
  const clean = text.slice(0, width);
  const pad = Math.max(0, Math.floor((width - clean.length) / 2));
  return ' '.repeat(pad) + clean;
}

function twoCol(left: string, right: string, width: number): string {
  const maxLeft = Math.max(4, width - right.length - 1);
  const l = left.slice(0, maxLeft);
  const spaces = Math.max(1, width - l.length - right.length);
  return `${l}${' '.repeat(spaces)}${right}`;
}

export function buildThermalReceiptText(invoice: Invoice, paperWidthMm: 58 | 80 = 80): string {
  const width = paperWidthMm === 58 ? 32 : 48;
  const divider = '-'.repeat(width);
  const biz = invoice.business_snapshot ?? {};
  const lines: string[] = [];

  lines.push(centerLine((biz.name || 'HOTEL NEW ONKAR').toUpperCase(), width));
  if (biz.legal_name) lines.push(centerLine(biz.legal_name, width));
  if (biz.address_line) lines.push(centerLine(biz.address_line, width));
  lines.push(
    centerLine(
      `${biz.village_city || 'Nimgaon Gangarda'}, ${biz.district || 'Ahilyanagar'}`,
      width
    )
  );
  if (biz.phone) lines.push(centerLine(`Ph: ${biz.phone}`, width));
  if (biz.gstin) lines.push(centerLine(`GSTIN: ${biz.gstin}`, width));
  if (biz.fssai_license) lines.push(centerLine(`FSSAI: ${biz.fssai_license}`, width));
  if (biz.excise_license && invoice.bill_scope !== 'food') {
    lines.push(centerLine(`EXCISE: ${biz.excise_license}`, width));
  }

  lines.push(divider);
  lines.push(twoCol(`Bill: ${invoice.invoice_number}`, invoice.bill_scope.toUpperCase(), width));
  lines.push(`Date: ${formatDateTime(invoice.issued_at)}`);
  if (invoice.table_number_snapshot) {
    lines.push(`Table: ${invoice.table_number_snapshot}`);
  } else if (invoice.order?.order_type) {
    lines.push(`Order: ${invoice.order.order_number} (${invoice.order.order_type})`);
  }
  if (invoice.customer?.full_name) {
    lines.push(
      `Guest: ${invoice.customer.full_name}${invoice.customer.phone ? ` (${invoice.customer.phone})` : ''}`
    );
  }
  lines.push(divider);
  lines.push(twoCol('ITEM               QTY', 'AMOUNT', width));
  lines.push(divider);

  for (const item of invoice.invoice_items ?? []) {
    const qtyRate = `${item.quantity}x${Number(item.unit_price).toFixed(2)}`;
    const amt = Number(item.line_total).toFixed(2);
    lines.push(item.item_name_snapshot.slice(0, width));
    lines.push(twoCol(`  ${qtyRate}`, amt, width));
  }

  lines.push(divider);
  lines.push(twoCol('Subtotal', Number(invoice.subtotal).toFixed(2), width));
  if (Number(invoice.tax_amount) > 0) {
    const halfTax = (Number(invoice.tax_amount) / 2).toFixed(2);
    lines.push(twoCol('CGST', halfTax, width));
    lines.push(twoCol('SGST', halfTax, width));
  }
  if (Number(invoice.discount_amount) > 0) {
    lines.push(twoCol('Discount', `-${Number(invoice.discount_amount).toFixed(2)}`, width));
  }
  lines.push(divider);
  lines.push(twoCol('TOTAL PAYABLE', formatINR(invoice.total_amount), width));
  lines.push(twoCol('Paid', formatINR(invoice.paid_amount), width));
  if (Number(invoice.balance_amount) > 0) {
    lines.push(twoCol('Balance Due', formatINR(invoice.balance_amount), width));
  }
  lines.push(twoCol('Status', invoice.status.toUpperCase(), width));
  lines.push(divider);

  if (biz.footer_note) {
    lines.push(centerLine(biz.footer_note, width));
  }
  lines.push(centerLine('*** Thank You ***', width));
  return lines.join('\n');
}

export function buildPrintableInvoiceHtml(invoice: Invoice, paperWidthMm: 58 | 80): string {
  const receiptText = buildThermalReceiptText(invoice, paperWidthMm)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const cssWidth = paperWidthMm === 58 ? '58mm' : '80mm';

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Invoice ${invoice.invoice_number}</title>
  <style>
    @page { margin: 4mm; size: ${cssWidth} auto; }
    body {
      font-family: 'Courier New', Courier, monospace;
      font-size: ${paperWidthMm === 58 ? '11px' : '12px'};
      line-height: 1.35;
      width: ${cssWidth};
      margin: 0 auto;
      color: #000;
    }
    pre {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
    }
  </style>
</head>
<body>
  <pre>${receiptText}</pre>
</body>
</html>`;
}
