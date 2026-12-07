/**
 * CoinSight — Monetary Token & Cell Amount Normalizer
 */

import { parsePaise } from '../core/money.js';

// Strict decimal or currency-prefixed token for headerless/inline PDF text extraction.
// Matches: "1,25,000.50", "450.00 CR", "₹500", "Rs. 1,200", "(350.00)"
const PDF_AMOUNT_TOKEN_RE = /(?:(?:₹|Rs\.?|INR)\s*)?(?:\(\s*)?(?:(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}|(?:₹|Rs\.?|INR)\s*(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?)(?:\s*\))?(?:\s*(?:CR|DR|Credit|Debit|C|D)\.?)?\b/gi;

/**
 * Extracts structured monetary tokens from a freeform PDF text segment
 * while ignoring bare integer reference IDs (e.g. 428935, 123456789012).
 */
export function extractMonetaryTokens(text) {
  const str = String(text || '');
  const tokens = [];
  let m;
  const re = new RegExp(PDF_AMOUNT_TOKEN_RE.source, 'gi');

  while ((m = re.exec(str)) !== null) {
    const raw = m[0].trim();
    // Skip if preceded immediately by a slash/ref separator like UPI/1234.56 or FX rate
    const before = str.slice(Math.max(0, m.index - 8), m.index).toLowerCase();
    if (/(?:usd|eur|gbp|rate|fx|@)\s*$/.test(before)) {
      continue;
    }

    const parsed = parsePaise(raw);
    if (parsed.absPaise !== null) {
      tokens.push({
        raw,
        index: m.index,
        endIndex: m.index + m[0].length,
        ...parsed
      });
    }
  }

  return tokens;
}

/**
 * Picks the numeric value from a known table column cell (allows whole numbers like "500").
 */
export function parseColumnAmountCell(cellText) {
  return parsePaise(cellText);
}
