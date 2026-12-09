import QRCode from 'qrcode';
import type { BillScope, Invoice, InvoiceTemplateConfig, OrderType } from '@/types/pos';
import { formatDateTime } from '@/lib/utils';

export const DEFAULT_INVOICE_TEMPLATE: Required<InvoiceTemplateConfig> = {
  header_title: 'TAX INVOICE',
  custom_header_note: '',
  show_logo: false,
  show_legal_name: false,
  show_address: true,
  show_city_line: true,
  show_phone: true,
  show_gstin: true,
  show_fssai: true,
  show_excise: true,
  show_table_or_order: true,
  show_waiter: true,
  show_covers: true,
  show_customer_details: true,
  show_category_headers: true,
  show_item_notes: true,
  show_item_rate_breakdown: true,
  show_tax_breakdown: true,
  show_service_charge: true,
  tax_label_mode: 'cgst_sgst',
  show_discount_line: true,
  show_payment_status: true,
  show_qr_code: true,
  show_footer_note: true,
  thank_you_text: 'THANK YOU! VISIT AGAIN!',
  show_powered_by: false,
};

export function resolveInvoiceTemplate(
  raw?: InvoiceTemplateConfig | null
): Required<InvoiceTemplateConfig> {
  const merged = {
    ...DEFAULT_INVOICE_TEMPLATE,
    ...(raw ?? {}),
  };

  const rawTitle = (raw?.header_title ?? '').trim();
  const rawThankYou = (raw?.thank_you_text ?? '').trim();

  return {
    ...merged,
    header_title: raw?.header_title === undefined ? DEFAULT_INVOICE_TEMPLATE.header_title : rawTitle,
    custom_header_note: (raw?.custom_header_note ?? '').trim(),
    thank_you_text: rawThankYou || DEFAULT_INVOICE_TEMPLATE.thank_you_text,
    tax_label_mode: raw?.tax_label_mode === 'gst_single' ? 'gst_single' : 'cgst_sgst',
  };
}

export function formatBillCountNumber(invoiceNumber: string): string {
  const trimmed = (invoiceNumber ?? '').trim();
  if (!trimmed) return '';
  const dashMatch = trimmed.match(/^(?:.*-)(\d+)$/);
  if (dashMatch) {
    const num = parseInt(dashMatch[1], 10);
    return Number.isFinite(num) ? String(num) : dashMatch[1];
  }
  if (/^\d+$/.test(trimmed)) {
    const num = parseInt(trimmed, 10);
    return Number.isFinite(num) ? String(num) : trimmed;
  }
  return trimmed;
}

export function formatReceiptQty(qty: number): string {
  const num = Number(qty ?? 0);
  if (!Number.isFinite(num)) return '0';
  if (Number.isInteger(num)) return String(num);
  return num.toFixed(3).replace(/\.?0+$/, '');
}

export function formatReceiptRate(rate: number): string {
  const num = Number(rate ?? 0);
  if (!Number.isFinite(num)) return '0';
  if (Math.abs(num - Math.round(num)) < 0.005) return String(Math.round(num));
  return num.toFixed(2);
}

export function formatReceiptAmount(amount: number): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '0.00';
  return num.toFixed(2);
}

export function formatHeroTotal(amount: number, symbol: '₹' | 'Rs.' = '₹'): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return `${symbol}0`;
  const rounded = Math.round(num * 100) / 100;
  const formatted =
    Math.abs(rounded - Math.round(rounded)) < 0.005
      ? String(Math.round(rounded))
      : rounded.toFixed(2);
  return symbol === 'Rs.' ? `Rs. ${formatted}` : `₹${formatted}`;
}

export function formatMoneyRupee(amount: number, symbol: '₹' | 'Rs.' = '₹'): string {
  const fixed = formatReceiptAmount(amount);
  return symbol === 'Rs.' ? `Rs. ${fixed}` : `₹${fixed}`;
}

export function formatBillDateParts(isoString: string): { date: string; time: string } {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) {
    return { date: formatDateTime(isoString), time: '' };
  }
  const date = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return { date, time };
}

export function formatOrderTypeLabel(orderType?: OrderType | string | null): string {
  if (orderType === 'takeaway') return 'Takeaway';
  if (orderType === 'parcel') return 'Delivery';
  if (orderType === 'delivery') return 'Delivery';
  return 'Dine-In';
}

