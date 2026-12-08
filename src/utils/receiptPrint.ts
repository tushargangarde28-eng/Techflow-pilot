import type { Invoice } from '@/types/pos';
import { buildPrintableInvoiceHtml } from '@/utils/receiptFormatter';
import { recordInvoicePrint } from '@/services/billingService';
import {
  isNativeBluetoothSupported,
  printInvoiceToBluetooth,
} from '@/services/printerService';

export async function printHtmlViaHiddenFrame(html: string): Promise<void> {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    const win = window.open('', '_blank', 'width=420,height=680');
    if (!win) throw new Error('Pop-up blocked. Please allow printing in browser settings.');
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 300);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  await new Promise<void>((resolve) => {
    const imgs = Array.from(doc.images);
    if (imgs.length === 0) {
      setTimeout(resolve, 150);
      return;
    }
    let settled = 0;
    const done = () => {
      settled += 1;
      if (settled >= imgs.length) setTimeout(resolve, 100);
    };
    imgs.forEach((img) => {
      if (img.complete) done();
      else {
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
      }
    });
    setTimeout(resolve, 1200);
  });

  iframe.contentWindow.focus();
  iframe.contentWindow.print();

  setTimeout(() => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }, 60_000);
}

export async function executeDirectBillPrint(params: {
  invoice: Invoice;
  paperWidthMm: 58 | 80;
  isReprint: boolean;
  useBluetoothIfAvailable?: boolean;
  onPrinted?: (updatedInvoice?: Invoice | null) => void;
}): Promise<{ mode: 'bluetooth' | 'browser'; updated?: Invoice | null }> {
  const { invoice, paperWidthMm, isReprint, useBluetoothIfAvailable = false, onPrinted } = params;

  if (useBluetoothIfAvailable && isNativeBluetoothSupported()) {
    await printInvoiceToBluetooth(invoice, { paperWidthMm, isReprint });
    const updated = await recordInvoicePrint({
      businessId: invoice.business_id,
      invoiceId: invoice.id,
    }).catch(() => null);
    onPrinted?.(updated);
    return { mode: 'bluetooth', updated };
  }

  const html = await buildPrintableInvoiceHtml(invoice, paperWidthMm, { isReprint });
  await printHtmlViaHiddenFrame(html);
  const updated = await recordInvoicePrint({
    businessId: invoice.business_id,
    invoiceId: invoice.id,
  }).catch(() => null);
  onPrinted?.(updated);
  return { mode: 'browser', updated };
}
