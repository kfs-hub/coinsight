/**
 * CoinSight — Multi-Sheet Excel (.xlsx / .xls) Extractor
 *
 * Improvements:
 * - Iterates all sheets and picks the sheet with the strongest transaction-table signal
 * - Converts Date objects using local calendar parts (fixes IST UTC+5:30 -1 day shift)
 * - Falls back to HTML-table / TSV parsing when .xls is actually HTML/text
 * - Properly distinguishes missing password vs incorrect password
 */

import { ERROR_CODES, ParserError } from '../core/exceptions.js';
import { decodeTextBuffer, parseCSVToGrid, parseHTMLTableToGrid } from './csv_extractor.js';
import { decryptOfficeWorkbookIfNeeded } from './office_decryptor.js';

function scoreGridAsStatement(rows) {
  if (!Array.isArray(rows) || rows.length < 2) return 0;
  let score = 0;
  const maxScan = Math.min(rows.length, 60);

  for (let i = 0; i < maxScan; i++) {
    const line = rows[i].join(' ').toLowerCase();
    if (/(date|txn dt|tran date)/.test(line) && /(narration|particular|description|remark)/.test(line)) {
      score += 50;
    }
    if (/\b\d{1,2}[\/\-.](?:\d{1,2}|[a-z]{3})[\/\-.]\d{2,4}\b/i.test(line)) {
      score += 2;
    }
  }
  return score + Math.min(rows.length, 200) * 0.1;
}

function formatLocalDate(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function extractExcelGrids(bytes, { password = '', format = 'xlsx', xlsxLib = null } = {}) {
  if (format === 'html_table') {
    const html = decodeTextBuffer(bytes);
    const parsed = parseHTMLTableToGrid(html);
    return { sheets: [{ name: 'HTMLTable', rows: parsed.rows }], selectedSheet: 'HTMLTable', rows: parsed.rows };
  }

  const XLSX = xlsxLib || (typeof globalThis !== 'undefined' ? globalThis.XLSX : null);
  if (!XLSX) {
    throw new ParserError(
      ERROR_CODES.LIBRARY_MISSING,
      'Excel parsing library (SheetJS) is not loaded. Please check your connection.',
      { recoverable: true }
    );
  }

  // Decrypt MS-OFFCRYPTO Agile/Standard encrypted .xlsx before SheetJS CE reads it
  // (SheetJS Community Edition detects encryption but does not decrypt password-protected workbooks)
  const unlock = decryptOfficeWorkbookIfNeeded(bytes, password, { cfbLib: XLSX.CFB || null });
  const readableBytes = unlock.bytes;

  let workbook;
  try {
    const opts = {
      type: 'array',
      cellDates: true,
      cellFormula: false,
      cellHTML: false
    };
    if (password && !unlock.decrypted) opts.password = password;
    workbook = XLSX.read(readableBytes, opts);
  } catch (err) {
    const msg = String(err?.message || '');
    if (/password/i.test(msg)) {
      throw new ParserError(
        password ? ERROR_CODES.PASSWORD_INCORRECT : ERROR_CODES.PASSWORD_REQUIRED,
        password
          ? 'Incorrect password for this Excel statement. Please check and try again.'
          : 'This Excel statement is password-protected. Please enter the password to unlock it.',
        { recoverable: true, isPasswordProtected: true }
      );
    }

    // Legacy .xls files from SBI/HDFC are sometimes HTML or TSV
    const text = decodeTextBuffer(bytes);
    if (/<tr\b/i.test(text) && /<t[dh]\b/i.test(text)) {
      const parsed = parseHTMLTableToGrid(text);
      return { sheets: [{ name: 'HTMLTable', rows: parsed.rows }], selectedSheet: 'HTMLTable', rows: parsed.rows };
    }
    if (text.includes('\t') || text.includes(',')) {
      const parsed = parseCSVToGrid(text);
      if (parsed.rows.length >= 2) {
        return { sheets: [{ name: 'TextFallback', rows: parsed.rows }], selectedSheet: 'TextFallback', rows: parsed.rows };
      }
    }

    throw new ParserError(
      ERROR_CODES.CORRUPTED_FILE,
      'Could not read this Excel file. It may be corrupted or in an unsupported legacy format.',
      { recoverable: true, suggestedAction: 'Try saving as .xlsx or .csv and re-uploading.' }
    );
  }

  const sheets = [];
  let bestSheet = null;
  let bestScore = -1;

  for (const sheetName of workbook.SheetNames || []) {
    const ws = workbook.Sheets[sheetName];
    if (!ws) continue;
    const rawGrid = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });
    const rows = rawGrid.map(row =>
      (Array.isArray(row) ? row : []).map(cell => {
        if (cell instanceof Date) return formatLocalDate(cell);
        if (cell === null || cell === undefined) return '';
        return String(cell).trim();
      })
    ).filter(r => r.some(c => c.length > 0));

    const score = scoreGridAsStatement(rows);
    sheets.push({ name: sheetName, rows, score });
    if (score > bestScore) {
      bestScore = score;
      bestSheet = { name: sheetName, rows };
    }
  }

  if (!bestSheet) {
    return { sheets: [], selectedSheet: null, rows: [] };
  }

  return {
    sheets,
    selectedSheet: bestSheet.name,
    rows: bestSheet.rows
  };
}
