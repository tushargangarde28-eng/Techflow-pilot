import { useEffect, useRef, useState } from 'react';
import { Bluetooth, Eye, FileDown, Printer, RotateCcw, Share2 } from 'lucide-react';
import type { Invoice } from '@/types/pos';
import { downloadThermalReceiptPdf } from '@/utils/receiptPdf';
import { shareReceiptImage } from '@/utils/receiptImage';
import { executeDirectBillPrint } from '@/utils/receiptPrint';
import { isNativeBluetoothSupported } from '@/services/printerService';
import { cn } from '@/lib/utils';
import { ThermalReceiptView } from '@/components/billing/ThermalReceiptView';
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
  initialMode = 'preview',
  onPrinted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
  initialMode?: 'preview' | 'reprint';
  onPrinted?: (updatedInvoice?: Invoice | null) => void;
}) {
  const defaultWidth = invoice?.business_snapshot?.paper_width_mm === 58 ? 58 : 80;
  const [paperWidth, setPaperWidth] = useState<58 | 80>(defaultWidth);
  const [forceReprintView, setForceReprintView] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [printingBt, setPrintingBt] = useState(false);
  const [printingBrowser, setPrintingBrowser] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [sharingImage, setSharingImage] = useState(false);
  const receiptRef = useRef<HTMLDivElement>(null);
  const nativeBt = isNativeBluetoothSupported();

  useEffect(() => {
    if (!invoice) return;
    setPaperWidth(invoice.business_snapshot?.paper_width_mm === 58 ? 58 : 80);
    setForceReprintView(initialMode === 'reprint' || (invoice.print_count ?? 0) > 0);
    setShareMsg(null);
  }, [invoice, initialMode]);

  if (!invoice) return null;

  const isAlreadyPrinted = (invoice.print_count ?? 0) > 0;
  const isReprintMode = forceReprintView || isAlreadyPrinted;

  const handleBluetoothPrint = async () => {
    setShareMsg(null);
    setPrintingBt(true);
    try {
      await executeDirectBillPrint({
        invoice,
        paperWidthMm: paperWidth,
        isReprint: isReprintMode,
        useBluetoothIfAvailable: true,
        onPrinted,
      });
      setForceReprintView(true);
      setShareMsg(
        isReprintMode
          ? 'Reprint copy sent to paired Bluetooth thermal printer.'
          : 'Original receipt sent to paired Bluetooth thermal printer.'
      );
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Bluetooth print failed.');
    } finally {
      setPrintingBt(false);
    }
  };

  const handlePrint = async (asReprint: boolean) => {
    setShareMsg(null);
    setPrintingBrowser(true);
    try {
      await executeDirectBillPrint({
        invoice,
        paperWidthMm: paperWidth,
        isReprint: asReprint,
        useBluetoothIfAvailable: false,
        onPrinted,
      });
      setForceReprintView(true);
      setShareMsg(
        asReprint
          ? 'Reprint dialog opened using saved original bill.'
          : 'Print dialog opened. Next print will mark as REPRINT.'
      );
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Could not open print dialog.');
    } finally {
      setPrintingBrowser(false);
    }
  };

  const handleDownloadPdf = async () => {
    setShareMsg(null);
    setDownloadingPdf(true);
    try {
      await downloadThermalReceiptPdf(invoice, paperWidth, { isReprint: isReprintMode });
      setShareMsg(`Saved ${paperWidth}mm PDF for ${invoice.invoice_number}.`);
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Failed to generate receipt PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleShare = async () => {
    setShareMsg(null);
    if (!receiptRef.current) {
      setShareMsg('Receipt preview is not ready yet.');
      return;
    }
    setSharingImage(true);
    try {
      const res = await shareReceiptImage({
        element: receiptRef.current,
        invoice,
      });
      if (res.mode === 'shared') {
        setShareMsg('Bill image shared.');
      } else if (res.mode === 'downloaded') {
        setShareMsg(
          res.copiedToClipboard
            ? `Saved bill image (${paperWidth}mm PNG) & copied to clipboard.`
            : `Saved bill image (${paperWidth}mm PNG) — ready to share.`
        );
      }
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Unable to export bill image.');
    } finally {
      setSharingImage(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92vh] overflow-y-auto" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-6">
            <DialogTitle>Bill {invoice.invoice_number}</DialogTitle>
            <Badge variant="outline" className="uppercase">
              {invoice.bill_scope}
            </Badge>
            <Badge variant={invoice.status === 'paid' ? 'success' : 'warning'} className="uppercase">
              {invoice.status.replace('_', ' ')}
            </Badge>
            {isReprintMode && (
              <Badge variant="secondary" className="uppercase">
                Reprint Copy
              </Badge>
            )}
          </div>
          <DialogDescription>
            {paperWidth}mm black-and-white thermal receipt preview. Saved bill snapshot cannot be altered on reprint.
          </DialogDescription>
        </DialogHeader>

        {/* Paper width & Copy controls */}
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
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
                {mm}mm Paper
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setForceReprintView((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary"
          >
            <Eye className="h-3.5 w-3.5" />
            {isReprintMode ? 'Showing REPRINT Copy' : 'Showing Original Copy'}
          </button>
        </div>

        {/* Clean White Thermal Receipt Paper Preview */}
        <div className="flex flex-col items-center overflow-x-auto rounded-xl border bg-slate-200/80 p-3 dark:bg-slate-900">
          <ThermalReceiptView
            ref={receiptRef}
            invoice={invoice}
            paperWidthMm={paperWidth}
            isReprint={isReprintMode}
          />
        </div>

        {shareMsg && (
          <p className="mt-2 text-center text-xs font-medium text-primary">{shareMsg}</p>
        )}

        {/* Action Buttons: Print Bill / Reprint Bill / Download PDF / Bluetooth / Share */}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" size="sm" disabled={sharingImage} onClick={handleShare}>
            <Share2 className="h-4 w-4" />
            {sharingImage ? 'Preparing...' : 'Share Image'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={downloadingPdf}
            onClick={handleDownloadPdf}
          >
            <FileDown className="h-4 w-4" />
            {downloadingPdf ? 'Generating...' : 'Download PDF'}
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
              {printingBt ? 'Printing...' : isReprintMode ? 'BT Reprint' : 'BT Print'}
            </Button>
          )}
          {!isAlreadyPrinted ? (
            <Button
              type="button"
              size="sm"
              disabled={printingBrowser}
              onClick={() => handlePrint(false)}
            >
              <Printer className="h-4 w-4" />
              {printingBrowser ? 'Opening...' : 'Print Bill'}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={printingBrowser}
              onClick={() => handlePrint(true)}
            >
              <RotateCcw className="h-4 w-4" />
              {printingBrowser ? 'Opening...' : 'Reprint Bill'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
