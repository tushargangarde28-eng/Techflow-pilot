import { useEffect, useState } from 'react';
import { Bluetooth, CheckCircle2, Printer, RefreshCw } from 'lucide-react';
import type { BleDevice } from '@capacitor-community/bluetooth-le';
import { useAuthStore } from '@/stores/authStore';
import {
  getSavedPrinterConfig,
  isNativeBluetoothSupported,
  pairAndSavePrinter,
  printTestThermalReceipt,
  scanBluetoothPrinters,
  type SavedPrinterConfig,
} from '@/services/printerService';
import { cn } from '@/lib/utils';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function PrinterSettingsModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const nativeSupported = isNativeBluetoothSupported();
  const [saved, setSaved] = useState<SavedPrinterConfig | null>(null);
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);
  const [devices, setDevices] = useState<BleDevice[]>([]);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    getSavedPrinterConfig().then((cfg) => {
      setSaved(cfg);
      if (cfg) setPaperWidth(cfg.paperWidthMm);
    });
  }, [open]);

  const handleScan = async () => {
    setMsg(null);
    setDevices([]);
    setScanning(true);
    try {
      await scanBluetoothPrinters((dev) => {
        setDevices((prev) =>
          prev.some((d) => d.deviceId === dev.deviceId) ? prev : [...prev, dev]
        );
      });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Scan failed' });
    } finally {
      setScanning(false);
    }
  };

  const handleSelectDevice = async (dev: BleDevice) => {
    setBusy(true);
    setMsg(null);
    try {
      const cfg = await pairAndSavePrinter(dev, paperWidth);
      setSaved(cfg);
      setMsg({ type: 'ok', text: `Paired thermal printer: ${cfg.name}` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Pairing failed' });
    } finally {
      setBusy(false);
    }
  };

  const business = useAuthStore((s) => s.context?.business);

  const handleTestPrint = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await printTestThermalReceipt({
        businessName: business?.name,
        locationLine: [business?.village_city, business?.district].filter(Boolean).join(', '),
      });
      setMsg({ type: 'ok', text: 'Test receipt sent to thermal printer.' });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Test print failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bluetooth className="h-5 w-5 text-primary" />
            Thermal Printer Configuration
          </DialogTitle>
          <DialogDescription>
            Pair a 58mm or 80mm BLE ESC/POS thermal printer on the Android POS app.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {!nativeSupported && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              You are running in a web browser. Browser printing uses standard OS Print/PDF; direct Bluetooth ESC/POS printing works inside the Capacitor Android app on a physical device.
            </div>
          )}

          <div className="flex items-center justify-between rounded-xl border p-3">
            <span className="text-xs font-medium">Receipt Width</span>
            <div className="inline-flex rounded-lg border bg-secondary/40 p-0.5">
              {([58, 80] as const).map((mm) => (
                <button
                  key={mm}
                  type="button"
                  onClick={() => setPaperWidth(mm)}
                  className={cn(
                    'rounded-md px-3 py-1 text-xs font-semibold',
                    paperWidth === mm
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground'
                  )}
                >
                  {mm}mm
                </button>
              ))}
            </div>
          </div>

          {saved && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-sm dark:border-emerald-800 dark:bg-emerald-950/30">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  {saved.name}
                </span>
                <Badge variant="outline">{saved.paperWidthMm}mm</Badge>
              </div>
              <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                ID: {saved.deviceId}
              </p>
              <Button
                type="button"
                size="sm"
                className="mt-2.5 w-full"
                disabled={busy || !nativeSupported}
                onClick={handleTestPrint}
              >
                <Printer className="h-4 w-4" />
                Print Test Slip
              </Button>
            </div>
          )}

          {msg && (
            <div
              className={cn(
                'rounded-lg border px-3 py-2 text-xs font-medium',
                msg.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-destructive/30 bg-destructive/10 text-destructive'
              )}
            >
              {msg.text}
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={scanning || !nativeSupported}
            onClick={handleScan}
          >
            <RefreshCw className={cn('h-4 w-4', scanning && 'animate-spin')} />
            {scanning ? 'Scanning nearby Bluetooth printers...' : 'Scan Bluetooth Printers'}
          </Button>

          {devices.length > 0 && (
            <div className="max-h-48 space-y-2 overflow-y-auto">
              {devices.map((d) => (
                <button
                  key={d.deviceId}
                  type="button"
                  disabled={busy}
                  onClick={() => handleSelectDevice(d)}
                  className="flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm hover:bg-secondary"
                >
                  <div>
                    <p className="font-semibold">{d.name || 'Unnamed Bluetooth Device'}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">{d.deviceId}</p>
                  </div>
                  <Badge variant="outline">Pair</Badge>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
