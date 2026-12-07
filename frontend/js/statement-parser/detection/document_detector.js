/**
 * CoinSight — File & Document Format Validator
 * Performs magic-byte signature verification, size bounds, disguised .xls sniffing,
 * and SHA-256 content hashing for duplicate prevention.
 */

import { MAX_FILE_SIZE_BYTES, SUPPORTED_EXTENSIONS } from '../core/config.js';
import { ERROR_CODES, ParserError } from '../core/exceptions.js';

function toUint8Array(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  if (typeof input === 'string') return new TextEncoder().encode(input);
  throw new ParserError(ERROR_CODES.CORRUPTED_FILE, 'Invalid file buffer provided.');
}

async function readFileBytes(fileOrBuffer) {
  if (typeof File !== 'undefined' && fileOrBuffer instanceof File) {
    const ab = await fileOrBuffer.arrayBuffer();
    return { bytes: new Uint8Array(ab), name: fileOrBuffer.name || 'statement', size: fileOrBuffer.size, mime: fileOrBuffer.type || '' };
  }
  if (typeof Blob !== 'undefined' && fileOrBuffer instanceof Blob) {
    const ab = await fileOrBuffer.arrayBuffer();
    return { bytes: new Uint8Array(ab), name: 'statement', size: fileOrBuffer.size, mime: fileOrBuffer.type || '' };
  }
  const bytes = toUint8Array(fileOrBuffer);
  return { bytes, name: 'statement', size: bytes.byteLength, mime: '' };
}

/**
 * Computes lowercase hex SHA-256 hash using Web Crypto (browser & Node 24+).
 */
export async function computeSha256(bytes) {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && cryptoObj.subtle) {
    const digest = await cryptoObj.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback FNV-based deterministic hex if subtle is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0xdeadbeef;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ bytes[i], 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function sniffMagicFormat(bytes, ext) {
  if (bytes.length < 4) {
    return ext === 'csv' || ext === 'txt' || ext === 'tsv' ? 'csv' : 'unknown';
  }

  // %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'pdf';
  }
  // ZIP / XLSX (PK\x03\x04)
  if (bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return 'xlsx';
  }
  // Legacy BIFF XLS (OLE2 compound file: D0 CF 11 E0)
  if (bytes[0] === 0xD0 && bytes[1] === 0xCF && bytes[2] === 0x11 && bytes[3] === 0xE0) {
    return 'xls';
  }

  // Reject Windows PE / ELF / Mach-O executables disguised as statements
  if (
    (bytes[0] === 0x4D && bytes[1] === 0x5A) || // MZ
    (bytes[0] === 0x7F && bytes[1] === 0x45 && bytes[2] === 0x4C && bytes[3] === 0x46) // ELF
  ) {
    return 'executable';
  }

  // Text sniff for CSV / TSV / HTML-disguised .xls
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 4096)))
    .replace(/^\uFEFF/, '')
    .trimStart()
    .toLowerCase();

  if (
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<table') ||
    headText.includes('<table') ||
    headText.includes('<tr')
  ) {
    return 'html_table';
  }

  // Check if text-like (no null bytes in sample except UTF-16 BOM)
  const isUtf16 = (bytes[0] === 0xFF && bytes[1] === 0xFE) || (bytes[0] === 0xFE && bytes[1] === 0xFF);
  if (isUtf16) return 'csv';

  let nullCount = 0;
  const sampleLen = Math.min(bytes.length, 1024);
  for (let i = 0; i < sampleLen; i++) {
    if (bytes[i] === 0) nullCount++;
  }
  if (nullCount === 0) {
    return 'csv';
  }

  if (ext === 'xls' || ext === 'xlsx') return ext;
  return 'unknown';
}

export function sanitizeFilename(filename) {
  const base = String(filename || 'statement').split(/[/\\]/).pop() || 'statement';
  return base.replace(/[^\w.\- ()]/g, '_').slice(0, 120);
}

/**
 * Validates file size, extension, magic bytes, and computes SHA-256 hash.
 */
export async function validateAndDetectDocument(fileOrBuffer, explicitFilename = '') {
  const { bytes, name, size } = await readFileBytes(fileOrBuffer);
  const filename = sanitizeFilename(explicitFilename || name);
  const ext = (filename.includes('.') ? filename.split('.').pop() : '').toLowerCase();

  if (size === 0 || bytes.byteLength === 0) {
    throw new ParserError(
      ERROR_CODES.FILE_EMPTY,
      'The selected file is empty (0 bytes). Please upload a valid bank statement.',
      { recoverable: true, suggestedAction: 'Export a fresh statement from your bank portal.' }
    );
  }

  if (bytes.byteLength > MAX_FILE_SIZE_BYTES) {
    throw new ParserError(
      ERROR_CODES.FILE_TOO_LARGE,
      `File exceeds the ${Math.round(MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB limit.`,
      { recoverable: true, suggestedAction: 'Split the statement into a shorter date range or upload CSV/Excel.' }
    );
  }

  if (ext && !SUPPORTED_EXTENSIONS.includes(ext)) {
    throw new ParserError(
      ERROR_CODES.UNSUPPORTED_FORMAT,
      `Unsupported file format: .${ext}. Please upload PDF, CSV, or Excel (.xlsx/.xls).`,
      { recoverable: true, suggestedAction: 'Convert or export your statement as PDF, CSV, or XLSX.' }
    );
  }

  const format = sniffMagicFormat(bytes, ext);
  if (format === 'executable' || format === 'unknown') {
    throw new ParserError(
      ERROR_CODES.CORRUPTED_FILE,
      'The file signature does not match a valid PDF, CSV, or Excel statement.',
      { recoverable: true, suggestedAction: 'Verify the file is not corrupted and try re-downloading it.' }
    );
  }

  // Catch extension vs magic mismatch (e.g. an HTML error page saved as .pdf)
  if (ext === 'pdf' && format !== 'pdf') {
    throw new ParserError(
      ERROR_CODES.CORRUPTED_FILE,
      'This file has a .pdf extension but is not a valid PDF document (it may be an HTML download error page).',
      { recoverable: true, suggestedAction: 'Re-download the statement PDF from your bank.' }
    );
  }

  const fileHash = await computeSha256(bytes);

  return {
    bytes,
    filename,
    ext: ext || format,
    format, // 'pdf' | 'xlsx' | 'xls' | 'html_table' | 'csv'
    size: bytes.byteLength,
    fileHash
  };
}
