import type { Invoice, InvoiceTemplateConfig } from '@/types/pos';
import { formatDateTime, formatINR } from '@/lib/utils';

export const DEFAULT_INVOICE_TEMPLATE: Required<InvoiceTemplateConfig> = {
  header_title: '',
  custom_header_note: '',
  show_logo: false,
  show_legal_name: true,
  show_address: true,
  show_city_line: true,
  show_phone: true,
  show_gstin: true,
  show_fssai: true,
  show_excise: true,
  show_table_or_order: true,
  show_customer_details: true,
  show_item_rate_breakdown: true,
  show_tax_breakdown: true,
  tax_label_mode: 'cgst_sgst',
  show_discount_line: true,
  show_payment_status: true,
  show_footer_note: true,
  thank_you_text: '*** Thank You ***',
  show_powered_by: false,
};

export function resolveInvoiceTemplate(
  raw?: InvoiceTemplateConfig | null
): Required<InvoiceTemplateConfig> {
  return {
    ...DEFAULT_INVOICE_TEMPLATE,
    ...(raw ?? {}),
    header_title: (raw?.header_title ?? DEFAULT_INVOICE_TEMPLATE.header_title).trim(),
    custom_header_note: (
      raw?.custom_header_note ?? DEFAULT_INVOICE_TEMPLATE.custom_header_note
    ).trim(),
    thank_you_text:
      (raw?.thank_you_text ?? DEFAULT_INVOICE_TEMPLATE.thank_you_text).trim() ||
      DEFAULT_INVOICE_TEMPLATE.thank_you_text,
    tax_label_mode: raw?.tax_label_mode === 'gst_single' ? 'gst_single' : 'cgst_sgst',
  };
}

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
  const tpl = resolveInvoiceTemplate(biz.invoice_template);
  const lines: string[] = [];

  if (tpl.header_title) {
    lines.push(centerLine(tpl.header_title.toUpperCase(), width));
  }
  lines.push(centerLine((biz.name || 'TECHFLOW PILOT POS').toUpperCase(), width));
  if (tpl.show_legal_name && biz.legal_name) {
    lines.push(centerLine(biz.legal_name, width));
  }
  if (tpl.custom_header_note) {
    lines.push(centerLine(tpl.custom_header_note, width));
  }
  if (tpl.show_address && biz.address_line) {
    lines.push(centerLine(biz.address_line, width));
  }
  const cityLine = [biz.village_city, biz.district].filter(Boolean).join(', ');
  if (tpl.show_city_line && cityLine) {
    lines.push(centerLine(cityLine, width));
  }
  if (tpl.show_phone && biz.phone) {
    lines.push(centerLine(`Ph: ${biz.phone}`, width));
  }
  if (tpl.show_gstin && biz.gstin) {
    lines.push(centerLine(`GSTIN: ${biz.gstin}`, width));
  }
  if (tpl.show_fssai && biz.fssai_license) {
    lines.push(centerLine(`FSSAI: ${biz.fssai_license}`, width));
  }
  if (tpl.show_excise && biz.excise_license && invoice.bill_scope !== 'food') {
    lines.push(centerLine(`EXCISE: ${biz.excise_license}`, width));
  }

  lines.push(divider);
  lines.push(twoCol(`Bill: ${invoice.invoice_number}`, invoice.bill_scope.toUpperCase(), width));
  lines.push(`Date: ${formatDateTime(invoice.issued_at)}`);
  if (tpl.show_table_or_order) {
    if (invoice.table_number_snapshot) {
      lines.push(`Table: ${invoice.table_number_snapshot}`);
    } else if (invoice.order?.order_type) {
      lines.push(`Order: ${invoice.order.order_number} (${invoice.order.order_type})`);
    }
  }
  if (tpl.show_customer_details && invoice.customer?.full_name) {
    lines.push(
      `Guest: ${invoice.customer.full_name}${invoice.customer.phone ? ` (${invoice.customer.phone})` : ''}`
    );
  }
  lines.push(divider);
  lines.push(twoCol('ITEM               QTY', 'AMOUNT', width));
  lines.push(divider);

  for (const item of invoice.invoice_items ?? []) {
    const amt = Number(item.line_total).toFixed(2);
    if (tpl.show_item_rate_breakdown) {
      const qtyRate = `${item.quantity}x${Number(item.unit_price).toFixed(2)}`;
      lines.push(item.item_name_snapshot.slice(0, width));
      lines.push(twoCol(`  ${qtyRate}`, amt, width));
    } else {
      lines.push(twoCol(`${item.quantity}x ${item.item_name_snapshot}`, amt, width));
    }
  }

  lines.push(divider);
  lines.push(twoCol('Subtotal', Number(invoice.subtotal).toFixed(2), width));
  if (tpl.show_tax_breakdown && Number(invoice.tax_amount) > 0) {
    if (tpl.tax_label_mode === 'gst_single') {
      lines.push(twoCol('GST', Number(invoice.tax_amount).toFixed(2), width));
    } else {
      const halfTax = (Number(invoice.tax_amount) / 2).toFixed(2);
      lines.push(twoCol('CGST', halfTax, width));
      lines.push(twoCol('SGST', halfTax, width));
    }
  }
  if (tpl.show_discount_line && Number(invoice.discount_amount) > 0) {
    lines.push(twoCol('Discount', `-${Number(invoice.discount_amount).toFixed(2)}`, width));
  }
  lines.push(divider);
  lines.push(twoCol('TOTAL PAYABLE', formatINR(invoice.total_amount), width));
  if (tpl.show_payment_status) {
    lines.push(twoCol('Paid', formatINR(invoice.paid_amount), width));
    if (Number(invoice.balance_amount) > 0) {
      lines.push(twoCol('Balance Due', formatINR(invoice.balance_amount), width));
    }
    lines.push(twoCol('Status', invoice.status.toUpperCase(), width));
  }
  lines.push(divider);

  if (tpl.show_footer_note && biz.footer_note) {
    lines.push(centerLine(biz.footer_note, width));
  }
  lines.push(centerLine(tpl.thank_you_text, width));
  if (tpl.show_powered_by) {
    lines.push(centerLine('Powered by Techflow Pilot POS', width));
  }
  return lines.join('\n');
}

export function buildPrintableInvoiceHtml(invoice: Invoice, paperWidthMm: 58 | 80): string {
  const biz = invoice.business_snapshot ?? {};
  const tpl = resolveInvoiceTemplate(biz.invoice_template);
  const receiptText = buildThermalReceiptText(invoice, paperWidthMm)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const cssWidth = paperWidthMm === 58 ? '58mm' : '80mm';
  const safeLogoUrl =
    tpl.show_logo && biz.logo_url && /^https?:\/\//i.test(biz.logo_url)
      ? biz.logo_url.replace(/"/g, '&quot;')
      : null;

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
    .logo {
      display: block;
      max-height: 44px;
      max-width: 120px;
      margin: 0 auto 6px;
      object-fit: contain;
    }
    pre {
      margin: 0;
      white-space: pre-wrap;
      word-break: break-word;
    }
  </style>
</head>
<body>
  ${safeLogoUrl ? `<img class="logo" src="${safeLogoUrl}" alt="Logo" />` : ''}
  <pre>${receiptText}</pre>
</body>
</html>`;
}
