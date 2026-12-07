/**
 * CoinSight — Structured Parser Exceptions
 * Machine-readable error codes with safe, user-friendly messaging.
 * Never embeds passwords, raw PII, or stack paths.
 */

export const ERROR_CODES = {
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  FILE_EMPTY: 'FILE_EMPTY',
  UNSUPPORTED_FORMAT: 'UNSUPPORTED_FORMAT',
  CORRUPTED_FILE: 'CORRUPTED_FILE',
  PASSWORD_REQUIRED: 'PASSWORD_REQUIRED',
  PASSWORD_INCORRECT: 'PASSWORD_INCORRECT',
  TOO_MANY_PAGES: 'TOO_MANY_PAGES',
  SCANNED_PDF_DETECTED: 'SCANNED_PDF_DETECTED',
  NO_TRANSACTIONS_FOUND: 'NO_TRANSACTIONS_FOUND',
  LOW_CONFIDENCE_MAPPING: 'LOW_CONFIDENCE_MAPPING',
  LIBRARY_MISSING: 'LIBRARY_MISSING',
  OCR_FAILED: 'OCR_FAILED'
};

export class ParserError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {object} [opts]
   */
  constructor(code, message, opts = {}) {
    super(message);
    this.name = 'ParserError';
    this.code = code;
    this.recoverable = opts.recoverable ?? false;
    this.suggestedAction = opts.suggestedAction || null;
    this.isPasswordProtected = Boolean(
      opts.isPasswordProtected ||
      code === ERROR_CODES.PASSWORD_REQUIRED ||
      code === ERROR_CODES.PASSWORD_INCORRECT
    );
    this.isIncorrectPassword = code === ERROR_CODES.PASSWORD_INCORRECT;
    this.isScannedPdf = code === ERROR_CODES.SCANNED_PDF_DETECTED;
    this.details = opts.details || null;
  }
}
