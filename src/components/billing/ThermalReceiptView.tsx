import { forwardRef, useEffect, useState } from 'react';
import type { Invoice } from '@/types/pos';
import {
  buildReceiptDisplayModel,
  formatHeroTotal,
  formatMoneyRupee,
  generateUpiQrDataUrl,
} from '@/utils/receiptFormatter';

export const ThermalReceiptView = forwardRef<
  HTMLDivElement,
  {
    invoice: Invoice;
    paperWidthMm?: 58 | 80;
    isReprint?: boolean;
  }
>(function ThermalReceiptView({ invoice, paperWidthMm = 80, isReprint }, ref) {
  const model = buildReceiptDisplayModel(invoice, { isReprint });
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    generateUpiQrDataUrl(invoice, 148)
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [invoice]);

  const halfTax = Number((model.taxAmount / 2).toFixed(2));
  const secondHalfTax = Number((model.taxAmount - halfTax).toFixed(2));
  const isNarrow = paperWidthMm === 58;

  return (
    <div
      ref={ref}
      style={{
        width: isNarrow ? '230px' : '320px',
        backgroundColor: '#ffffff',
        color: '#000000',
        fontFamily: "'Segoe UI', Arial, Helvetica, sans-serif",
        fontSize: isNarrow ? '10.5px' : '11.5px',
        lineHeight: 1.35,
      }}
      className="mx-auto border border-black/30 px-3 py-3.5 text-black select-text"
    >
      {/* Receipt Header */}
      <div className="text-center">
        {model.isReprint && (
          <div className="mb-1 inline-block border border-black px-1.5 py-0.5 text-[9px] font-bold tracking-widest">
            REPRINT
          </div>
        )}
        {model.isCancelled && (
          <div className="mb-1 inline-block border border-black px-1.5 py-0.5 text-[9px] font-bold tracking-widest">
            {model.paymentStatus}
          </div>
        )}
        {model.logoUrl && (
          <img
            src={model.logoUrl}
            alt={model.restaurantName}
            crossOrigin="anonymous"
            className="mx-auto mb-1.5 max-h-10 max-w-[110px] object-contain grayscale contrast-125"
          />
        )}
        {model.headerTitle && (
          <div className={isNarrow ? 'text-[13px] font-bold' : 'text-[15px] font-bold'}>
            {model.headerTitle.toUpperCase()}
          </div>
        )}
        <div className={isNarrow ? 'mt-0.5 text-[12px] font-bold' : 'mt-0.5 text-[13.5px] font-bold'}>
          {model.restaurantName}
        </div>
        <div className={isNarrow ? 'mt-0.5 text-[9.5px] leading-snug' : 'mt-0.5 text-[10.5px] leading-snug'}>
          {model.legalName && <div>{model.legalName}</div>}
          {model.tagline && <div>{model.tagline}</div>}
          {model.addressLines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
          {model.mobileLine && <div>{model.mobileLine}</div>}
          {model.gstinLine && <div>{model.gstinLine}</div>}
          {model.fssaiLine && <div>{model.fssaiLine}</div>}
          {model.exciseLine && <div>{model.exciseLine}</div>}
        </div>
      </div>

      <hr className="my-2 border-0 border-t border-black" />

      {/* Order Information */}
      <table className="w-full border-collapse text-[10.5px]">
        <tbody>
          <tr>
            <td className="py-0.5 align-top">Bill No: {model.billNo}</td>
            <td className="py-0.5 text-right align-top whitespace-nowrap">
              Date: {model.dateText}
            </td>
          </tr>
          <tr>
            <td className="py-0.5 align-top">
              {model.tableText
                ? `Table: ${model.tableText}`
                : `Order: ${model.orderNumberText ?? model.orderTypeText}`}
            </td>
            <td className="py-0.5 text-right align-top whitespace-nowrap">
              {model.coversText ? `Covers: ${model.coversText}` : model.timeText}
            </td>
          </tr>
          <tr>
            <td className="py-0.5 align-top">
              {model.waiterText ? `Waiter: ${model.waiterText}` : `Type: ${model.orderTypeText}`}
            </td>
            <td className="py-0.5 text-right align-top whitespace-nowrap">
              {model.waiterText ? model.orderTypeText : model.coversText ? model.timeText : ''}
            </td>
          </tr>
          {model.waiterText && model.coversText && model.timeText && (
            <tr>
              <td className="py-0.5 align-top">Time: {model.timeText}</td>
              <td />
            </tr>
          )}
          {model.customerText && (
            <tr>
              <td colSpan={2} className="py-0.5 align-top">
                Guest: {model.customerText}
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <hr className="my-2 border-0 border-t border-black" />

      {/* Ordered Items Sections */}
      {model.sections.map((sec) => (
        <div key={sec.title} className="mb-1.5">
          {sec.title && sec.title !== 'ITEMS' && (
            <div className="mb-1 text-[11px] font-bold tracking-wide">{sec.title}</div>
          )}
          <table className="w-full table-fixed border-collapse text-[10.5px]">
            <thead>
              <tr className="border-y border-black font-bold">
                <th className={isNarrow ? 'w-[44%] py-1 text-left' : 'w-[48%] py-1 text-left'}>
                  Item
                </th>
                <th className={isNarrow ? 'w-[14%] py-1 text-right' : 'w-[12%] py-1 text-right'}>
                  Qty
                </th>
                <th className={isNarrow ? 'w-[18%] py-1 text-right' : 'w-[18%] py-1 text-right'}>
                  Rate
                </th>
                <th className={isNarrow ? 'w-[24%] py-1 text-right' : 'w-[22%] py-1 text-right'}>
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {sec.items.map((item, idx) => (
                <tr
                  key={item.id}
                  className={
                    idx === sec.items.length - 1
                      ? 'border-b border-black'
                      : 'border-b border-neutral-300'
                  }
                >
                  <td className="py-1 pr-1 align-top break-words">
                    <div className="font-medium">{item.name}</div>
                    {item.notes && (
                      <div className="mt-0.5 text-[9px] italic">Note: {item.notes}</div>
                    )}
                  </td>
                  <td className="py-1 text-right align-top tabular-nums whitespace-nowrap">
                    {item.qtyText}
                  </td>
                  <td className="py-1 text-right align-top tabular-nums whitespace-nowrap">
                    {item.rateText}
                  </td>
                  <td className="py-1 text-right align-top tabular-nums whitespace-nowrap">
                    {item.amountText}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {/* Bill Calculation Breakdown */}
      <table className="mt-1.5 w-full border-collapse text-[11px] tabular-nums">
        <tbody>
          <tr>
            <td className="py-0.5">Subtotal{model.pricesIncludeTax ? ' (Excl. Tax)' : ''}</td>
            <td className="py-0.5 text-right">{formatMoneyRupee(model.subtotal)}</td>
          </tr>
          {model.showDiscountLine && model.discountAmount > 0 && (
            <tr>
              <td className="py-0.5">
                Discount{model.discountReason ? ` (${model.discountReason})` : ''}
              </td>
              <td className="py-0.5 text-right">-{formatMoneyRupee(model.discountAmount)}</td>
            </tr>
          )}
          {model.showTaxBreakdown &&
            model.taxAmount > 0 &&
            (model.taxLabelMode === 'gst_single' ? (
              <tr>
                <td className="py-0.5">GST</td>
                <td className="py-0.5 text-right">{formatMoneyRupee(model.taxAmount)}</td>
              </tr>
            ) : (
              <>
                <tr>
                  <td className="py-0.5">CGST</td>
                  <td className="py-0.5 text-right">{formatMoneyRupee(halfTax)}</td>
                </tr>
                <tr>
                  <td className="py-0.5">SGST</td>
                  <td className="py-0.5 text-right">{formatMoneyRupee(secondHalfTax)}</td>
                </tr>
              </>
            ))}
          {model.showServiceCharge && model.serviceChargeAmount > 0 && (
            <tr>
              <td className="py-0.5">Service Charge</td>
              <td className="py-0.5 text-right">{formatMoneyRupee(model.serviceChargeAmount)}</td>
            </tr>
          )}
          <tr className="font-bold">
            <td className="pt-1">TOTAL</td>
            <td className="pt-1 text-right">{formatMoneyRupee(model.totalAmount)}</td>
          </tr>
        </tbody>
      </table>

      {/* Prominent Grand Total */}
      <div
        className={
          isNarrow
            ? 'my-1.5 text-center text-[17px] font-bold tabular-nums'
            : 'my-2 text-center text-[20px] font-bold tabular-nums'
        }
      >
        {formatHeroTotal(model.totalAmount)}
      </div>

      {model.showPaymentStatus && (model.paidAmount > 0 || model.balanceAmount > 0) && (
        <div className="mt-1 space-y-0.5 text-[9.5px] tabular-nums">
          {model.paidAmount > 0 && (
            <div className="flex justify-between">
              <span>Paid ({model.paymentStatus})</span>
              <span>{formatMoneyRupee(model.paidAmount)}</span>
            </div>
          )}
          {model.balanceAmount > 0 && (
            <div className="flex justify-between font-bold">
              <span>
                Balance Due (<strong className="font-extrabold">Baki</strong>)
              </span>
              <span>{formatMoneyRupee(model.balanceAmount)}</span>
            </div>
          )}
          {model.paymentDetails.length > 0 && (
            <div className="text-[9px]">{model.paymentDetails.join(' | ')}</div>
          )}
        </div>
      )}

      <hr className="my-2 border-0 border-t border-black" />

      {/* Footer & UPI QR */}
      <div className="text-center">
        <div className="text-[11px] font-bold">{model.thankYouText}</div>
        {model.footerNote && <div className="mt-0.5 text-[9.5px]">{model.footerNote}</div>}

        {qrDataUrl && (
          <div className="mt-2 flex flex-col items-center">
            <div className="border border-black bg-white p-1">
              <img
                src={qrDataUrl}
                alt="UPI Payment QR"
                className={isNarrow ? 'h-24 w-24 object-contain' : 'h-28 w-28 object-contain'}
              />
            </div>
            <div className="mt-1 text-[9px]">
              {model.upiId ? `UPI ID: ${model.upiId}` : 'Scan & Pay via UPI'}
            </div>
          </div>
        )}

        {model.showPoweredBy && (
          <div className="mt-1.5 text-[8.5px]">Powered by Techflow Pilot POS</div>
        )}
      </div>
    </div>
  );
});
