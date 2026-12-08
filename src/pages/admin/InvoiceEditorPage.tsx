import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  Eye,
  Printer,
  ReceiptText,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import {
  fetchAdminBusinesses,
  fetchAdminBusinessInvoiceConfig,
  updateAdminBusinessInvoiceConfig,
  uploadBusinessLogo,
} from '@/services/superAdminService';
import type { BillScope, Invoice, InvoiceTemplateConfig } from '@/types/pos';
import {
  buildPrintableInvoiceHtml,
  buildThermalReceiptText,
  DEFAULT_INVOICE_TEMPLATE,
  resolveInvoiceTemplate,
} from '@/utils/receiptFormatter';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

export function InvoiceEditorPage() {
  const { businessId: routeBusinessId } = useParams<{ businessId?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const businessesQuery = useQuery({
    queryKey: ['admin-businesses'],
    queryFn: fetchAdminBusinesses,
  });

  const businesses = useMemo(() => businessesQuery.data ?? [], [businessesQuery.data]);
  const [selectedBusinessId, setSelectedBusinessId] = useState<string>(routeBusinessId ?? '');

  useEffect(() => {
    if (routeBusinessId) {
      setSelectedBusinessId(routeBusinessId);
    } else if (!selectedBusinessId && businesses.length > 0) {
      setSelectedBusinessId(businesses[0].id);
    }
  }, [routeBusinessId, businesses, selectedBusinessId]);

  const configQuery = useQuery({
    queryKey: ['admin-invoice-config', selectedBusinessId],
    queryFn: () => fetchAdminBusinessInvoiceConfig(selectedBusinessId),
    enabled: Boolean(selectedBusinessId),
  });

  // Form State — Header Info
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [villageCity, setVillageCity] = useState('');
  const [district, setDistrict] = useState('');
  const [stateName, setStateName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [fssai, setFssai] = useState('');
  const [excise, setExcise] = useState('');
  const [logoUrl, setLogoUrl] = useState('');

  // Form State — Prefixes & Taxes
  const [prefixFood, setPrefixFood] = useState('RP-F');
  const [prefixLiquor, setPrefixLiquor] = useState('RP-L');
  const [prefixCombined, setPrefixCombined] = useState('RP');
  const [foodTax, setFoodTax] = useState('5');
  const [liquorTax, setLiquorTax] = useState('0');
  const [pricesIncludeTax, setPricesIncludeTax] = useState(false);
  const [allowCombinedBill, setAllowCombinedBill] = useState(true);
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);
  const [footerNote, setFooterNote] = useState('');

  // Form State — What appears on the Invoice
  const [tpl, setTpl] = useState<Required<InvoiceTemplateConfig>>(DEFAULT_INVOICE_TEMPLATE);

  // Live Preview Controls
  const [previewScope, setPreviewScope] = useState<BillScope>('combined');
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!configQuery.data) return;
    const { business, settings } = configQuery.data;
    setName(business.name ?? '');
    setLegalName(business.legal_name ?? '');
    setAddressLine(business.address_line ?? '');
    setVillageCity(business.village_city ?? '');
    setDistrict(business.district ?? '');
    setStateName(business.state ?? '');
    setPhone(business.phone ?? '');
    setGstin(business.gstin ?? '');
    setFssai(business.fssai_license ?? '');
    setExcise(business.excise_license ?? '');
    setLogoUrl(business.logo_url ?? '');

    setPrefixFood(settings?.invoice_prefix_food ?? 'RP-F');
    setPrefixLiquor(settings?.invoice_prefix_liquor ?? 'RP-L');
    setPrefixCombined(settings?.invoice_prefix_combined ?? 'RP');
    setFoodTax(String(settings?.default_food_tax_percent ?? 5));
    setLiquorTax(String(settings?.default_liquor_tax_percent ?? 0));
    setPricesIncludeTax(Boolean(settings?.prices_include_tax));
    setAllowCombinedBill(settings?.allow_combined_food_liquor_bill ?? true);
    setPaperWidth(settings?.receipt_paper_width_mm === 58 ? 58 : 80);
    setFooterNote(settings?.receipt_footer_note ?? '');
    setTpl(resolveInvoiceTemplate(settings?.invoice_template));
    setFeedback(null);
    setErrorMsg(null);
  }, [configQuery.data]);

  const updateTpl = <K extends keyof InvoiceTemplateConfig>(
    key: K,
    val: Required<InvoiceTemplateConfig>[K]
  ) => {
    setTpl((prev) => ({ ...prev, [key]: val }));
  };

  const handleSelectBusiness = (nextId: string) => {
    setSelectedBusinessId(nextId);
    navigate(`/admin/businesses/${nextId}/invoice`);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedBusinessId) return;
    setUploadingLogo(true);
    setErrorMsg(null);
    try {
      const publicUrl = await uploadBusinessLogo(file, selectedBusinessId);
      setLogoUrl(publicUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to upload logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBusinessId || !name.trim()) return;
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await updateAdminBusinessInvoiceConfig({
        businessId: selectedBusinessId,
        name: name.trim(),
        legalName,
        addressLine,
        villageCity,
        district,
        state: stateName,
        phone,
        gstin,
        fssaiLicense: fssai,
        exciseLicense: excise,
        logoUrl,
        invoicePrefixFood: prefixFood.trim() || 'RP-F',
        invoicePrefixLiquor: prefixLiquor.trim() || 'RP-L',
        invoicePrefixCombined: prefixCombined.trim() || 'RP',
        defaultFoodTaxPercent: Number(foodTax) || 0,
        defaultLiquorTaxPercent: Number(liquorTax) || 0,
        pricesIncludeTax,
        allowCombinedFoodLiquorBill: allowCombinedBill,
        receiptPaperWidthMm: paperWidth,
        receiptFooterNote: footerNote,
        invoiceTemplate: tpl,
      });

      queryClient.invalidateQueries({ queryKey: ['admin-invoice-config', selectedBusinessId] });
      queryClient.invalidateQueries({ queryKey: ['admin-business-detail', selectedBusinessId] });
      queryClient.invalidateQueries({ queryKey: ['admin-businesses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
      setFeedback(`Invoice layout & billing configuration saved for ${name.trim()}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save invoice settings.');
    } finally {
      setSaving(false);
    }
  };

  // Sample Invoice matching exact live editor state
  const previewInvoice: Invoice = useMemo(() => {
    const foodPct = Math.max(0, Number(foodTax) || 0);
    const liquorPct = Math.max(0, Number(liquorTax) || 0);
    const items = [
      ...(previewScope !== 'liquor'
        ? [
            {
              id: 'sample-1',
              invoice_id: 'preview',
              order_item_id: null,
              menu_item_id: 'sample-menu-1',
              item_name_snapshot: 'Paneer Tikka Masala',
              billing_category: 'food' as const,
              unit_snapshot: 'plate',
              unit_price: 260,
              cost_price_snapshot: null,
              tax_percent: foodPct,
              quantity: 2,
              line_subtotal: 520,
              line_tax: Number(((520 * foodPct) / 100).toFixed(2)),
              line_total: Number((520 + (520 * foodPct) / 100).toFixed(2)),
            },
            {
              id: 'sample-2',
              invoice_id: 'preview',
              order_item_id: null,
              menu_item_id: 'sample-menu-2',
              item_name_snapshot: 'Butter Garlic Naan',
              billing_category: 'food' as const,
              unit_snapshot: 'pc',
              unit_price: 60,
              cost_price_snapshot: null,
              tax_percent: foodPct,
              quantity: 4,
              line_subtotal: 240,
              line_tax: Number(((240 * foodPct) / 100).toFixed(2)),
              line_total: Number((240 + (240 * foodPct) / 100).toFixed(2)),
            },
          ]
        : []),
      ...(previewScope !== 'food'
        ? [
            {
              id: 'sample-3',
              invoice_id: 'preview',
              order_item_id: null,
              menu_item_id: 'sample-menu-3',
              item_name_snapshot: 'Kingfisher Ultra 650ml',
              billing_category: 'liquor' as const,
              unit_snapshot: 'btl',
              unit_price: 320,
              cost_price_snapshot: null,
              tax_percent: liquorPct,
              quantity: 2,
              line_subtotal: 640,
              line_tax: Number(((640 * liquorPct) / 100).toFixed(2)),
              line_total: Number((640 + (640 * liquorPct) / 100).toFixed(2)),
            },
          ]
        : []),
    ];

    const subtotal = items.reduce((s, it) => s + it.line_subtotal, 0);
    const taxAmount = Number(items.reduce((s, it) => s + it.line_tax, 0).toFixed(2));
    const discountAmount = 50;
    const totalAmount = Math.max(Number((subtotal + taxAmount - discountAmount).toFixed(2)), 0);
    const prefix =
      previewScope === 'food'
        ? prefixFood || 'RP-F'
        : previewScope === 'liquor'
          ? prefixLiquor || 'RP-L'
          : prefixCombined || 'RP';

    return {
      id: 'preview',
      business_id: selectedBusinessId || 'preview',
      order_id: 'preview-ord',
      customer_id: 'preview-cust',
      invoice_number: `${prefix}-2026-0042`,
      bill_scope: previewScope,
      status: 'paid',
      subtotal,
      discount_amount: discountAmount,
      discount_reason: 'VIP Guest',
      tax_amount: taxAmount,
      total_amount: totalAmount,
      paid_amount: totalAmount,
      balance_amount: 0,
      table_number_snapshot: '04',
      business_snapshot: {
        name: name || 'Sample Hotel',
        legal_name: legalName || null,
        logo_url: logoUrl || null,
        address_line: addressLine || 'Main Road',
        village_city: villageCity || 'Pune',
        district: district || 'Pune',
        state: stateName || 'Maharashtra',
        phone: phone || '+91 98XXXXXXXX',
        gstin: gstin || null,
        fssai_license: fssai || null,
        excise_license: excise || null,
        paper_width_mm: paperWidth,
        footer_note: footerNote || null,
        invoice_template: tpl,
      },
      issued_at: new Date().toISOString(),
      issued_by: 'admin',
      cancelled_at: null,
      cancellation_reason: null,
      invoice_items: items,
      customer: { id: 'c1', full_name: 'Rahul Sharma', phone: '9876543210' },
      order: { id: 'o1', order_number: 'ORD-042', order_type: 'dine_in' },
    };
  }, [
    selectedBusinessId,
    previewScope,
    name,
    legalName,
    logoUrl,
    addressLine,
    villageCity,
    district,
    stateName,
    phone,
    gstin,
    fssai,
    excise,
    paperWidth,
    footerNote,
    prefixFood,
    prefixLiquor,
    prefixCombined,
    foodTax,
    liquorTax,
    tpl,
  ]);

  const previewText = useMemo(
    () => buildThermalReceiptText(previewInvoice, paperWidth),
    [previewInvoice, paperWidth]
  );

  const handlePrintSample = () => {
    const html = buildPrintableInvoiceHtml(previewInvoice, paperWidth);
    const win = window.open('', '_blank', 'width=420,height=680');
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  };

  return (
    <div className="space-y-6">
      {/* Header & Hotel Selector */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() =>
              navigate(
                selectedBusinessId ? `/admin/businesses/${selectedBusinessId}` : '/admin'
              )
            }
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <ReceiptText className="h-6 w-6 text-primary" />
              Hotel Invoice Designer &amp; Settings
            </h1>
            <p className="text-sm text-muted-foreground">
              Choose which business details, taxes, licenses, sections, and custom text appear on
              each hotel&apos;s generated bills.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-[240px]">
            <Select
              aria-label="Select Hotel or Business"
              value={selectedBusinessId}
              onChange={(e) => handleSelectBusiness(e.target.value)}
            >
              {businesses.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.village_city})
                </option>
              ))}
            </Select>
          </div>
          {selectedBusinessId && (
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate(`/admin/businesses/${selectedBusinessId}`)}
            >
              Business Details
            </Button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {errorMsg}
        </div>
      )}

      {configQuery.isLoading ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          Loading hotel invoice settings...
        </div>
      ) : (
        <form onSubmit={handleSave} className="grid gap-6 lg:grid-cols-12">
          {/* LEFT: Configuration Form (7 cols) */}
          <div className="space-y-6 lg:col-span-7">
            {/* 1. Header Identity & Fields to Display */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Building2 className="h-5 w-5 text-primary" />
                  1. Business Info &amp; Licenses on Invoice
                </CardTitle>
                <CardDescription>
                  Edit details printed at the top of the bill and toggle each field on or off.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Hotel / Display Name *</Label>
                    <Input required value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Legal Name</Label>
                    <Input
                      value={legalName}
                      onChange={(e) => setLegalName(e.target.value)}
                      placeholder="Optional registered legal entity"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Address Line</Label>
                    <Input
                      value={addressLine}
                      onChange={(e) => setAddressLine(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>City / Town</Label>
                    <Input
                      value={villageCity}
                      onChange={(e) => setVillageCity(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>District</Label>
                    <Input value={district} onChange={(e) => setDistrict(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Phone on Bill</Label>
                    <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>GSTIN</Label>
                    <Input
                      value={gstin}
                      onChange={(e) => setGstin(e.target.value)}
                      placeholder="27XXXXX..."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>FSSAI License</Label>
                    <Input value={fssai} onChange={(e) => setFssai(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>State Excise / Bar License</Label>
                    <Input value={excise} onChange={(e) => setExcise(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Business Logo (for Print / PDF Invoice)</Label>
                    <div className="flex gap-2">
                      <Input
                        value={logoUrl}
                        onChange={(e) => setLogoUrl(e.target.value)}
                        placeholder="https://... (optional)"
                      />
                      <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-secondary">
                        <Upload className="h-3.5 w-3.5" />
                        {uploadingLogo ? '...' : 'Upload'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="hidden"
                          onChange={handleLogoUpload}
                          disabled={uploadingLogo}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Visibility Toggles */}
                <div className="grid gap-2.5 border-t pt-4 sm:grid-cols-2">
                  {[
                    { key: 'show_logo' as const, label: 'Show Logo (Print / HTML)' },
                    { key: 'show_legal_name' as const, label: 'Show Legal Name' },
                    { key: 'show_address' as const, label: 'Show Street Address' },
                    { key: 'show_city_line' as const, label: 'Show City & District' },
                    { key: 'show_phone' as const, label: 'Show Phone Number' },
                    { key: 'show_gstin' as const, label: 'Show GSTIN Number' },
                    { key: 'show_fssai' as const, label: 'Show FSSAI License' },
                    { key: 'show_excise' as const, label: 'Show Excise (Bar/Combined)' },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium"
                    >
                      <span>{item.label}</span>
                      <Switch
                        checked={Boolean(tpl[item.key])}
                        onCheckedChange={(v) => updateTpl(item.key, v)}
                      />
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* 2. Prefixes, Taxes & Paper Width */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <SlidersHorizontal className="h-5 w-5 text-primary" />
                  2. Prefixes, Taxes &amp; Billing Rules
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label>Food Bill Prefix</Label>
                  <Input value={prefixFood} onChange={(e) => setPrefixFood(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Liquor Bill Prefix</Label>
                  <Input value={prefixLiquor} onChange={(e) => setPrefixLiquor(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Combined Bill Prefix</Label>
                  <Input
                    value={prefixCombined}
                    onChange={(e) => setPrefixCombined(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Default Food Tax (%)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={foodTax}
                    onChange={(e) => setFoodTax(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Default Liquor Tax (%)</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={liquorTax}
                    onChange={(e) => setLiquorTax(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Thermal Paper Size</Label>
                  <Select
                    value={String(paperWidth)}
                    onChange={(e) => setPaperWidth(Number(e.target.value) === 58 ? 58 : 80)}
                  >
                    <option value="80">80mm (48 cols)</option>
                    <option value="58">58mm (32 cols)</option>
                  </Select>
                </div>

                <div className="flex items-center justify-between rounded-lg border p-3 text-xs font-medium sm:col-span-3">
                  <span>Menu Prices Already Include Tax (Inclusive GST)</span>
                  <Switch checked={pricesIncludeTax} onCheckedChange={setPricesIncludeTax} />
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3 text-xs font-medium sm:col-span-3">
                  <span>Allow Combined Food + Liquor Bills</span>
                  <Switch checked={allowCombinedBill} onCheckedChange={setAllowCombinedBill} />
                </div>
              </CardContent>
            </Card>

            {/* 3. Custom Header, Line Items & Footer Controls */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ReceiptText className="h-5 w-5 text-primary" />
                  3. Invoice Sections &amp; Custom Lines
                </CardTitle>
                <CardDescription>
                  Choose extra titles, item/tax breakdown style, and footer messages.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Top Bill Title (Optional)</Label>
                    <Input
                      value={tpl.header_title}
                      onChange={(e) => updateTpl('header_title', e.target.value)}
                      placeholder="e.g., TAX INVOICE or RESTAURANT BILL"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Sub-Header Tagline (Optional)</Label>
                    <Input
                      value={tpl.custom_header_note}
                      onChange={(e) => updateTpl('custom_header_note', e.target.value)}
                      placeholder="e.g., AC Family Dining & Permit Room"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tax Display Format</Label>
                    <Select
                      value={tpl.tax_label_mode}
                      onChange={(e) =>
                        updateTpl(
                          'tax_label_mode',
                          e.target.value === 'gst_single' ? 'gst_single' : 'cgst_sgst'
                        )
                      }
                    >
                      <option value="cgst_sgst">Split CGST + SGST lines</option>
                      <option value="gst_single">Single GST total line</option>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Thank You Line</Label>
                    <Input
                      value={tpl.thank_you_text}
                      onChange={(e) => updateTpl('thank_you_text', e.target.value)}
                      placeholder="*** Thank You ***"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Receipt Footer Note</Label>
                    <Input
                      value={footerNote}
                      onChange={(e) => setFooterNote(e.target.value)}
                      placeholder="Thank you for visiting! Visit again."
                    />
                  </div>
                </div>

                <div className="grid gap-2.5 border-t pt-4 sm:grid-cols-2">
                  {[
                    { key: 'show_table_or_order' as const, label: 'Show Table / Order Type' },
                    { key: 'show_customer_details' as const, label: 'Show Guest Name & Phone' },
                    {
                      key: 'show_item_rate_breakdown' as const,
                      label: 'Show Rate Breakdown (2x260.00)',
                    },
                    { key: 'show_tax_breakdown' as const, label: 'Show Tax Breakdown' },
                    { key: 'show_discount_line' as const, label: 'Show Discount Row' },
                    {
                      key: 'show_payment_status' as const,
                      label: 'Show Paid / Balance / Status',
                    },
                    { key: 'show_footer_note' as const, label: 'Show Receipt Footer Note' },
                    { key: 'show_powered_by' as const, label: 'Show "Powered by Techflow Pilot"' },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium"
                    >
                      <span>{item.label}</span>
                      <Switch
                        checked={Boolean(tpl[item.key])}
                        onCheckedChange={(v) => updateTpl(item.key, v)}
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap justify-between gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => setTpl(DEFAULT_INVOICE_TEMPLATE)}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Reset Layout Defaults
                  </Button>
                  <Button type="submit" disabled={saving || uploadingLogo} className="gap-1.5">
                    <Save className="h-4 w-4" />
                    {saving ? 'Saving Invoice Setup...' : 'Save Invoice Configuration'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* RIGHT: Live Thermal Invoice Preview (5 cols) */}
          <div className="lg:col-span-5">
            <Card className="lg:sticky lg:top-20">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Eye className="h-4 w-4 text-primary" />
                      Live Invoice Preview
                    </CardTitle>
                    <CardDescription>Updates instantly as you toggle fields.</CardDescription>
                  </div>
                  <Badge variant="outline">{paperWidth}mm</Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="inline-flex rounded-lg border bg-secondary/40 p-1">
                    {(['combined', 'food', 'liquor'] as const).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => setPreviewScope(sc)}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors',
                          previewScope === sc
                            ? 'bg-primary text-primary-foreground'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {sc}
                      </button>
                    ))}
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={handlePrintSample}
                  >
                    <Printer className="h-3.5 w-3.5" />
                    Test Print
                  </Button>
                </div>
              </CardHeader>

              <CardContent>
                <div className="flex flex-col items-center rounded-xl border bg-slate-100 p-4 dark:bg-slate-900">
                  {tpl.show_logo && logoUrl && (
                    <img
                      src={logoUrl}
                      alt={name || 'Logo'}
                      className="mb-2 max-h-12 max-w-[120px] rounded object-contain bg-white p-1"
                    />
                  )}
                  <pre
                    className={cn(
                      'overflow-x-auto rounded-lg border bg-white p-3 font-mono text-[11px] leading-snug text-slate-950 shadow-sm',
                      paperWidth === 58 ? 'w-[240px]' : 'w-[340px]'
                    )}
                  >
                    {previewText}
                  </pre>
                </div>
              </CardContent>
            </Card>
          </div>
        </form>
      )}
    </div>
  );
}
