import type { Invoice } from '@/types/pos';

async function waitForImagesLoaded(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        setTimeout(done, 1500);
      });
    })
  );
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Failed to render receipt image.'));
        }
      }, 'image/png');
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Failed to export receipt image.'));
    }
  });
}

/**
 * Captures the rendered ThermalReceiptView DOM element as an exact PNG image
 * preserving its exact layout, typography, 58mm/80mm width, and aspect ratio.
 */
export async function captureReceiptElementAsPngBlob(element: HTMLElement): Promise<Blob> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready.catch(() => undefined);
  }
  await waitForImagesLoaded(element);

  const { default: html2canvas } = await import('html2canvas');
  const width = element.offsetWidth;
  const height = element.offsetHeight;

  const renderCanvas = (stripExternalImages: boolean) =>
    html2canvas(element, {
      backgroundColor: '#ffffff',
      useCORS: !stripExternalImages,
      allowTaint: false,
      logging: false,
      scale: 2,
      width,
      height,
      scrollX: 0,
      scrollY: 0,
      windowWidth: Math.max(document.documentElement.clientWidth, width + 64),
      windowHeight: Math.max(document.documentElement.clientHeight, height + 64),
      onclone: (clonedDoc, clonedEl) => {
        clonedEl.style.margin = '0';
        let parent = clonedEl.parentElement;
        while (parent && parent !== clonedDoc.body) {
          parent.style.overflow = 'visible';
          parent.style.maxWidth = 'none';
          parent = parent.parentElement;
        }
        if (stripExternalImages) {
          clonedEl.querySelectorAll('img').forEach((img) => {
            if (!img.src.startsWith('data:')) {
              img.remove();
            }
          });
        }
      },
    });

  try {
    const canvas = await renderCanvas(false);
    return await canvasToPngBlob(canvas);
  } catch {
    // Fallback if a remote logo URL lacks CORS headers and taints the canvas
    const canvas = await renderCanvas(true);
    return await canvasToPngBlob(canvas);
  }
}

export async function shareReceiptImage(params: {
  element: HTMLElement;
  invoice: Invoice;
}): Promise<{ mode: 'shared' | 'cancelled' | 'downloaded'; copiedToClipboard?: boolean }> {
  const { element, invoice } = params;
  const blob = await captureReceiptElementAsPngBlob(element);
  const safeNo = invoice.invoice_number.replace(/[^a-zA-Z0-9_-]+/g, '-');
  const fileName = `Bill-${safeNo}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        files: [file],
        title: `Bill ${invoice.invoice_number}`,
      });
      return { mode: 'shared' };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { mode: 'cancelled' };
      }
      // Fall through to PNG download if share fails unexpectedly
    }
  }

  // Fallback for desktop browsers without file-share support: download exact PNG image
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);

  let copiedToClipboard = false;
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      copiedToClipboard = true;
    } catch {
      copiedToClipboard = false;
    }
  }

  return { mode: 'downloaded', copiedToClipboard };
}
