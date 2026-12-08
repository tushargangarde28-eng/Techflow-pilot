import { Capacitor } from '@capacitor/core';
import { BleClient, type BleDevice } from '@capacitor-community/bluetooth-le';
import type { Invoice } from '@/types/pos';
import { buildThermalReceiptText } from '@/utils/receiptFormatter';
import { readCacheValue, writeCacheValue } from '@/services/offlineStore';

export interface SavedPrinterConfig {
  deviceId: string;
  name: string;
  serviceUuid: string;
  characteristicUuid: string;
  writeWithoutResponse: boolean;
  paperWidthMm: 58 | 80;
}

const PRINTER_CONFIG_KEY = 'thermal_printer_config';

export async function getSavedPrinterConfig(): Promise<SavedPrinterConfig | null> {
  const cached = await readCacheValue<SavedPrinterConfig>(PRINTER_CONFIG_KEY);
  return cached?.data ?? null;
}

export async function savePrinterConfig(config: SavedPrinterConfig): Promise<void> {
  await writeCacheValue(PRINTER_CONFIG_KEY, config);
}

export function encodeEscPosReceipt(receiptText: string): Uint8Array {
  const encoder = new TextEncoder();
  const body = encoder.encode(`${receiptText}\n\n\n`);
  const initCmd = new Uint8Array([0x1b, 0x40]); // ESC @ Initialize printer
  const cutCmd = new Uint8Array([0x1d, 0x56, 0x42, 0x00]); // GS V B 0 Feed & partial cut

  const out = new Uint8Array(initCmd.length + body.length + cutCmd.length);
  out.set(initCmd, 0);
  out.set(body, initCmd.length);
  out.set(cutCmd, initCmd.length + body.length);
  return out;
}

export function isNativeBluetoothSupported(): boolean {
  return Capacitor.isNativePlatform();
}

export async function scanBluetoothPrinters(
  onDeviceFound: (device: BleDevice) => void,
  durationMs = 6000
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Bluetooth thermal scanning requires the Android Capacitor app on a real device.');
  }
  await BleClient.initialize();
  await BleClient.requestLEScan({}, (result) => {
    if (result.device?.deviceId) {
      onDeviceFound(result.device);
    }
  });

  await new Promise((resolve) => setTimeout(resolve, durationMs));
  await BleClient.stopLEScan();
}

export async function pairAndSavePrinter(
  device: BleDevice,
  paperWidthMm: 58 | 80
): Promise<SavedPrinterConfig> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Bluetooth pairing requires the Android Capacitor app.');
  }

  await BleClient.initialize();
  await BleClient.connect(device.deviceId);

  try {
    const services = await BleClient.getServices(device.deviceId);
    for (const svc of services) {
      for (const ch of svc.characteristics) {
        if (ch.properties.writeWithoutResponse || ch.properties.write) {
          const cfg: SavedPrinterConfig = {
            deviceId: device.deviceId,
            name: device.name || device.deviceId,
            serviceUuid: svc.uuid,
            characteristicUuid: ch.uuid,
            writeWithoutResponse: Boolean(ch.properties.writeWithoutResponse),
            paperWidthMm,
          };
          await savePrinterConfig(cfg);
          return cfg;
        }
      }
    }
    throw new Error('No writable BLE print characteristic found on this device.');
  } finally {
    await BleClient.disconnect(device.deviceId).catch(() => undefined);
  }
}

export async function writeEscPosBytes(
  config: SavedPrinterConfig,
  bytes: Uint8Array
): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    throw new Error('Direct ESC/POS Bluetooth printing requires the Android app.');
  }

  await BleClient.initialize();
  await BleClient.connect(config.deviceId);

  try {
    const chunkSize = 180;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      const slice = bytes.slice(offset, offset + chunkSize);
      const view = new DataView(slice.buffer, slice.byteOffset, slice.byteLength);
      if (config.writeWithoutResponse) {
        await BleClient.writeWithoutResponse(
          config.deviceId,
          config.serviceUuid,
          config.characteristicUuid,
          view
        );
      } else {
        await BleClient.write(
          config.deviceId,
          config.serviceUuid,
          config.characteristicUuid,
          view
        );
      }
    }
  } finally {
    await BleClient.disconnect(config.deviceId).catch(() => undefined);
  }
}

export async function printInvoiceToBluetooth(
  invoice: Invoice,
  options?: { paperWidthMm?: 58 | 80; isReprint?: boolean }
): Promise<void> {
  const cfg = await getSavedPrinterConfig();
  if (!cfg) {
    throw new Error('No Bluetooth thermal printer configured. Open Printer Setup first.');
  }
  const width = options?.paperWidthMm ?? cfg.paperWidthMm;
  const text = buildThermalReceiptText(invoice, width, { isReprint: options?.isReprint });
  const bytes = encodeEscPosReceipt(text);
  await writeEscPosBytes(cfg, bytes);
}

export async function printTestThermalReceipt(params?: {
  businessName?: string;
  locationLine?: string;
}): Promise<void> {
  const cfg = await getSavedPrinterConfig();
  if (!cfg) {
    throw new Error('No Bluetooth thermal printer configured.');
  }
  const width = cfg.paperWidthMm === 58 ? 32 : 48;
  const line = '-'.repeat(width);
  const text = [
    (params?.businessName || 'TECHFLOW PILOT POS').toUpperCase(),
    params?.locationLine || 'Thermal Printer Test',
    line,
    `Printer: ${cfg.name}`,
    `Paper: ${cfg.paperWidthMm}mm (${width} cols)`,
    `Time: ${new Date().toLocaleString('en-IN')}`,
    line,
    'Bluetooth Thermal Test OK!',
  ].join('\n');
  await writeEscPosBytes(cfg, encodeEscPosReceipt(text));
}