export function buildUpiPaymentUri(invoice: Invoice): string | null {
  const biz = invoice.business_snapshot ?? {};
  const upiId = (biz.upi_id ?? '').trim();
  if (!upiId) return null;

  const payee = (biz.upi_payee_name ?? biz.name ?? 'Restaurant POS').trim() || 'Restaurant POS';
  const amount =
    Number(invoice.balance_amount) > 0
      ? Number(invoice.balance_amount)
      : Number(invoice.total_amount);

  const params = new URLSearchParams({
    pa: upiId,
    pn: payee,
    tn: `Bill ${invoice.invoice_number}`,
    cu: 'INR',
  });
  if (Number.isFinite(amount) && amount > 0) {
    params.set('am', amount.toFixed(2));
  }
  return `upi://pay?${params.toString()}`;
}

export async function generateUpiQrDataUrl(
  invoice: Invoice,
  sizePx = 160
): Promise<string | null> {
  const biz = invoice.business_snapshot ?? {};
  const tpl = resolveInvoiceTemplate(biz.invoice_template);
  if (!tpl.show_qr_code) return null;

  const upiUri = buildUpiPaymentUri(invoice);
  if (upiUri) {
    return QRCode.toDataURL(upiUri, {
      width: sizePx,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    });
  }

  if (biz.upi_qr_url && /^https?:\/\//i.test(biz.upi_qr_url)) {
    return biz.upi_qr_url;
  }

  return null;
}

export interface ReceiptSectionGroup {
  title: string;
  items: Array<{
    id: string;
    name: string;
    qtyText: string;
    rateText: string;
    amountText: string;
    notes: string | null;
  }>;
}

export interface ReceiptDisplayModel {
  headerTitle: string;
  restaurantName: string;
  legalName: string | null;
  tagline: string | null;
  addressLines: string[];
  mobileLine: string | null;
  gstinLine: string | null;
  fssaiLine: string | null;
  exciseLine: string | null;
  logoUrl: string | null;
  isReprint: boolean;
  isCancelled: boolean;
  billNo: string;
  billScopeLabel: string;
  dateText: string;
  timeText: string;
  tableText: string | null;
  coversText: string | null;
  waiterText: string | null;
  orderTypeText: string;
  orderNumberText: string | null;
  customerText: string | null;
  sections: ReceiptSectionGroup[];
  pricesIncludeTax: boolean;
  subtotal: number;
  discountAmount: number;
  discountReason: string | null;
  taxAmount: number;
  taxLabelMode: 'cgst_sgst' | 'gst_single';
  serviceChargeAmount: number;
  totalAmount: number;
  paidAmount: number;
  balanceAmount: number;
  paymentStatus: string;
  paymentDetails: string[];
  showTaxBreakdown: boolean;
  showDiscountLine: boolean;
  showServiceCharge: boolean;
  showPaymentStatus: boolean;
  showQrCode: boolean;
  upiId: string | null;
  customQrUrl: string | null;
  upiUri: string | null;
  thankYouText: string;
  footerNote: string | null;
  showPoweredBy: boolean;
}

