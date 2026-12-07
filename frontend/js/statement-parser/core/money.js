/**
 * CoinSight — Exact Integer-Paise Monetary Arithmetic
 *
 * Avoids binary floating-point drift (e.g., 0.1 + 0.2 !== 0.3) by parsing
 * and accumulating all monetary values as integer minor units (paise, 1 INR = 100 paise).
 * Distinguishes null (empty/unparseable) from explicit zero (0.00).
 */

const EMPTY_SENTINELS = new Set(['', '-', '--', '---', 'nil', 'null', 'na', 'n/a', 'none']);

/**
 * Parses a raw Indian or Western monetary cell/token into exact integer paise.
 *
 * @param {string|number|null|undefined} raw
 * @returns {{
 *   paise: number | null,
 *   absPaise: number | null,
 *   sign: -1 | 0 | 1,
 *   indicator: 'DR' | 'CR' | null,
 *   explicitZero: boolean
 * }}
 */
export function parsePaise(raw) {
  if (raw === null || raw === undefined) {
    return { paise: null, absPaise: null, sign: 0, indicator: null, explicitZero: false };
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { paise: null, absPaise: null, sign: 0, indicator: null, explicitZero: false };
    }
    const paise = Math.round(raw * 100);
    return {
      paise,
      absPaise: Math.abs(paise),
      sign: paise > 0 ? 1 : paise < 0 ? -1 : 0,
      indicator: null,
      explicitZero: paise === 0
    };
  }

  let str = String(raw).trim();
  if (!str || EMPTY_SENTINELS.has(str.toLowerCase())) {
    return { paise: null, absPaise: null, sign: 0, indicator: null, explicitZero: false };
  }

  let indicator = null;
  let negative = false;

  // Detect parentheses negative format: (1,250.50)
  if (/^\(.*\)$/.test(str)) {
    negative = true;
    str = str.slice(1, -1).trim();
  }

  // Extract trailing or leading CR/DR/C/D indicator
  const trailInd = str.match(/[\s(]+(CR|DR|CREDIT|DEBIT|C|D)\.?\s*\)?$/i);
  if (trailInd) {
    const tok = trailInd[1].toUpperCase();
    indicator = tok.startsWith('C') ? 'CR' : 'DR';
    str = str.slice(0, trailInd.index).trim();
  } else {
    const stuckInd = str.match(/(\d)(CR|DR)\.?$/i);
    if (stuckInd) {
      indicator = stuckInd[2].toUpperCase();
      str = str.slice(0, stuckInd.index + 1).trim();
    }
  }

  const leadInd = str.match(/^(CR|DR)\s+/i);
  if (leadInd) {
    indicator = leadInd[1].toUpperCase();
    str = str.slice(leadInd[0].length).trim();
  }

  // Strip currency markers
  str = str.replace(/(?:rs\.?|inr|usd|eur|gbp|[₹$€£])/gi, '').trim();

  // Leading +/-
  if (str.startsWith('-')) {
    negative = true;
    str = str.slice(1).trim();
  } else if (str.startsWith('+')) {
    str = str.slice(1).trim();
  }

  // Trailing minus (some bank formats: "450.00-")
  if (str.endsWith('-')) {
    negative = true;
    str = str.slice(0, -1).trim();
  }

  // Strip grouping commas and whitespace
  str = str.replace(/[,\s]/g, '');

  if (!str || !/^\d+(?:\.\d+)?$/.test(str)) {
    return { paise: null, absPaise: null, sign: 0, indicator, explicitZero: false };
  }

  // Exact string-based decimal -> integer paise conversion (no binary float multiply)
  const [intPart, fracPartRaw = ''] = str.split('.');
  const rupees = Number(intPart);
  if (!Number.isSafeInteger(rupees)) {
    return { paise: null, absPaise: null, sign: 0, indicator, explicitZero: false };
  }

  const paddedFrac = (fracPartRaw + '000').slice(0, 3);
  let paiseFrac = Number(paddedFrac.slice(0, 2));
  const thirdDigit = Number(paddedFrac[2]);
  if (thirdDigit >= 5) {
    paiseFrac += 1;
  }

  let absPaise = rupees * 100 + paiseFrac;
  if (!Number.isSafeInteger(absPaise)) {
    return { paise: null, absPaise: null, sign: 0, indicator, explicitZero: false };
  }

  const explicitZero = absPaise === 0;
  const paise = negative && absPaise > 0 ? -absPaise : absPaise;
  const sign = paise > 0 ? 1 : paise < 0 ? -1 : 0;

  return { paise, absPaise, sign, indicator, explicitZero };
}

/**
 * Convenience helper returning absolute numeric INR value (for legacy API compatibility).
 * Returns 0 if null/invalid.
 */
export function parseAmount(raw) {
  const res = parsePaise(raw);
  return res.absPaise !== null ? res.absPaise / 100 : 0;
}

export function paiseToNumber(paise) {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return null;
  return Number((paise / 100).toFixed(2));
}

export function formatPaiseDecimal(paise) {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return null;
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const dec = String(abs % 100).padStart(2, '0');
  return `${sign}${rupees}.${dec}`;
}

export function formatINR(paise) {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return '—';
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.round(paise)) / 100;
  return `${sign}₹${abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function addPaise(a, b) {
  return (a || 0) + (b || 0);
}

export function subPaise(a, b) {
  return (a || 0) - (b || 0);
}
