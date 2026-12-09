import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Building2,
  Clock3,
  Eye,
  Pencil,
  Percent,
  Printer,
  ReceiptText,
  Save,
  Tag,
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
  DEFAULT_INVOICE_TEMPLATE,
  resolveInvoiceTemplate,
} from '@/utils/receiptFormatter';
import { downloadThermalReceiptPdf } from '@/utils/receiptPdf';
import { printHtmlViaHiddenFrame } from '@/utils/receiptPrint';
import { ThermalReceiptView } from '@/components/billing/ThermalReceiptView';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) return msg;
  }
  return fallback;
}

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

  // Hotel Information shown on Receipt
  const [name, setName] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [villageCity, setVillageCity] = useState('');
  const [district, setDistrict] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [upiId, setUpiId] = useState('');
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);
  const [footerNote, setFooterNote] = useState('');

  // Two Main Controls: Calculate GST & Allow Discount
  const [gstEnabled, setGstEnabled] = useState(true);
  const [foodTax, setFoodTax] = useState('5');
  const [liquorTax, setLiquorTax] = useState('0');
  const [pricesIncludeTax, setPricesIncludeTax] = useState(false);
  const [taxLabelMode, setTaxLabelMode] = useState<'cgst_sgst' | 'gst_single'>('cgst_sgst');
  const [discountEnabled, setDiscountEnabled] = useState(true);
  const [bakiEnabled, setBakiEnabled] = useState(true);
  const [showLogo, setShowLogo] = useState(false);

  // Preserved background business settings (not shown as extra clutter)
  const [preserved, setPreserved] = useState<{
    legalName: string;
    fssai: string;
    excise: string;
    prefixFood: string;
    prefixLiquor: string;
    prefixCombined: string;
    serviceChargePct: number;
    allowCombinedBill: boolean;
    upiPayeeName: string;
    upiQrUrl: string;
    tpl: Required<InvoiceTemplateConfig>;
  }>({
    legalName: '',
    fssai: '',
    excise: '',
    prefixFood: 'RP-F',
    prefixLiquor: 'RP-L',
    prefixCombined: 'RP',
    serviceChargePct: 0,
    allowCombinedBill: true,
    upiPayeeName: '',
    upiQrUrl: '',
    tpl: DEFAULT_INVOICE_TEMPLATE,
  });

  // Live Preview & Edit Mode Controls
  const [editingHotelInfo, setEditingHotelInfo] = useState(false);
  const [previewScope, setPreviewScope] = useState<BillScope>('food');
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedBusiness = useMemo(
    () => businesses.find((b) => b.id === selectedBusinessId) ?? null,
    [businesses, selectedBusinessId]
  );

  // Immediately pre-fill selected hotel's known directory details cleanly
  useEffect(() => {
    if (!selectedBusiness) return;
    setName(selectedBusiness.name ?? '');
    setAddressLine(selectedBusiness.address_line ?? '');
    setVillageCity(selectedBusiness.village_city ?? '');
    setDistrict(selectedBusiness.district ?? '');
    setStateName(selectedBusiness.state ?? '');
    setPincode(selectedBusiness.pincode ?? '');
    setPhone(selectedBusiness.phone ?? '');
    setLogoUrl(selectedBusiness.logo_url ?? '');
    setEditingHotelInfo(false);
  }, [selectedBusiness]);

  useEffect(() => {
    if (!configQuery.data) return;
    const { business, settings } = configQuery.data;
    const resolvedTpl = resolveInvoiceTemplate(settings?.invoice_template);

    setName(business.name ?? '');
    setAddressLine(business.address_line ?? '');
    setVillageCity(business.village_city ?? '');
    setDistrict(business.district ?? '');
    setStateName(business.state ?? '');
    setPincode(business.pincode ?? '');
    setPhone(business.phone ?? '');
    setGstin(business.gstin ?? '');
    setLogoUrl(business.logo_url ?? '');
    setUpiId(settings?.upi_id ?? '');
    setPaperWidth(settings?.receipt_paper_width_mm === 58 ? 58 : 80);
    setFooterNote(settings?.receipt_footer_note ?? '');

    const isGstOn = settings?.gst_enabled ?? true;
    const isDiscountOn = settings?.discount_enabled ?? true;
    const isBakiOn = settings?.baki_enabled ?? true;
    setGstEnabled(isGstOn);
    setFoodTax(String(settings?.default_food_tax_percent ?? (isGstOn ? 5 : 0)));
    setLiquorTax(String(settings?.default_liquor_tax_percent ?? 0));
    setPricesIncludeTax(Boolean(settings?.prices_include_tax));
    setTaxLabelMode(resolvedTpl.tax_label_mode);
    setDiscountEnabled(isDiscountOn);
    setBakiEnabled(isBakiOn);
    setShowLogo(Boolean(resolvedTpl.show_logo));

    setPreserved({
      legalName: business.legal_name ?? '',
      fssai: business.fssai_license ?? '',
      excise: business.excise_license ?? '',
      prefixFood: settings?.invoice_prefix_food ?? 'RP-F',
      prefixLiquor: settings?.invoice_prefix_liquor ?? 'RP-L',
      prefixCombined: settings?.invoice_prefix_combined ?? 'RP',
      serviceChargePct: Number(settings?.service_charge_percent ?? 0),
      allowCombinedBill: settings?.allow_combined_food_liquor_bill ?? true,
      upiPayeeName: settings?.upi_payee_name ?? '',
      upiQrUrl: settings?.upi_qr_url ?? '',
      tpl: resolvedTpl,
    });

    setFeedback(null);
    setErrorMsg(null);
  }, [configQuery.data]);

  const handleSelectBusiness = (nextId: string) => {
    setSelectedBusinessId(nextId);
    setEditingHotelInfo(false);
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
      setShowLogo(true);
    } catch (err) {
      setErrorMsg(getErrorMessage(err, 'Unable to upload logo.'));
    } finally {
      setUploadingLogo(false);
    }
  };

  const activeTemplate: InvoiceTemplateConfig = useMemo(
    () => ({
      ...preserved.tpl,
      show_logo: showLogo,
      show_gstin: gstEnabled,
      show_tax_breakdown: gstEnabled,
      tax_label_mode: taxLabelMode,
      show_discount_line: discountEnabled,
    }),
    [preserved.tpl, showLogo, gstEnabled, taxLabelMode, discountEnabled]
  );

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
        legalName: preserved.legalName,
        addressLine,
        villageCity,
        district,
        state: stateName,
        pincode,
        phone,
        gstin,
        fssaiLicense: preserved.fssai,
        exciseLicense: preserved.excise,
        logoUrl,
        invoicePrefixFood: preserved.prefixFood || 'RP-F',
        invoicePrefixLiquor: preserved.prefixLiquor || 'RP-L',
        invoicePrefixCombined: preserved.prefixCombined || 'RP',
        defaultFoodTaxPercent: gstEnabled ? Math.max(0, Number(foodTax) || 0) : 0,
        defaultLiquorTaxPercent: gstEnabled ? Math.max(0, Number(liquorTax) || 0) : 0,
        gstEnabled,
        discountEnabled,
        bakiEnabled,
        serviceChargePercent: preserved.serviceChargePct,
        pricesIncludeTax: gstEnabled ? pricesIncludeTax : false,
        allowCombinedFoodLiquorBill: preserved.allowCombinedBill,
        receiptPaperWidthMm: paperWidth,
        receiptFooterNote: footerNote,
        upiId,
        upiPayeeName: preserved.upiPayeeName || name.trim(),
        upiQrUrl: preserved.upiQrUrl,
        invoiceTemplate: activeTemplate,
      });

      queryClient.invalidateQueries({ queryKey: ['admin-invoice-config', selectedBusinessId] });
      queryClient.invalidateQueries({ queryKey: ['admin-business-detail', selectedBusinessId] });
      queryClient.invalidateQueries({ queryKey: ['admin-businesses'] });
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] });
      setFeedback(`Saved invoice settings for ${name.trim()}.`);
    } catch (err) {
      setErrorMsg(getErrorMessage(err, 'Unable to save invoice settings.'));
    } finally {
      setSaving(false);
    }
  };

  // Sample Invoice mirroring live hotel info + GST/Discount toggle states
  const previewInvoice: Invoice = useMemo(() => {
    const foodPct = gstEnabled ? Math.max(0, Number(foodTax) || 0) : 0;
    const liquorPct = gstEnabled ? Math.max(0, Number(liquorTax) || 0) : 0;
    const items = [
      ...(previewScope !== 'liquor'
        ? [
            {
              id: 'sample-1',
              invoice_id: 'preview',
              order_item_id: null,
              menu_item_id: 'sample-menu-1',
              item_name_snapshot: 'Lasooni Methi',
              billing_category: 'food' as const,
              unit_snapshot: 'plate',
              unit_price: 160,
              cost_price_snapshot: null,
              tax_percent: foodPct,
              quantity: 1,
              line_subtotal: 160,
              line_tax: Number(((160 * foodPct) / 100).toFixed(2)),
              line_total: Number((160 + (160 * foodPct) / 100).toFixed(2)),
            },
            {
              id: 'sample-2',
              invoice_id: 'preview',
              order_item_id: null,
              menu_item_id: 'sample-menu-2',
              item_name_snapshot: 'Roti',
              billing_category: 'food' as const,
              unit_snapshot: 'pc',
              unit_price: 17,
              cost_price_snapshot: null,
              tax_percent: foodPct,
              quantity: 5,
              line_subtotal: 85,
              line_tax: Number(((85 * foodPct) / 100).toFixed(2)),
              line_total: Number((85 + (85 * foodPct) / 100).toFixed(2)),
            },
            {
              id: 'sample-3',
              invoice_id: 'preview',
              order_item_id: null,
              menu_item_id: 'sample-menu-3',
              item_name_snapshot: 'Jeera Rice Half',
              billing_category: 'food' as const,
              unit_snapshot: 'plate',
              unit_price: 70,
              cost_price_snapshot: null,
              tax_percent: foodPct,
              quantity: 2,
              line_subtotal: 140,
              line_tax: Number(((140 * foodPct) / 100).toFixed(2)),
              line_total: Number((140 + (140 * foodPct) / 100).toFixed(2)),
            },
            {
              id: 'sample-4',
              invoice_id: 'preview',
              order_item_id: null,
              menu_item_id: 'sample-menu-4',
              item_name_snapshot: 'Mineral Water',
              billing_category: 'food' as const,
              unit_snapshot: 'btl',
              unit_price: 20,
              cost_price_snapshot: null,
              tax_percent: foodPct,
              quantity: 1,
              line_subtotal: 20,
              line_tax: Number(((20 * foodPct) / 100).toFixed(2)),
              line_total: Number((20 + (20 * foodPct) / 100).toFixed(2)),
            },
          ]
        : []),
      ...(previewScope !== 'food'
        ? [
            {
              id: 'sample-5',
              invoice_id: 'preview',
              order_item_id: null,
              menu_item_id: 'sample-menu-5',
              item_name_snapshot: 'Kingfisher Ultra 650ml',
              billing_category: 'liquor' as const,
              unit_snapshot: 'btl',
              unit_price: 320,
              cost_price_snapshot: null,
              tax_percent: liquorPct,
              quantity: 1,
              line_subtotal: 320,
              line_tax: Number(((320 * liquorPct) / 100).toFixed(2)),
              line_total: Number((320 + (320 * liquorPct) / 100).toFixed(2)),
            },
          ]
        : []),
    ];

    const subtotal = items.reduce((s, it) => s + it.line_subtotal, 0);
    const taxAmount = gstEnabled ? Number(items.reduce((s, it) => s + it.line_tax, 0).toFixed(2)) : 0;
    const discountAmount = discountEnabled ? 25 : 0;
    const totalAmount = Math.max(Number((subtotal + taxAmount - discountAmount).toFixed(2)), 0);
    const prefix =
      previewScope === 'food'
        ? preserved.prefixFood || 'RP-F'
        : previewScope === 'liquor'
          ? preserved.prefixLiquor || 'RP-L'
          : preserved.prefixCombined || 'RP';

    return {
      id: 'preview',
      business_id: selectedBusinessId || 'preview',
      order_id: 'preview-ord',
      customer_id: null,
      invoice_number: `${prefix}-61462`,
      bill_scope: previewScope,
      status: 'paid',
      subtotal,
      discount_amount: discountAmount,
      discount_reason: discountEnabled ? 'Guest' : null,
      tax_amount: taxAmount,
      service_charge_amount: 0,
      total_amount: totalAmount,
      paid_amount: totalAmount,
      balance_amount: 0,
      table_number_snapshot: '1',
      covers_snapshot: 1,
      waiter_name_snapshot: 'TANHAJI',
      order_type_snapshot: 'dine_in',
      business_snapshot: {
        name: name || 'HOTEL NAME',
        legal_name: preserved.legalName || null,
        logo_url: logoUrl || null,
        address_line: addressLine || 'Main Road',
        village_city: villageCity || 'City',
        district: district || '',
        state: stateName || 'Maharashtra',
        pincode: pincode || null,
        phone: phone || null,
        gstin: gstEnabled ? gstin || null : null,
        fssai_license: preserved.fssai || null,
        excise_license: preserved.excise || null,
        paper_width_mm: paperWidth,
        upi_id: upiId || null,
        upi_payee_name: preserved.upiPayeeName || name || null,
        upi_qr_url: preserved.upiQrUrl || null,
        footer_note: footerNote || null,
        invoice_template: activeTemplate,
      },
      issued_at: new Date().toISOString(),
      issued_by: 'admin',
      cancelled_at: null,
      cancellation_reason: null,
      invoice_items: items,
      order: { id: 'o1', order_number: 'ORD-0042', order_type: 'dine_in', covers: 1 },
    };
  }, [
    selectedBusinessId,
    previewScope,
    name,
    addressLine,
    villageCity,
    district,
    stateName,
    pincode,
    phone,
    gstin,
    logoUrl,
    paperWidth,
    footerNote,
    upiId,
    gstEnabled,
    foodTax,
    liquorTax,
    discountEnabled,
    activeTemplate,
    preserved,
  ]);

  const handlePrintSample = async () => {
    const html = await buildPrintableInvoiceHtml(previewInvoice, paperWidth);
    await printHtmlViaHiddenFrame(html);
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
              navigate(selectedBusinessId ? `/admin/businesses/${selectedBusinessId}` : '/admin')
            }
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <ReceiptText className="h-6 w-6 text-primary" />
              Hotel Invoice &amp; Bill Settings
            </h1>
            <p className="text-sm text-muted-foreground">
              Manage hotel details shown on the receipt, plus toggle GST and Discount per hotel.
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
      {configQuery.isError && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          Could not load extended invoice settings from Supabase (using selected hotel directory info). Ensure migrations 0019–0022 are applied.
        </div>
      )}

      {configQuery.isLoading && !selectedBusiness ? (
        <div className="py-16 text-center text-sm text-muted-foreground">
          Loading hotel invoice settings...
        </div>
      ) : (
        <form onSubmit={handleSave} className="grid gap-6 lg:grid-cols-12">
          {/* LEFT: Auto-filled Hotel Info (Edit on click) + GST / Discount Controls */}
          <div className="space-y-5 lg:col-span-7">
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Building2 className="h-5 w-5 text-primary" />
                    Hotel Information on Receipt
                  </CardTitle>
                  <CardDescription>
                    Auto-filled from the selected hotel. Click Edit only if you want to change details.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={editingHotelInfo ? 'secondary' : 'outline'}
                  className="shrink-0 gap-1.5"
                  onClick={() => setEditingHotelInfo((v) => !v)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {editingHotelInfo ? 'Done' : 'Edit'}
                </Button>
              </CardHeader>

              {!editingHotelInfo ? (
                <CardContent className="space-y-2.5 text-sm">
                  <div className="rounded-xl border bg-secondary/30 p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-base font-bold">{name || '—'}</span>
                      <Badge variant="outline">{paperWidth}mm</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {[addressLine, villageCity, district, stateName, pincode]
                        .filter(Boolean)
                        .join(', ') || 'No address added'}
                    </p>
                    <div className="grid gap-1.5 pt-1 text-xs sm:grid-cols-2">
                      <div>
                        <span className="text-muted-foreground">Mobile: </span>
                        <span className="font-medium">{phone || 'Not set'}</span>
                      </div>
                      <div>
                        <span className="text-muted-foreground">UPI ID: </span>
                        <span className="font-medium">{upiId || 'Not set'}</span>
                      </div>
                      {gstEnabled && (
                        <div>
                          <span className="text-muted-foreground">GSTIN: </span>
                          <span className="font-medium">{gstin || 'Not set'}</span>
                        </div>
                      )}
                      {footerNote && (
                        <div className="sm:col-span-2">
                          <span className="text-muted-foreground">Footer: </span>
                          <span className="font-medium">{footerNote}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              ) : (
                <CardContent className="grid gap-3.5 sm:grid-cols-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Hotel / Restaurant Name *</Label>
                    <Input required value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label>Address Line</Label>
                    <Input value={addressLine} onChange={(e) => setAddressLine(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>City / Town</Label>
                    <Input value={villageCity} onChange={(e) => setVillageCity(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>District</Label>
                    <Input value={district} onChange={(e) => setDistrict(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>State</Label>
                    <Input value={stateName} onChange={(e) => setStateName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Pincode</Label>
                    <Input value={pincode} onChange={(e) => setPincode(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Mobile / Contact Number</Label>
                    <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Thermal Paper Size</Label>
                    <Select
                      value={String(paperWidth)}
                      onChange={(e) => setPaperWidth(Number(e.target.value) === 58 ? 58 : 80)}
                    >
                      <option value="80">80mm Thermal</option>
                      <option value="58">58mm Thermal</option>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>UPI ID (for Footer QR)</Label>
                    <Input
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="hotel@okaxis (optional)"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Footer Message (Optional)</Label>
                    <Input
                      value={footerNote}
                      onChange={(e) => setFooterNote(e.target.value)}
                      placeholder="e.g. Home Delivery Available"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <div className="flex items-center justify-between">
                      <Label>Hotel Logo (Optional)</Label>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>Show on Bill</span>
                        <Switch checked={showLogo} onCheckedChange={setShowLogo} />
                      </div>
                    </div>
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
                </CardContent>
              )}
            </Card>

            {/* Simple GST, Discount & Baki On/Off Buttons */}
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">GST, Discount &amp; Baki Controls</CardTitle>
                <CardDescription>
                  Turn GST calculation, Bill Discounts, or Baki (Pending Bill) on or off for this hotel.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* 1. Calculate GST Button/Switch */}
                <div className="rounded-xl border p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <Percent className="mt-0.5 h-4 w-4 text-primary shrink-0" />
                      <div>
                        <p className="text-sm font-semibold">Calculate GST</p>
                        <p className="text-xs text-muted-foreground">
                          {gstEnabled
                            ? 'GST tax is calculated on orders & printed on bills.'
                            : 'GST disabled — bills calculate zero tax & hide GSTIN.'}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={gstEnabled ? 'default' : 'outline'}
                      onClick={() => setGstEnabled((v) => !v)}
                    >
                      {gstEnabled ? 'GST: ON' : 'GST: OFF'}
                    </Button>
                  </div>

                  {gstEnabled && (
                    <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label>GSTIN Number</Label>
                        <Input
                          value={gstin}
                          onChange={(e) => setGstin(e.target.value)}
                          placeholder="27XXXXX..."
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Food GST (%)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={foodTax}
                          onChange={(e) => setFoodTax(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Liquor GST (%)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          value={liquorTax}
                          onChange={(e) => setLiquorTax(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>GST Label Format</Label>
                        <Select
                          value={taxLabelMode}
                          onChange={(e) =>
                            setTaxLabelMode(
                              e.target.value === 'gst_single' ? 'gst_single' : 'cgst_sgst'
                            )
                          }
                        >
                          <option value="cgst_sgst">CGST + SGST</option>
                          <option value="gst_single">Single GST Line</option>
                        </Select>
                      </div>
                      <div className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium self-end">
                        <span>Prices Include Tax</span>
                        <Switch checked={pricesIncludeTax} onCheckedChange={setPricesIncludeTax} />
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. Allow Discount Button/Switch */}
                <div className="flex items-center justify-between gap-3 rounded-xl border p-4">
                  <div className="flex items-start gap-2.5">
                    <Tag className="mt-0.5 h-4 w-4 text-primary shrink-0" />
                    <div>
                      <p className="text-sm font-semibold">Allow Bill Discount</p>
                      <p className="text-xs text-muted-foreground">
                        {discountEnabled
                          ? 'Cashiers/Managers can apply discounts when billing.'
                          : 'Discounts disabled — discount field hidden on billing screen.'}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={discountEnabled ? 'default' : 'outline'}
                    onClick={() => setDiscountEnabled((v) => !v)}
                  >
                    {discountEnabled ? 'Discount: ON' : 'Discount: OFF'}
                  </Button>
                </div>

                {/* 3. Allow Baki (Bill is Pending) Button/Switch */}
                <div className="flex items-center justify-between gap-3 rounded-xl border p-4">
                  <div className="flex items-start gap-2.5">
                    <Clock3 className="mt-0.5 h-4 w-4 text-amber-600 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold">Allow Baki (Bill is Pending)</p>
                      <p className="text-xs text-muted-foreground">
                        {bakiEnabled
                          ? 'POS Billing shows the "Baki (Bill is Pending)" option when generating bills.'
                          : 'Baki disabled — bills cannot be marked as Baki during generation.'}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={bakiEnabled ? 'default' : 'outline'}
                    onClick={() => setBakiEnabled((v) => !v)}
                  >
                    {bakiEnabled ? 'Baki: ON' : 'Baki: OFF'}
                  </Button>
                </div>

                <div className="flex justify-end pt-1">
                  <Button type="submit" disabled={saving || uploadingLogo} className="gap-1.5">
                    <Save className="h-4 w-4" />
                    {saving ? 'Saving...' : 'Save Hotel Invoice Settings'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* RIGHT: Live Thermal Receipt Preview */}
          <div className="lg:col-span-5">
            <Card className="lg:sticky lg:top-20">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Eye className="h-4 w-4 text-primary" />
                      Live Receipt Preview
                    </CardTitle>
                    <CardDescription>Shows exact hotel details &amp; GST/Discount state.</CardDescription>
                  </div>
                  <Badge variant="outline">{paperWidth}mm</Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                  <div className="inline-flex rounded-lg border bg-secondary/40 p-1">
                    {(['food', 'liquor', 'combined'] as const).map((sc) => (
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

                  <div className="flex gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => downloadThermalReceiptPdf(previewInvoice, paperWidth)}
                    >
                      PDF
                    </Button>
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
                </div>
              </CardHeader>

              <CardContent>
                <div className="flex flex-col items-center overflow-x-auto rounded-xl border bg-slate-100 p-4 dark:bg-slate-900">
                  <ThermalReceiptView invoice={previewInvoice} paperWidthMm={paperWidth} />
                </div>
              </CardContent>
            </Card>
          </div>
        </form>
      )}
    </div>
  );
}