export function buildReceiptDisplayModel(
  invoice: Invoice,
  options?: { isReprint?: boolean; hideWaiter?: boolean; ownerName?: string | null }
): ReceiptDisplayModel {
  const biz = invoice.business_snapshot ?? {};
  const tpl = resolveInvoiceTemplate(biz.invoice_template);
  const { date, time } = formatBillDateParts(invoice.issued_at);

  const addressLines: string[] = [];
  if (tpl.show_address && biz.address_line) {
    addressLines.push(biz.address_line.trim());
  }
  const cityParts = [biz.village_city, biz.district, biz.state].filter(Boolean);
  let cityLine = cityParts.join(', ');
  if (biz.pincode) {
    cityLine = cityLine ? `${cityLine} - ${biz.pincode}` : biz.pincode;
  }
  if (tpl.show_city_line && cityLine) {
    addressLines.push(cityLine);
  }

  const orderType = invoice.order_type_snapshot ?? invoice.order?.order_type ?? 'dine_in';
  const orderTypeText = formatOrderTypeLabel(orderType);

  const rawCovers =
    invoice.covers_snapshot ??
    invoice.order?.covers ??
    (orderType === 'dine_in' && invoice.table_number_snapshot ? 1 : null);

  const rawWaiter = invoice.waiter_name_snapshot || invoice.order?.waiter?.full_name || null;
  const ownerNameNormalized = (options?.ownerName ?? biz.owner_name ?? '').trim().toLowerCase();
  const waiterMatchesOwner =
    Boolean(rawWaiter) &&
    Boolean(ownerNameNormalized) &&
    rawWaiter!.trim().toLowerCase() === ownerNameNormalized;
  const shouldHideWaiter =
    Boolean(options?.hideWaiter) || Boolean(invoice.hide_waiter) || waiterMatchesOwner;

  const isReprint = Boolean(
    options?.isReprint !== undefined ? options.isReprint : (invoice.print_count ?? 0) > 0
  );

  // Group items cleanly by category / section while preserving exact POS order
  const items = invoice.invoice_items ?? [];
  const sectionMap = new Map<string, ReceiptSectionGroup>();
  const pricesIncludeTax = Boolean(biz.prices_include_tax);

  for (const item of items) {
    const scopeTitle =
      item.billing_category === 'liquor' ? 'LIQUOR / BAR' : 'FOOD';
    const sectionKey = tpl.show_category_headers ? scopeTitle : 'ITEMS';
    const group = sectionMap.get(sectionKey) ?? { title: sectionKey, items: [] };

    const displayAmount = pricesIncludeTax ? item.line_total : item.line_subtotal;
    group.items.push({
      id: item.id,
      name: item.item_name_snapshot,
      qtyText: formatReceiptQty(item.quantity),
      rateText: formatReceiptRate(item.unit_price),
      amountText: formatReceiptAmount(displayAmount),
      notes: tpl.show_item_notes && item.notes_snapshot ? item.notes_snapshot.trim() : null,
    });
    sectionMap.set(sectionKey, group);
  }

  const paymentDetails: string[] = [];
  for (const alloc of invoice.payment_allocations ?? []) {
    if (!alloc.payment || alloc.payment.is_refund) continue;
    const methodLabel = alloc.payment.payment_method.toUpperCase();
    const refPart = alloc.payment.reference_number ? ` (${alloc.payment.reference_number})` : '';
    paymentDetails.push(`${methodLabel}: ${formatMoneyRupee(alloc.allocated_amount)}${refPart}`);
  }

  const safeLogoUrl =
    tpl.show_logo && biz.logo_url && /^https?:\/\//i.test(biz.logo_url) ? biz.logo_url : null;
  const safeCustomQrUrl =
    tpl.show_qr_code && biz.upi_qr_url && /^https?:\/\//i.test(biz.upi_qr_url)
      ? biz.upi_qr_url
      : null;

  const customerText =
    tpl.show_customer_details && invoice.customer?.full_name
      ? `${invoice.customer.full_name}${invoice.customer.phone ? ` (${invoice.customer.phone})` : ''}`
      : null;

  return {
    headerTitle: tpl.header_title,
    restaurantName: (biz.name || 'RESTAURANT POS').toUpperCase(),
    legalName:
      tpl.show_legal_name && biz.legal_name && biz.legal_name !== biz.name ? biz.legal_name : null,
    tagline: tpl.custom_header_note || null,
    addressLines,
    mobileLine: tpl.show_phone && biz.phone ? `Mobile: ${biz.phone}` : null,
    gstinLine: tpl.show_gstin && biz.gstin ? `GSTIN: ${biz.gstin}` : null,
    fssaiLine: tpl.show_fssai && biz.fssai_license ? `FSSAI: ${biz.fssai_license}` : null,
    exciseLine:
      tpl.show_excise && biz.excise_license && invoice.bill_scope !== 'food'
        ? `EXCISE: ${biz.excise_license}`
        : null,
    logoUrl: safeLogoUrl,
    isReprint,
    isCancelled: invoice.status === 'cancelled' || invoice.status === 'refunded',
    billNo: formatBillCountNumber(invoice.invoice_number),
    billScopeLabel: (invoice.bill_scope as BillScope).toUpperCase(),
    dateText: date,
    timeText: time,
    tableText:
      tpl.show_table_or_order && invoice.table_number_snapshot
        ? invoice.table_number_snapshot
        : null,
    coversText:
      tpl.show_covers && rawCovers !== null && rawCovers > 0 ? String(rawCovers) : null,
    waiterText: tpl.show_waiter && !shouldHideWaiter && rawWaiter ? rawWaiter.toUpperCase() : null,
    orderTypeText,
    orderNumberText: tpl.show_table_or_order ? invoice.order?.order_number ?? null : null,
    customerText,
    sections: Array.from(sectionMap.values()),
    pricesIncludeTax,
    subtotal: Number(invoice.subtotal ?? 0),
    discountAmount: Number(invoice.discount_amount ?? 0),
    discountReason: invoice.discount_reason ?? null,
    taxAmount: Number(invoice.tax_amount ?? 0),
    taxLabelMode: tpl.tax_label_mode,
    serviceChargeAmount: Number(invoice.service_charge_amount ?? 0),
    totalAmount: Number(invoice.total_amount ?? 0),
    paidAmount: Number(invoice.paid_amount ?? 0),
    balanceAmount: Number(
      invoice.balance_amount ??
        Math.max(0, Number(invoice.total_amount ?? 0) - Number(invoice.paid_amount ?? 0))
    ),
    paymentStatus: invoice.status.replace('_', ' ').toUpperCase(),
    paymentDetails,
    showTaxBreakdown: tpl.show_tax_breakdown,
    showDiscountLine: tpl.show_discount_line,
    showServiceCharge: tpl.show_service_charge,
    showPaymentStatus: tpl.show_payment_status,
    showQrCode: tpl.show_qr_code,
    upiId: biz.upi_id ? biz.upi_id.trim() : null,
    customQrUrl: safeCustomQrUrl,
    upiUri: tpl.show_qr_code ? buildUpiPaymentUri(invoice) : null,
    thankYouText: tpl.thank_you_text,
    footerNote: tpl.show_footer_note && biz.footer_note ? biz.footer_note.trim() : null,
    showPoweredBy: tpl.show_powered_by,
  };
}

