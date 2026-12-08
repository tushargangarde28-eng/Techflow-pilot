import { useState } from 'react';
import { Bluetooth, Download, Printer, Share2 } from 'lucide-react';
import type { Invoice } from '@/types/pos';
import { buildPrintableInvoiceHtml, buildThermalReceiptText } from '@/utils/receiptFormatter';
import {
  isNativeBluetoothSupported,
  printInvoiceToBluetooth,
} from '@/services/printerService';
import { cn, formatINR } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function ReceiptPreviewModal({
  open,
  onOpenChange,
  invoice,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
}) {
  const defaultWidth = invoice?.business_snapshot?.paper_width_mm === 58 ? 58 : 80;
  const [paperWidth, setPaperWidth] = useState<58 | 80>(defaultWidth);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [printingBt, setPrintingBt] = useState(false);
  const nativeBt = isNativeBluetoothSupported();

  if (!invoice) return null;

  const receiptText = buildThermalReceiptText(invoice, paperWidth);

  const handleBluetoothPrint = async () => {
    setShareMsg(null);
    setPrintingBt(true);
    try {
      await printInvoiceToBluetooth(invoice);
      setShareMsg('Sent ESC/POS receipt to paired Bluetooth thermal printer.');
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Bluetooth print failed.');
    } finally {
      setPrintingBt(false);
    }
  };

  const handlePrint = () => {
    const html = buildPrintableInvoiceHtml(invoice, paperWidth);
    const win = window.open('', '_blank', 'width=420,height=680');
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => {
      win.print();
    }, 250);
  };

  const handleShare = async () => {
    setShareMsg(null);
    const summary = `Invoice ${invoice.invoice_number} - ${invoice.business_snapshot?.name ?? 'Techflow Pilot POS'}\nTotal: ${formatINR(invoice.total_amount)}\nStatus: ${invoice.status.toUpperCase()}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Invoice ${invoice.invoice_number}`,
          text: receiptText,
        });
        return;
      } catch {
        // User cancelled share sheet
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(summary + '\n\n' + receiptText);
      setShareMsg('Receipt text copied to clipboard.');
    } catch {
      setShareMsg('Sharing is not supported in this browser; use Print / Save PDF.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle>Invoice {invoice.invoice_number}</DialogTitle>
            <Badge variant="outline" className="uppercase">
              {invoice.bill_scope}
            </Badge>
            <Badge variant={invoice.status === 'paid' ? 'success' : 'warning'} className="uppercase">
              {invoice.status.replace('_', ' ')}
            </Badge>
          </div>
          <DialogDescription>
            Thermal layout preview ({paperWidth}mm). Use Print / Save PDF on web or direct
            Bluetooth ESC/POS thermal printing on Android.
          </DialogDescription>
        </DialogHeader>

        {/* Paper width switcher */}
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border bg-secondary/40 p-1">
            {([58, 80] as const).map((mm) => (
              <button
                key={mm}
                type="button"
                onClick={() => setPaperWidth(mm)}
                className={cn(
                  'rounded-lg px-3 py-1 text-xs font-semibold transition-colors',
                  paperWidth === mm
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {mm}mm Thermal
              </button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">
            {paperWidth === 58 ? '32 cols' : '48 cols'}
          </span>
        </div>

        {/* Receipt Paper Preview */}
        <div className="flex flex-col items-center rounded-xl border bg-slate-100 p-3 dark:bg-slate-900">
          {invoice.business_snapshot?.invoice_template?.show_logo &&
            invoice.business_snapshot?.logo_url && (
              <img
                src={invoice.business_snapshot.logo_url}
                alt={invoice.business_snapshot.name ?? 'Business Logo'}
                className="mb-2 max-h-12 max-w-[120px] rounded bg-white p-1 object-contain"
              />
            )}
          <pre
            className={cn(
              'overflow-x-auto rounded-lg border bg-white p-3 font-mono text-[11px] leading-snug text-slate-950 shadow-sm',
              paperWidth === 58 ? 'w-[240px]' : 'w-[340px]'
            )}
          >
            {receiptText}
          </pre>
        </div>

        {shareMsg && (
          <p className="mt-2 text-center text-xs font-medium text-primary">{shareMsg}</p>
        )}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={handleShare}>
            <Share2 className="h-4 w-4" />
            Share
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handlePrint}>
            <Download className="h-4 w-4" />
            Save PDF
          </Button>
          {nativeBt && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={printingBt}
              onClick={handleBluetoothPrint}
            >
              <Bluetooth className="h-4 w-4" />
              {printingBt ? 'Printing...' : 'Thermal BT'}
            </Button>
          )}
          <Button type="button" size="sm" onClick={handlePrint}>
            <Printer className="h-4 w-4" />
            {nativeBt ? 'OS Print' : 'Print Receipt'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
