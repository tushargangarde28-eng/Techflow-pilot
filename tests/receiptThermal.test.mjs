import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import QRCode from 'qrcode';

const ROOT = process.cwd();
const require = createRequire(import.meta.url);

// Transpile and load src/lib/utils.ts and src/utils/receiptFormatter.ts in Node
function loadReceiptFormatter() {
  const utilsSrc = fs.readFileSync(path.join(ROOT, 'src/lib/utils.ts'), 'utf8');
  const fmtSrc = fs.readFileSync(path.join(ROOT, 'src/utils/receiptFormatter.ts'), 'utf8');

  const transpile = (code) =>
    ts.transpileModule(code, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText;

  const loadCjs = (code, customRequire) => {
    const mod = { exports: {} };
    const fn = new vm.Script(`(function(exports, require, module){${code}\n})`).runInThisContext();
    fn(mod.exports, customRequire, mod);
    return mod.exports;
  };

  const utilsExports = loadCjs(transpile(utilsSrc), require);
  const fmtExports = loadCjs(transpile(fmtSrc), (id) => {
    if (id === '@/lib/utils') return utilsExports;
    if (id === 'qrcode') return QRCode;
    return require(id);
  });

  return fmtExports;
}

const fmt = loadReceiptFormatter();

function makeBaseInvoice(overrides = {}) {
  return {
    id: 'inv-1',
    business_id: 'biz-1',
    order_id: 'ord-1',
    customer_id: null,
    invoice_number: '61462',
    bill_scope: 'food',
    status: 'paid',
    subtotal: 405,
    discount_amount: 0,
    discount_reason: null,
    tax_amount: 0,
    service_charge_amount: 0,
    total_amount: 405,
    paid_amount: 405,
    balance_amount: 0,
    table_number_snapshot: '1',
    covers_snapshot: 1,
    waiter_name_snapshot: 'TANHAJI HONKAM',
    order_type_snapshot: 'dine_in',
    print_count: 0,
    business_snapshot: {
      name: 'Sample Kitchen & Bar',
      address_line: 'Nagar-Solapur Road, Kombhali Phata',
      village_city: 'Ghogargaon',
      district: 'Ahmednagar',
      state: 'Maharashtra',
      phone: '9422229696',
      gstin: null,
      paper_width_mm: 80,
      upi_id: 'samplekitchen@okaxis',
      footer_note: null,
      invoice_template: {
        header_title: 'TAX INVOICE',
        thank_you_text: 'THANK YOU! VISIT AGAIN!',
        show_gstin: true,
        show_tax_breakdown: true,
        show_waiter: true,
        show_covers: true,
        show_qr_code: true,
      },
    },
    issued_at: '2026-11-20T14:30:00.000Z',
    issued_by: 'user-1',
    cancelled_at: null,
    cancellation_reason: null,
    invoice_items: [
      {
        id: 'it-1',
        invoice_id: 'inv-1',
        order_item_id: 'oi-1',
        menu_item_id: 'm-1',
        item_name_snapshot: 'Mineral Water',
        billing_category: 'food',
        unit_snapshot: 'btl',
        unit_price: 20,
        cost_price_snapshot: null,
        tax_percent: 0,
        quantity: 1,
        line_subtotal: 20,
        line_tax: 0,
        line_total: 20,
      },
      {
        id: 'it-2',
        invoice_id: 'inv-1',
        order_item_id: 'oi-2',
        menu_item_id: 'm-2',
        item_name_snapshot: 'Lasooni Methi',
        billing_category: 'food',
        unit_snapshot: 'plate',
        unit_price: 160,
        cost_price_snapshot: null,
        tax_percent: 0,
        quantity: 1,
        line_subtotal: 160,
        line_tax: 0,
        line_total: 160,
      },
      {
        id: 'it-3',
        invoice_id: 'inv-1',
        order_item_id: 'oi-3',
        menu_item_id: 'm-3',
        item_name_snapshot: 'Roti',
        billing_category: 'food',
        unit_snapshot: 'pc',
        unit_price: 17,
        cost_price_snapshot: null,
        tax_percent: 0,
        quantity: 5,
        line_subtotal: 85,
        line_tax: 0,
        line_total: 85,
      },
      {
        id: 'it-4',
        invoice_id: 'inv-1',
        order_item_id: 'oi-4',
        menu_item_id: 'm-4',
        item_name_snapshot: 'Jeera Rice Half',
        billing_category: 'food',
        unit_snapshot: 'plate',
        unit_price: 70,
        cost_price_snapshot: null,
        tax_percent: 0,
        quantity: 2,
        line_subtotal: 140,
        line_tax: 0,
        line_total: 140,
      },
    ],
    order: {
      id: 'ord-1',
      order_number: 'ORD-0001',
      order_type: 'dine_in',
      covers: 1,
      waiter: { id: 'w-1', full_name: 'TANHAJI HONKAM' },
    },
    ...overrides,
  };
}

test('Thermal Receipt: 1-item bill renders header, order info, item row, total, and QR', async () => {
  const inv = makeBaseInvoice({
    subtotal: 20,
    total_amount: 20,
    paid_amount: 20,
    invoice_items: [makeBaseInvoice().invoice_items[0]],
  });

  const text = fmt.buildThermalReceiptText(inv, 80);
  assert.match(text, /TAX INVOICE/);
  assert.match(text, /Bill No: 61462/);
  assert.match(text, /Table: 1/);
  assert.match(text, /Covers: 1/);
  assert.match(text, /Waiter: TANHAJI HONKAM/);
  assert.match(text, /Mineral Water/);
  assert.match(text, /20\.00/);
  assert.match(text, /THANK YOU! VISIT AGAIN!/);

  const html = await fmt.buildPrintableInvoiceHtml(inv, 80);
  assert.match(html, /data:image\/png;base64,/);
  assert.match(html, /₹20<\/div>/);
  assert.doesNotMatch(html, /GSTIN:/);
});

test('Thermal Receipt: Multiple-item bill supports decimal quantities and modifiers', async () => {
  const inv = makeBaseInvoice({
    subtotal: 517.5,
    total_amount: 517.5,
    paid_amount: 517.5,
    invoice_items: [
      ...makeBaseInvoice().invoice_items,
      {
        id: 'it-5',
        invoice_id: 'inv-1',
        order_item_id: 'oi-5',
        menu_item_id: 'm-5',
        item_name_snapshot: 'Dal Tadka',
        notes_snapshot: 'Less spicy, no garlic',
        billing_category: 'food',
        unit_snapshot: 'plate',
        unit_price: 75,
        cost_price_snapshot: null,
        tax_percent: 0,
        quantity: 1.5,
        line_subtotal: 112.5,
        line_tax: 0,
        line_total: 112.5,
      },
    ],
  });

  const text = fmt.buildThermalReceiptText(inv, 80);
  assert.match(text, /FOOD/);
  assert.match(text, /Dal Tadka\s+1\.5\s+75\s+112\.50/);
  assert.match(text, /Note: Less spicy, no garlic/);
  assert.match(text, /Rs\. 517\.50/);

  const html = await fmt.buildPrintableInvoiceHtml(inv, 80);
  assert.match(html, /Note: Less spicy, no garlic/);
  assert.match(html, />1\.5</);
});

test('Thermal Receipt: Discount + GST + Service Charge breakdown and GSTIN conditional display', async () => {
  const base = makeBaseInvoice();
  const inv = makeBaseInvoice({
    subtotal: 405,
    discount_amount: 25,
    discount_reason: 'Loyalty',
    tax_amount: 20.25,
    service_charge_amount: 19,
    total_amount: 419.25,
    paid_amount: 300,
    balance_amount: 119.25,
    status: 'partially_paid',
    business_snapshot: {
      ...base.business_snapshot,
      gstin: '27AAACH7409R1Z2',
    },
  });

  const html = await fmt.buildPrintableInvoiceHtml(inv, 80);
  assert.match(html, /GSTIN: 27AAACH7409R1Z2/);
  assert.match(html, /Discount \(Loyalty\)/);
  assert.match(html, /-₹25\.00/);
  assert.match(html, /CGST/);
  assert.match(html, /SGST/);
  assert.match(html, /Service Charge/);
  assert.match(html, /₹19\.00/);
  assert.match(html, /Balance Due \(<strong>Baki<\/strong>\)/);
  assert.match(html, /₹119\.25/);
});

test('Thermal Receipt: Reprinted bill stamps REPRINT and preserves original bill values', async () => {
  const inv = makeBaseInvoice({ print_count: 2 });
  const text = fmt.buildThermalReceiptText(inv, 80);
  assert.match(text, /\*\*\* REPRINT \*\*\*/);
  assert.match(text, /Bill No: 61462/);

  const html = await fmt.buildPrintableInvoiceHtml(inv, 80, { isReprint: true });
  assert.match(html, /class="reprint-tag">REPRINT</);
  assert.match(html, /₹405\.00/);
});

test('Thermal Receipt: Long item names wrap cleanly inside both 58mm (32 cols) and 80mm (48 cols)', async () => {
  const longName = 'Special Chef Signature Mughlai Paneer Tikka Biryani Family Handi';
  const inv = makeBaseInvoice({
    subtotal: 599,
    total_amount: 599,
    paid_amount: 599,
    invoice_items: [
      {
        id: 'it-long',
        invoice_id: 'inv-1',
        order_item_id: 'oi-long',
        menu_item_id: 'm-long',
        item_name_snapshot: longName,
        billing_category: 'food',
        unit_snapshot: 'handi',
        unit_price: 599,
        cost_price_snapshot: null,
        tax_percent: 0,
        quantity: 1,
        line_subtotal: 599,
        line_tax: 0,
        line_total: 599,
      },
    ],
  });

  for (const widthMm of [58, 80]) {
    const maxCols = widthMm === 58 ? 32 : 48;
    const text = fmt.buildThermalReceiptText(inv, widthMm);
    const lines = text.split('\n');
    for (const line of lines) {
      assert.ok(
        line.length <= maxCols,
        `Line exceeds ${maxCols} chars for ${widthMm}mm: (${line.length}) "${line}"`
      );
    }
    const html = await fmt.buildPrintableInvoiceHtml(inv, widthMm);
    assert.match(html, new RegExp(`size: ${widthMm}mm auto;`));
    assert.match(html, /margin: 0mm;/);
    assert.match(html, /break-inside: avoid;/);
  }
});

test('Migration 0021: Blocks cancelled orders, adds reprint tracking RPC, and revokes anon', () => {
  const m21 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040021_thermal_receipt_system.sql'),
    'utf8'
  );
  assert.match(m21, /Cannot bill a cancelled order/);
  assert.match(m21, /CREATE OR REPLACE FUNCTION public\.record_invoice_print/);
  assert.match(m21, /REVOKE ALL ON FUNCTION public\.record_invoice_print\(uuid, uuid\) FROM PUBLIC, anon;/);
  assert.match(m21, /GRANT EXECUTE ON FUNCTION public\.record_invoice_print\(uuid, uuid\) TO authenticated;/);
  assert.match(m21, /REVOKE ALL ON FUNCTION public\.open_table_with_order/);
});