function centerLine(text: string, width: number): string {
  const clean = text.trim();
  if (clean.length <= width) {
    const pad = Math.floor((width - clean.length) / 2);
    return ' '.repeat(pad) + clean;
  }
  return wrapText(clean, width)
    .map((line) => {
      const pad = Math.max(0, Math.floor((width - line.length) / 2));
      return ' '.repeat(pad) + line;
    })
    .join('\n');
}

function twoCol(left: string, right: string, width: number): string {
  if (!right) return left.slice(0, width);
  const maxLeft = Math.max(4, width - right.length - 1);
  const l = left.slice(0, maxLeft);
  const spaces = Math.max(1, width - l.length - right.length);
  return `${l}${' '.repeat(spaces)}${right}`;
}

function wrapText(text: string, maxWidth: number): string[] {
  const clean = text.trim();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxWidth) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxWidth) {
        lines.push(word.slice(i, i + maxWidth));
      }
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatFourColRow(
  itemCol: string,
  qtyCol: string,
  rateCol: string,
  amtCol: string,
  paperWidthMm: 58 | 80
): string[] {
  const wItem = paperWidthMm === 58 ? 11 : 20;
  const wQty = paperWidthMm === 58 ? 4 : 5;
  const wRate = paperWidthMm === 58 ? 6 : 9;
  const wAmt = paperWidthMm === 58 ? 8 : 11;

  const wrapped = wrapText(itemCol, wItem);
  return wrapped.map((chunk, idx) => {
    const left = chunk.padEnd(wItem, ' ');
    if (idx === 0) {
      const q = qtyCol.slice(0, wQty).padStart(wQty, ' ');
      const r = rateCol.slice(0, wRate).padStart(wRate, ' ');
      const a = amtCol.slice(0, wAmt).padStart(wAmt, ' ');
      return `${left} ${q} ${r} ${a}`;
    }
    return left;
  });
}

