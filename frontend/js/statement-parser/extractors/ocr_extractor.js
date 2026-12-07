/**
 * CoinSight — Lazy-Loaded Client-Side WASM OCR Extractor (Tesseract.js, Apache-2.0)
 *
 * Triggered ONLY when a PDF has no usable text layer AND the user explicitly opts in.
 * Zero initial bundle overhead; 100% local in the browser; never fabricates digits.
 */

import { OCR_RENDER_SCALE } from '../core/config.js';
import { ERROR_CODES, ParserError } from '../core/exceptions.js';

const TESSERACT_CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

let tesseractLoadPromise = null;

async function ensureTesseractLoaded() {
  if (typeof globalThis.Tesseract !== 'undefined') return globalThis.Tesseract;
  if (typeof document === 'undefined') {
    throw new ParserError(
      ERROR_CODES.OCR_FAILED,
      'Browser canvas environment is required for local WASM OCR.',
      { recoverable: false }
    );
  }

  if (!tesseractLoadPromise) {
    tesseractLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = TESSERACT_CDN;
      s.async = true;
      s.onload = () => resolve(globalThis.Tesseract);
      s.onerror = () => {
        tesseractLoadPromise = null;
        reject(new ParserError(
          ERROR_CODES.OCR_FAILED,
          'Could not load the local OCR engine (Tesseract.js). Please check your connection or upload a digital PDF/CSV.',
          { recoverable: true }
        ));
      };
      document.body.appendChild(s);
    });
  }

  return tesseractLoadPromise;
}

/**
 * Renders PDF pages to offscreen canvases and runs local Tesseract.js OCR,
 * returning standard `pages[]` tokens with bounding boxes and per-word confidence.
 */
export async function runPdfOcr(pdf, { onProgress = null } = {}) {
  const Tesseract = await ensureTesseractLoaded();
  if (typeof document === 'undefined') {
    throw new ParserError(ERROR_CODES.OCR_FAILED, 'Canvas is unavailable outside browser.');
  }

  const worker = await Tesseract.createWorker('eng');
  const pages = [];

  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      if (typeof onProgress === 'function') {
        onProgress(`Running local OCR on page ${p} of ${pdf.numPages}…`);
      }

      const page = await pdf.getPage(p);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const scaledViewport = page.getViewport({ scale: OCR_RENDER_SCALE });

      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(scaledViewport.width);
      canvas.height = Math.ceil(scaledViewport.height);
      const ctx = canvas.getContext('2d');

      await page.render({ canvasContext: ctx, viewport: scaledViewport }).promise;

      const result = await worker.recognize(canvas);
      const words = result?.data?.words || [];
      const tokens = [];

      for (const w of words) {
        const text = (w.text || '').trim();
        if (!text) continue;
        const bbox = w.bbox || { x0: 0, y0: 0, x1: 0, y1: 0 };
        const x = bbox.x0 / OCR_RENDER_SCALE;
        const xEnd = bbox.x1 / OCR_RENDER_SCALE;
        // Convert canvas top-down Y into PDF bottom-up Y space
        const y = baseViewport.height - (bbox.y1 / OCR_RENDER_SCALE);
        const height = Math.max(6, (bbox.y1 - bbox.y0) / OCR_RENDER_SCALE);
        const width = Math.max(2, xEnd - x);

        tokens.push({
          str: text,
          x,
          xEnd,
          y,
          width,
          height,
          ocrConfidence: typeof w.confidence === 'number' ? Math.round(w.confidence) : null
        });
      }

      pages.push({
        pageNumber: p,
        width: baseViewport.width,
        height: baseViewport.height,
        tokens
      });

      // Clean canvas memory immediately
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    await worker.terminate().catch(() => {});
  }

  return pages;
}