test('Migration 0022: Enforces gst_enabled & discount_enabled per hotel cleanly', () => {
  const m22 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040022_gst_discount_toggles.sql'),
    'utf8'
  );
  assert.match(m22, /ADD COLUMN IF NOT EXISTS gst_enabled boolean NOT NULL DEFAULT true/);
  assert.match(m22, /ADD COLUMN IF NOT EXISTS discount_enabled boolean NOT NULL DEFAULT true/);
  assert.match(m22, /Discounts are disabled for this hotel/);
  assert.match(m22, /REVOKE ALL ON FUNCTION public\.admin_update_business_invoice_config\(/);
  assert.match(m22, /GRANT EXECUTE ON FUNCTION public\.admin_update_business_invoice_config\(/);

  const invoiceEditor = fs.readFileSync(
    path.join(ROOT, 'src/pages/admin/InvoiceEditorPage.tsx'),
    'utf8'
  );
  assert.match(invoiceEditor, /Calculate GST/);
  assert.match(invoiceEditor, /Allow Bill Discount/);
  assert.match(invoiceEditor, /Allow Baki \(Bill is Pending\)/);
});

test('Migration 0023 & POS Billing: Supports Baki (Bill Payment is Pending) in payment methods & Admin toggle', () => {
  const m23 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040023_baki_pending_option.sql'),
    'utf8'
  );
  assert.match(m23, /ADD COLUMN IF NOT EXISTS baki_enabled boolean NOT NULL DEFAULT true/);
  assert.match(m23, /ADD COLUMN IF NOT EXISTS is_baki boolean NOT NULL DEFAULT false/);
  assert.match(m23, /CREATE OR REPLACE FUNCTION public\.mark_invoice_as_baki/);
  assert.match(m23, /p_baki_enabled boolean DEFAULT true/);
  assert.match(m23, /Baki \(pending bill\) option is disabled for this hotel/);
  assert.match(m23, /REVOKE ALL ON FUNCTION public\.mark_invoice_as_baki\(/);
  assert.match(m23, /REVOKE ALL ON FUNCTION public\.admin_update_business_invoice_config\(/);

  const billingPage = fs.readFileSync(path.join(ROOT, 'src/pages/billing/BillingPage.tsx'), 'utf8');
  assert.match(billingPage, /Baki \(Bill Payment is Pending\)/);
  assert.match(billingPage, /Online \/ UPI/);
  assert.match(billingPage, /bakiEnabled/);
});

test('Receipt Image Sharing: Shares PNG image directly without text fallback', () => {
  const receiptImg = fs.readFileSync(path.join(ROOT, 'src/utils/receiptImage.ts'), 'utf8');
  assert.match(receiptImg, /captureReceiptElementAsPngBlob/);
  assert.match(receiptImg, /shareReceiptImage/);
  assert.match(receiptImg, /image\/png/);
  assert.match(receiptImg, /navigator\.share\(\{\s*files:\s*\[file\]/);

  const previewModal = fs.readFileSync(
    path.join(ROOT, 'src/components/billing/ReceiptPreviewModal.tsx'),
    'utf8'
  );
  assert.match(previewModal, /shareReceiptImage/);
  assert.doesNotMatch(previewModal, /buildThermalReceiptText/);
});

test('Bill Display Rules: Shows only bill counting number and hides owner waiter name', async () => {
  assert.equal(fmt.formatBillCountNumber('RP-2612-0001'), '1');
  assert.equal(fmt.formatBillCountNumber('RP-F-2612-0042'), '42');
  assert.equal(fmt.formatBillCountNumber('61462'), '61462');

  const invOwnerGenerated = makeBaseInvoice({
    invoice_number: 'RP-2612-0007',
    waiter_name_snapshot: 'Ramesh Patil',
    hide_waiter: true,
  });
  const text1 = fmt.buildThermalReceiptText(invOwnerGenerated, 80);
  assert.match(text1, /Bill No: 7\b/);
  assert.doesNotMatch(text1, /RP-2612-0007/);
  assert.doesNotMatch(text1, /Waiter:/);

  const invOwnerSnapshot = makeBaseInvoice({
    invoice_number: 'RP-F-2612-0012',
    waiter_name_snapshot: 'Ramesh Patil',
    business_snapshot: {
      ...makeBaseInvoice().business_snapshot,
      owner_name: 'Ramesh Patil',
    },
  });
  const html2 = await fmt.buildPrintableInvoiceHtml(invOwnerSnapshot, 80);
  assert.match(html2, /Bill No: 12</);
  assert.doesNotMatch(html2, /RP-F-2612-0012/);
  assert.doesNotMatch(html2, /Waiter:/);

  const m24 = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/202612040024_skip_owner_waiter_on_bills.sql'),
    'utf8'
  );
  assert.match(m24, /CASE WHEN v_caller_role = 'owner'::public\.app_role THEN NULL ELSE auth\.uid\(\) END/);
  assert.match(m24, /v_caller_role <> 'owner'::public\.app_role/);
});
