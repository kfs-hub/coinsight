/**
 * CoinSight — Statement Parser Configuration
 * Central constants, limits, and tolerances.
 */

export const PARSER_VERSION = '2.0.0';
export const DEFAULT_CURRENCY = 'INR';

// File & PDF processing guards
export const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_PDF_PAGES = 100;
export const SCANNED_MIN_CHARS_PER_PAGE = 40;

// Balance validation tolerance in integer paise (1 paisa = ₹0.01)
export const BALANCE_TOLERANCE_PAISE = 1;

// OCR configuration
export const OCR_LOW_CONFIDENCE_THRESHOLD = 75;
export const OCR_RENDER_SCALE = 2.0;

// Supported extensions & MIME allowlist
export const SUPPORTED_EXTENSIONS = ['pdf', 'csv', 'xlsx', 'xls', 'txt', 'tsv'];
export const SUPPORTED_MIME_TYPES = [
  'application/pdf',
  'text/csv',
  'text/plain',
  'text/tab-separated-values',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream',
  ''
];
