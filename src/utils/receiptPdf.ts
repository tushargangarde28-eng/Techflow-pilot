import type { Invoice } from '@/types/pos';
import {
  buildReceiptDisplayModel,
  formatHeroTotal,
  formatMoneyRupee,
  generateUpiQrDataUrl,
} from '@/utils/receiptFormatter';

async function loadImageAsPngDataUrl(url: string): Promise<string | null> {
  if (url.startsWith('data:image/')) return url;
  try {
    const res = await fetch(url, { mode: 'cors' });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function downloadThermalReceiptPdf(
  invoice: Invoice,
  paperWidthMm: 58 | 80,
  options?: { isReprint?: boolean }
): Promise<void> {
  const { default: jsPDF } = await import('jspdf');
  const model = buildReceiptDisplayModel(invoice, options);

  const qrRaw = await generateUpiQrDataUrl(invoice, 180);
  const qrDataUrl = qrRaw ? await loadImageAsPngDataUrl(qrRaw) : null;
  const logoDataUrl = model.logoUrl ? await loadImageAsPngDataUrl(model.logoUrl) : null;

  const margin = paperWidthMm === 58 ? 3 : 4;
  const contentWidth = paperWidthMm - margin * 2;
  const lineH = paperWidthMm === 58 ? 3.8 : 4.2;

  // Use a scratch document to compute exact wrapped lines and page height dynamically
  const scratch = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [paperWidthMm, 297],
  });

  const bodyFontSize = paperWidthMm === 58 ? 7.2 : 8.2;
  const smallFontSize = paperWidthMm === 58 ? 6.5 : 7.3;
  const titleFontSize = paperWidthMm === 58 ? 9.5 : 11;
  const bizFontSize = paperWidthMm === 58 ? 8.5 : 9.8;
  const heroFontSize = paperWidthMm === 58 ? 13 : 15;

  const colAmtW = paperWidthMm === 58 ? 13 : 16;
  const colRateW = paperWidthMm === 58 ? 10 : 13;
  const colQtyW = paperWidthMm === 58 ? 7.5 : 9;
  const colItemW = Math.max(20, contentWidth - colAmtW - colRateW - colQtyW - 2);

  const xRight = paperWidthMm - margin;
  const xRateRight = xRight - colAmtW;
  const xQtyRight = xRateRight - colRateW;
  const xCenter = paperWidthMm / 2;

  const renderPass = (doc: InstanceType<typeof jsPDF>, draw: boolean): number => {
    let y = 5;

    const addCenteredLines = (
      text: string,
      fontSize: number,
      bold = false,
      extraAfter = 0.8
    ) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
      const wrapped = doc.splitTextToSize(text, contentWidth) as string[];
      for (const line of wrapped) {
        if (draw) doc.text(line, xCenter, y, { align: 'center' });
        y += lineH * (fontSize / bodyFontSize) * 0.92;
      }
      y += extraAfter;
    };

    const drawRule = (gap = 2.5) => {
      y += 1.2;
      if (draw) {
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.25);
        doc.line(margin, y, xRight, y);
      }
      y += gap;
    };

    const addPair = (left: string, right: string, bold = false, fontSize = bodyFontSize) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
      const maxLeftW = right ? contentWidth * 0.62 : contentWidth;
      const wrapped = doc.splitTextToSize(left, maxLeftW) as string[];
      for (let i = 0; i < wrapped.length; i += 1) {
        if (draw) {
          doc.text(wrapped[i], margin, y);
          if (i === 0 && right) {
            doc.text(right, xRight, y, { align: 'right' });
          }
        }
        y += lineH;
      }
    };

    if (model.isReprint) {
      addCenteredLines('*** REPRINT ***', smallFontSize, true, 1);
    }
    if (model.isCancelled) {
      addCenteredLines(`*** ${model.paymentStatus} ***`, smallFontSize, true, 1);
    }
    if (logoDataUrl) {
      const logoSize = 11;
      if (draw) {
        try {
          doc.addImage(logoDataUrl, 'PNG', xCenter - logoSize / 2, y, logoSize, logoSize);
        } catch {
          // Ignore malformed external logos gracefully
        }
      }
      y += logoSize + 2;
    }
    if (model.headerTitle) {
      addCenteredLines(model.headerTitle.toUpperCase(), titleFontSize, true, 1);
    }
    addCenteredLines(model.restaurantName, bizFontSize, true, 1);
    if (model.legalName) addCenteredLines(model.legalName, smallFontSize, false, 0.4);
    if (model.tagline) addCenteredLines(model.tagline, smallFontSize, false, 0.4);
    for (const addr of model.addressLines) {
      addCenteredLines(addr, smallFontSize, false, 0.3);
    }
    if (model.mobileLine) addCenteredLines(model.mobileLine, smallFontSize, false, 0.3);
    if (model.gstinLine) addCenteredLines(model.gstinLine, smallFontSize, false, 0.3);
    if (model.fssaiLine) addCenteredLines(model.fssaiLine, smallFontSize, false, 0.3);
    if (model.exciseLine) addCenteredLines(model.exciseLine, smallFontSize, false, 0.3);

    drawRule(2.8);

    addPair(`Bill No: ${model.billNo}`, `Date: ${model.dateText}`, false, bodyFontSize);
    addPair(
      model.tableText
        ? `Table: ${model.tableText}`
        : `Order: ${model.orderNumberText ?? model.orderTypeText}`,
      model.coversText ? `Covers: ${model.coversText}` : model.timeText,
      false,
      bodyFontSize
    );
    addPair(
      model.waiterText ? `Waiter: ${model.waiterText}` : `Type: ${model.orderTypeText}`,
      model.waiterText ? model.orderTypeText : model.coversText ? model.timeText : '',
      false,
      bodyFontSize
    );
    if (model.waiterText && model.coversText && model.timeText) {
      addPair(`Time: ${model.timeText}`, '', false, smallFontSize);
    }
    if (model.customerText) {
      addPair(`Guest: ${model.customerText}`, '', false, smallFontSize);
    }

    drawRule(2.5);

    for (const sec of model.sections) {
      if (sec.title && sec.title !== 'ITEMS') {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(bodyFontSize);
        if (draw) doc.text(sec.title, margin, y);
        y += lineH + 0.5;
      }

      // Column headers
      if (draw) {
        doc.setDrawColor(0, 0, 0);
        doc.setLineWidth(0.2);
        doc.line(margin, y - 2.7, xRight, y - 2.7);
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(bodyFontSize);
      if (draw) {
        doc.text('Item', margin, y);
        doc.text('Qty', xQtyRight, y, { align: 'right' });
        doc.text('Rate', xRateRight, y, { align: 'right' });
        doc.text('Amount', xRight, y, { align: 'right' });
        doc.line(margin, y + 1.4, xRight, y + 1.4);
      }
      y += lineH + 1.4;

      for (let idx = 0; idx < sec.items.length; idx += 1) {
        const item = sec.items[idx];
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(bodyFontSize);
        const itemLines = doc.splitTextToSize(item.name, colItemW) as string[];
        for (let i = 0; i < itemLines.length; i += 1) {
          if (draw) {
            doc.text(itemLines[i], margin, y);
            if (i === 0) {
              doc.text(item.qtyText, xQtyRight, y, { align: 'right' });
              doc.text(item.rateText, xRateRight, y, { align: 'right' });
              doc.text(item.amountText, xRight, y, { align: 'right' });
            }
          }
          y += lineH;
        }
        if (item.notes) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(smallFontSize);
          const noteLines = doc.splitTextToSize(`Note: ${item.notes}`, colItemW) as string[];
          for (const nLine of noteLines) {
            if (draw) doc.text(nLine, margin, y);
            y += lineH * 0.85;
          }
        }
        if (draw && idx < sec.items.length - 1) {
          doc.setDrawColor(210, 210, 210);
          doc.setLineWidth(0.12);
          doc.line(margin, y - 2, xRight, y - 2);
        }
        y += 0.6;
      }
      drawRule(2.5);
    }

    const halfTax = Number((model.taxAmount / 2).toFixed(2));
    const secondHalfTax = Number((model.taxAmount - halfTax).toFixed(2));

    addPair(
      model.pricesIncludeTax ? 'Subtotal (Excl. Tax)' : 'Subtotal',
      formatMoneyRupee(model.subtotal, 'Rs.'),
      false
    );
    if (model.showDiscountLine && model.discountAmount > 0) {
      addPair(
        model.discountReason ? `Discount (${model.discountReason})` : 'Discount',
        `-${formatMoneyRupee(model.discountAmount, 'Rs.')}`,
        false
      );
    }
    if (model.showTaxBreakdown && model.taxAmount > 0) {
      if (model.taxLabelMode === 'gst_single') {
        addPair('GST', formatMoneyRupee(model.taxAmount, 'Rs.'), false);
      } else {
        addPair('CGST', formatMoneyRupee(halfTax, 'Rs.'), false);
        addPair('SGST', formatMoneyRupee(secondHalfTax, 'Rs.'), false);
      }
    }
    if (model.showServiceCharge && model.serviceChargeAmount > 0) {
      addPair('Service Charge', formatMoneyRupee(model.serviceChargeAmount, 'Rs.'), false);
    }

    y += 0.6;
    addPair('TOTAL', formatMoneyRupee(model.totalAmount, 'Rs.'), true);

    y += 2;
    addCenteredLines(formatHeroTotal(model.totalAmount, 'Rs.'), heroFontSize, true, 1.5);

    if (model.showPaymentStatus && (model.paidAmount > 0 || model.balanceAmount > 0)) {
      if (model.paidAmount > 0) {
        addPair(`Paid (${model.paymentStatus})`, formatMoneyRupee(model.paidAmount, 'Rs.'), false, smallFontSize);
      }
      if (model.balanceAmount > 0) {
        addPair('Balance Due (Baki)', formatMoneyRupee(model.balanceAmount, 'Rs.'), true, smallFontSize);
      }
      if (model.paymentDetails.length > 0) {
        addCenteredLines(model.paymentDetails.join(' | '), smallFontSize, false, 0.5);
      }
    }

    drawRule(3);

    addCenteredLines(model.thankYouText, bodyFontSize, true, 1);
    if (model.footerNote) {
      addCenteredLines(model.footerNote, smallFontSize, false, 1);
    }
    if (qrDataUrl) {
      const qrSize = paperWidthMm === 58 ? 24 : 28;
      if (draw) {
        try {
          doc.setDrawColor(0, 0, 0);
          doc.setLineWidth(0.25);
          doc.rect(xCenter - qrSize / 2 - 1, y, qrSize + 2, qrSize + 2);
          doc.addImage(qrDataUrl, 'PNG', xCenter - qrSize / 2, y + 1, qrSize, qrSize);
        } catch {
          // Skip invalid QR image gracefully
        }
      }
      y += qrSize + 4;
      addCenteredLines(
        model.upiId ? `UPI ID: ${model.upiId}` : 'Scan & Pay via UPI',
        smallFontSize,
        false,
        0.5
      );
    }
    if (model.showPoweredBy) {
      addCenteredLines('Powered by Techflow Pilot POS', smallFontSize, false, 0.5);
    }

    return y + 4;
  };

  const measuredHeight = Math.max(85, Math.ceil(renderPass(scratch, false)));
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [paperWidthMm, measuredHeight],
  });
  renderPass(pdf, true);

  const cleanFileName = `Bill-${model.billNo.replace(/[^a-zA-Z0-9_-]+/g, '-')}.pdf`;
  pdf.save(cleanFileName);
}