export function buildThermalReceiptText(
  invoice: Invoice,
  paperWidthMm: 58 | 80 = 80,
  options?: { isReprint?: boolean }
): string {
  const width = paperWidthMm === 58 ? 32 : 48;
  const divider = '-'.repeat(width);
  const model = buildReceiptDisplayModel(invoice, options);
  const lines: string[] = [];

  if (model.isReprint) {
    lines.push(centerLine('*** REPRINT ***', width));
  }
  if (model.isCancelled) {
    lines.push(centerLine(`*** ${model.paymentStatus} BILL ***`, width));
  }
  if (model.headerTitle) {
    lines.push(centerLine(model.headerTitle.toUpperCase(), width));
  }
  lines.push(centerLine(model.restaurantName, width));
  if (model.legalName) {
    lines.push(centerLine(model.legalName, width));
  }
  if (model.tagline) {
    lines.push(centerLine(model.tagline, width));
  }
  for (const addr of model.addressLines) {
    lines.push(centerLine(addr, width));
  }
  if (model.mobileLine) lines.push(centerLine(model.mobileLine, width));
  if (model.gstinLine) lines.push(centerLine(model.gstinLine, width));
  if (model.fssaiLine) lines.push(centerLine(model.fssaiLine, width));
  if (model.exciseLine) lines.push(centerLine(model.exciseLine, width));

  lines.push(divider);
  lines.push(twoCol(`Bill No: ${model.billNo}`, `Date: ${model.dateText}`, width));
  if (model.timeText) {
    lines.push(twoCol(`Type: ${model.orderTypeText}`, `Time: ${model.timeText}`, width));
  }
  if (model.tableText || model.coversText) {
    lines.push(
      twoCol(
        model.tableText ? `Table: ${model.tableText}` : `Order: ${model.orderNumberText ?? ''}`,
        model.coversText ? `Covers: ${model.coversText}` : '',
        width
      )
    );
  } else if (model.orderNumberText) {
    lines.push(`Order: ${model.orderNumberText}`);
  }
  if (model.waiterText) {
    lines.push(`Waiter: ${model.waiterText}`);
  }
  if (model.customerText) {
    lines.push(`Guest: ${model.customerText}`);
  }

  lines.push(divider);
  for (const section of model.sections) {
    if (section.title && section.title !== 'ITEMS') {
      lines.push(section.title);
    }
    lines.push(...formatFourColRow('Item', 'Qty', 'Rate', 'Amount', paperWidthMm));
    lines.push(divider);
    for (const item of section.items) {
      lines.push(
        ...formatFourColRow(item.name, item.qtyText, item.rateText, item.amountText, paperWidthMm)
      );
      if (item.notes) {
        for (const noteLine of wrapText(`  Note: ${item.notes}`, width)) {
          lines.push(noteLine);
        }
      }
    }
    lines.push(divider);
  }

  lines.push(twoCol('Subtotal', formatMoneyRupee(model.subtotal, 'Rs.'), width));
  if (model.showDiscountLine && model.discountAmount > 0) {
    lines.push(
      twoCol(
        model.discountReason ? `Discount (${model.discountReason})` : 'Discount',
        `-${formatMoneyRupee(model.discountAmount, 'Rs.')}`,
        width
      )
    );
  }
  if (model.showTaxBreakdown && model.taxAmount > 0) {
    if (model.taxLabelMode === 'gst_single') {
      lines.push(twoCol('GST', formatMoneyRupee(model.taxAmount, 'Rs.'), width));
    } else {
      const half = Number((model.taxAmount / 2).toFixed(2));
      const secondHalf = Number((model.taxAmount - half).toFixed(2));
      lines.push(twoCol('CGST', formatMoneyRupee(half, 'Rs.'), width));
      lines.push(twoCol('SGST', formatMoneyRupee(secondHalf, 'Rs.'), width));
    }
  }
  if (model.showServiceCharge && model.serviceChargeAmount > 0) {
    lines.push(twoCol('Service Charge', formatMoneyRupee(model.serviceChargeAmount, 'Rs.'), width));
  }
  lines.push(twoCol('TOTAL', formatMoneyRupee(model.totalAmount, 'Rs.'), width));
  lines.push('');
  lines.push(centerLine(formatHeroTotal(model.totalAmount, 'Rs.'), width));

  if (model.showPaymentStatus && (model.paidAmount > 0 || model.balanceAmount > 0)) {
    lines.push(divider);
    if (model.paidAmount > 0) {
      lines.push(twoCol('Paid', formatMoneyRupee(model.paidAmount, 'Rs.'), width));
    }
    if (model.balanceAmount > 0) {
      lines.push(twoCol('Balance Due (Baki)', formatMoneyRupee(model.balanceAmount, 'Rs.'), width));
    }
    for (const detail of model.paymentDetails) {
      lines.push(detail.slice(0, width));
    }
  }

  lines.push(divider);
  lines.push(centerLine(model.thankYouText, width));
  if (model.footerNote) {
    lines.push(centerLine(model.footerNote, width));
  }
  if (model.upiId && model.showQrCode) {
    lines.push(centerLine(`UPI: ${model.upiId}`, width));
  }
  if (model.showPoweredBy) {
    lines.push(centerLine('Powered by Techflow Pilot POS', width));
  }
  return lines.join('\n');
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function buildPrintableInvoiceHtml(
  invoice: Invoice,
  paperWidthMm: 58 | 80,
  options?: { isReprint?: boolean; qrDataUrl?: string | null }
): Promise<string> {
  const model = buildReceiptDisplayModel(invoice, options);
  const qrImgSrc =
    options?.qrDataUrl !== undefined ? options.qrDataUrl : await generateUpiQrDataUrl(invoice, 148);
  const cssWidth = paperWidthMm === 58 ? '58mm' : '80mm';
  const baseFont = paperWidthMm === 58 ? '10.5px' : '11.5px';
  const titleFont = paperWidthMm === 58 ? '13px' : '15px';
  const bizFont = paperWidthMm === 58 ? '12px' : '13.5px';
  const heroFont = paperWidthMm === 58 ? '17px' : '20px';

  const halfTax = Number((model.taxAmount / 2).toFixed(2));
  const secondHalfTax = Number((model.taxAmount - halfTax).toFixed(2));

  const sectionsHtml = model.sections
    .map(
      (sec) => `
      ${
        sec.title && sec.title !== 'ITEMS'
          ? `<div class="section-title">${escapeHtml(sec.title)}</div>`
          : ''
      }
      <table class="items-table">
        <thead>
          <tr>
            <th class="col-item">Item</th>
            <th class="col-qty">Qty</th>
            <th class="col-rate">Rate</th>
            <th class="col-amt">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${sec.items
            .map(
              (item) => `
            <tr class="item-row">
              <td class="col-item">
                <div class="item-name">${escapeHtml(item.name)}</div>
                ${
                  item.notes
                    ? `<div class="item-note">Note: ${escapeHtml(item.notes)}</div>`
                    : ''
                }
              </td>
              <td class="col-qty">${escapeHtml(item.qtyText)}</td>
              <td class="col-rate">${escapeHtml(item.rateText)}</td>
              <td class="col-amt">${escapeHtml(item.amountText)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `
    )
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(model.billNo)}</title>
  <style>
    @page {
      size: ${cssWidth} auto;
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: ${cssWidth};
      background: #ffffff;
      color: #000000;
      font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
      font-size: ${baseFont};
      line-height: 1.35;
    }
    .receipt {
      width: 100%;
      padding: 3.5mm 3mm 5mm;
      background: #ffffff;
      color: #000000;
    }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .reprint-tag {
      display: inline-block;
      border: 1px solid #000;
      padding: 1px 6px;
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.08em;
      margin-bottom: 4px;
    }
    .logo {
      display: block;
      max-height: 40px;
      max-width: 110px;
      margin: 0 auto 4px;
      object-fit: contain;
      filter: grayscale(100%) contrast(120%);
    }
    .doc-title {
      font-size: ${titleFont};
      font-weight: 700;
      letter-spacing: 0.04em;
      margin-bottom: 3px;
    }
    .biz-name {
      font-size: ${bizFont};
      font-weight: 700;
      margin-bottom: 3px;
    }
    .header-meta {
      font-size: ${paperWidthMm === 58 ? '9.5px' : '10.5px'};
      line-height: 1.3;
    }
    .rule {
      border: 0;
      border-top: 1px solid #000;
      margin: 6px 0;
    }
    .meta-grid {
      width: 100%;
      border-collapse: collapse;
      break-inside: avoid;
    }
    .meta-grid td {
      padding: 1.5px 0;
      vertical-align: top;
      font-size: ${paperWidthMm === 58 ? '10px' : '11px'};
    }
    .meta-grid td.right {
      text-align: right;
      white-space: nowrap;
    }
    .section-title {
      font-weight: 700;
      font-size: ${paperWidthMm === 58 ? '11px' : '12px'};
      margin: 4px 0 4px;
      letter-spacing: 0.03em;
    }
    .items-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    .items-table thead th {
      font-weight: 700;
      padding: 4px 0;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      font-size: ${paperWidthMm === 58 ? '10px' : '11px'};
    }
    .items-table tbody tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .items-table tbody td {
      padding: 4px 0;
      border-bottom: 1px solid #d4d4d4;
      vertical-align: top;
      font-size: ${paperWidthMm === 58 ? '10px' : '11px'};
    }
    .items-table tbody tr:last-child td {
      border-bottom: 1px solid #000;
    }
    .col-item {
      width: ${paperWidthMm === 58 ? '44%' : '48%'};
      text-align: left;
      padding-right: 4px;
      word-break: break-word;
    }
    .col-qty {
      width: ${paperWidthMm === 58 ? '14%' : '12%'};
      text-align: right;
      white-space: nowrap;
    }
    .col-rate {
      width: ${paperWidthMm === 58 ? '18%' : '18%'};
      text-align: right;
      white-space: nowrap;
    }
    .col-amt {
      width: ${paperWidthMm === 58 ? '24%' : '22%'};
      text-align: right;
      white-space: nowrap;
    }
    .item-name {
      font-weight: 500;
    }
    .item-note {
      font-size: 9px;
      font-style: italic;
      margin-top: 1px;
    }
    .totals-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 4px;
      break-inside: avoid;
    }
    .totals-table td {
      padding: 2px 0;
      font-size: ${paperWidthMm === 58 ? '10.5px' : '11.5px'};
    }
    .totals-table td.amt {
      text-align: right;
      white-space: nowrap;
    }
    .totals-table tr.grand-row td {
      font-weight: 700;
      padding-top: 4px;
    }
    .hero-total {
      text-align: center;
      font-size: ${heroFont};
      font-weight: 700;
      margin: 7px 0 4px;
      letter-spacing: 0.02em;
    }
    .pay-meta {
      margin-top: 4px;
      font-size: 9.5px;
    }
    .footer {
      text-align: center;
      margin-top: 6px;
      break-inside: avoid;
    }
    .thank-you {
      font-weight: 700;
      font-size: ${paperWidthMm === 58 ? '10.5px' : '11.5px'};
      margin-bottom: 4px;
    }
    .footer-note {
      font-size: 9.5px;
      margin-bottom: 6px;
    }
    .qr-box {
      margin: 6px auto 2px;
      display: inline-block;
      border: 1px solid #000;
      padding: 3px;
      background: #fff;
    }
    .qr-img {
      display: block;
      width: ${paperWidthMm === 58 ? '26mm' : '30mm'};
      height: ${paperWidthMm === 58 ? '26mm' : '30mm'};
      object-fit: contain;
    }
    .qr-label {
      font-size: 9px;
      margin-top: 2px;
    }
    .powered {
      font-size: 8.5px;
      margin-top: 6px;
    }
    @media print {
      html, body {
        width: ${cssWidth};
        margin: 0 !important;
        padding: 0 !important;
      }
    }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="center">
      ${model.isReprint ? `<div class="reprint-tag">REPRINT</div><br/>` : ''}
      ${model.isCancelled ? `<div class="reprint-tag">${escapeHtml(model.paymentStatus)}</div><br/>` : ''}
      ${model.logoUrl ? `<img class="logo" src="${escapeHtml(model.logoUrl)}" alt="Logo" />` : ''}
      ${model.headerTitle ? `<div class="doc-title">${escapeHtml(model.headerTitle.toUpperCase())}</div>` : ''}
      <div class="biz-name">${escapeHtml(model.restaurantName)}</div>
      <div class="header-meta">
        ${model.legalName ? `<div>${escapeHtml(model.legalName)}</div>` : ''}
        ${model.tagline ? `<div>${escapeHtml(model.tagline)}</div>` : ''}
        ${model.addressLines.map((line) => `<div>${escapeHtml(line)}</div>`).join('')}
        ${model.mobileLine ? `<div>${escapeHtml(model.mobileLine)}</div>` : ''}
        ${model.gstinLine ? `<div>${escapeHtml(model.gstinLine)}</div>` : ''}
        ${model.fssaiLine ? `<div>${escapeHtml(model.fssaiLine)}</div>` : ''}
        ${model.exciseLine ? `<div>${escapeHtml(model.exciseLine)}</div>` : ''}
      </div>
    </div>

    <hr class="rule" />

    <table class="meta-grid">
      <tr>
        <td>Bill No: ${escapeHtml(model.billNo)}</td>
        <td class="right">Date: ${escapeHtml(model.dateText)}</td>
      </tr>
      <tr>
        <td>${
          model.tableText
            ? `Table: ${escapeHtml(model.tableText)}`
            : `Order: ${escapeHtml(model.orderNumberText ?? model.orderTypeText)}`
        }</td>
        <td class="right">${
          model.coversText
            ? `Covers: ${escapeHtml(model.coversText)}`
            : escapeHtml(model.timeText)
        }</td>
      </tr>
      <tr>
        <td>${model.waiterText ? `Waiter: ${escapeHtml(model.waiterText)}` : `Type: ${escapeHtml(model.orderTypeText)}`}</td>
        <td class="right">${
          model.waiterText
            ? escapeHtml(model.orderTypeText)
            : model.coversText
              ? escapeHtml(model.timeText)
              : ''
        }</td>
      </tr>
      ${
        model.waiterText && model.coversText && model.timeText
          ? `<tr><td>Time: ${escapeHtml(model.timeText)}</td><td class="right"></td></tr>`
          : ''
      }
      ${
        model.customerText
          ? `<tr><td colspan="2">Guest: ${escapeHtml(model.customerText)}</td></tr>`
          : ''
      }
    </table>

    <hr class="rule" />

    ${sectionsHtml}

    <table class="totals-table">
      <tr>
        <td>Subtotal${model.pricesIncludeTax ? ' (Excl. Tax)' : ''}</td>
        <td class="amt">${escapeHtml(formatMoneyRupee(model.subtotal))}</td>
      </tr>
      ${
        model.showDiscountLine && model.discountAmount > 0
          ? `<tr>
              <td>Discount${model.discountReason ? ` (${escapeHtml(model.discountReason)})` : ''}</td>
              <td class="amt">-${escapeHtml(formatMoneyRupee(model.discountAmount))}</td>
            </tr>`
          : ''
      }
      ${
        model.showTaxBreakdown && model.taxAmount > 0
          ? model.taxLabelMode === 'gst_single'
            ? `<tr><td>GST</td><td class="amt">${escapeHtml(formatMoneyRupee(model.taxAmount))}</td></tr>`
            : `<tr><td>CGST</td><td class="amt">${escapeHtml(formatMoneyRupee(halfTax))}</td></tr>
               <tr><td>SGST</td><td class="amt">${escapeHtml(formatMoneyRupee(secondHalfTax))}</td></tr>`
          : ''
      }
      ${
        model.showServiceCharge && model.serviceChargeAmount > 0
          ? `<tr><td>Service Charge</td><td class="amt">${escapeHtml(formatMoneyRupee(model.serviceChargeAmount))}</td></tr>`
          : ''
      }
      <tr class="grand-row">
        <td>TOTAL</td>
        <td class="amt">${escapeHtml(formatMoneyRupee(model.totalAmount))}</td>
      </tr>
    </table>

    <div class="hero-total">${escapeHtml(formatHeroTotal(model.totalAmount))}</div>

    ${
      model.showPaymentStatus && (model.paidAmount > 0 || model.balanceAmount > 0)
        ? `<table class="totals-table pay-meta">
            ${
              model.paidAmount > 0
                ? `<tr><td>Paid (${escapeHtml(model.paymentStatus)})</td><td class="amt">${escapeHtml(formatMoneyRupee(model.paidAmount))}</td></tr>`
                : ''
            }
            ${
              model.balanceAmount > 0
                ? `<tr><td class="bold">Balance Due (<strong>Baki</strong>)</td><td class="amt bold">${escapeHtml(formatMoneyRupee(model.balanceAmount))}</td></tr>`
                : ''
            }
          </table>`
        : ''
    }
    ${
      model.showPaymentStatus && model.paymentDetails.length > 0
        ? `<div class="pay-meta">${model.paymentDetails.map((p) => escapeHtml(p)).join(' | ')}</div>`
        : ''
    }

    <hr class="rule" />

    <div class="footer">
      <div class="thank-you">${escapeHtml(model.thankYouText)}</div>
      ${model.footerNote ? `<div class="footer-note">${escapeHtml(model.footerNote)}</div>` : ''}
      ${
        qrImgSrc
          ? `<div class="qr-box"><img class="qr-img" src="${escapeHtml(qrImgSrc)}" alt="UPI Payment QR" /></div>
             <div class="qr-label">${
               model.upiId ? `UPI ID: ${escapeHtml(model.upiId)}` : 'Scan & Pay via UPI'
             }</div>`
          : ''
      }
      ${model.showPoweredBy ? `<div class="powered">Powered by Techflow Pilot POS</div>` : ''}
    </div>
  </div>
</body>
</html>`;
}
