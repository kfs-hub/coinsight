/**
 * CoinSight — PDF.js Text & Bounding-Box Extractor
 *
 * Preserves per-page dimensions, exact token coordinates (x, y, width, height),
 * PDF metadata, password handling (distinguishes missing vs incorrect password),
 * and scanned PDF detection.
 */

import { MAX_PDF_PAGES, SCANNED_MIN_CHARS_PER_PAGE } from '../core/config.js';
import { ERROR_CODES, ParserError } from '../core/exceptions.js';

export async function extractPdfPages(bytes, { password = '', pdfjsLib = null } = {}) {
  const lib = pdfjsLib || (typeof globalThis !== 'undefined' ? globalThis.pdfjsLib : null);
  if (!lib) {
    throw new ParserError(
      ERROR_CODES.LIBRARY_MISSING,
      'PDF parsing library (PDF.js) is not loaded. Please check your internet connection.',
      { recoverable: true }
    );
  }

  let pdf;
  try {
    const task = lib.getDocument({
      data: bytes,
      password: password || undefined,
      isEvalSupported: false,
      useSystemFonts: true
    });
    pdf = await task.promise;
  } catch (err) {
    const msg = String(err?.message || '');
    if (err?.name === 'PasswordException' || /password/i.test(msg)) {
      // PDF.js code 1 = NEED_PASSWORD, code 2 = INCORRECT_PASSWORD
      const incorrect = err?.code === 2 || Boolean(password);
      throw new ParserError(
        incorrect ? ERROR_CODES.PASSWORD_INCORRECT : ERROR_CODES.PASSWORD_REQUIRED,
        incorrect
          ? 'Incorrect PDF password. Please verify the password and try again.'
          : 'This PDF statement is password-protected. Please enter the password to unlock it.',
        { recoverable: true, isPasswordProtected: true }
      );
    }

    throw new ParserError(
      ERROR_CODES.CORRUPTED_FILE,
      'Unable to open this PDF document. It may be corrupted or malformed.',
      { recoverable: true, suggestedAction: 'Try re-downloading the PDF or exporting CSV/Excel from your bank.' }
    );
  }

  if (pdf.numPages > MAX_PDF_PAGES) {
    throw new ParserError(
      ERROR_CODES.TOO_MANY_PAGES,
      `This PDF has ${pdf.numPages} pages, exceeding the ${MAX_PDF_PAGES}-page safety limit.`,
      { recoverable: true, suggestedAction: 'Export shorter date ranges (e.g. quarterly) and upload them separately.' }
    );
  }

  let pdfMetadata = null;
  try {
    const meta = await pdf.getMetadata();
    pdfMetadata = meta?.info || null;
  } catch {
    pdfMetadata = null;
  }

  const pages = [];
  let totalChars = 0;

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1.0 });
    const content = await page.getTextContent();

    const tokens = [];
    for (const item of content.items || []) {
      const str = (item.str || '').trim();
      if (!str) continue;
      totalChars += str.length;

      const tx = item.transform || [1, 0, 0, 1, 0, 0];
      const x = tx[4] || 0;
      const y = tx[5] || 0;
      const height = Math.abs(item.height || tx[3] || 9) || 9;
      const width = Math.max(0, item.width || str.length * (height * 0.5));

      tokens.push({
        str,
        x,
        xEnd: x + width,
        y,
        width,
        height,
        ocrConfidence: null
      });
    }

    pages.push({
      pageNumber: p,
      width: viewport.width || 595,
      height: viewport.height || 842,
      tokens
    });
  }

  const avgCharsPerPage = pdf.numPages > 0 ? totalChars / pdf.numPages : 0;
  const isScannedPdf = avgCharsPerPage < SCANNED_MIN_CHARS_PER_PAGE;

  return {
    pdf,
    pdfMetadata,
    pageCount: pdf.numPages,
    totalChars,
    isScannedPdf,
    pages
  };
}
