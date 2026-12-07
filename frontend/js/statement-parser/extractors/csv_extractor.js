/**
 * CoinSight — RFC-4180 Streaming CSV / TSV / HTML-Table Extractor
 *
 * Fixes:
 * - Preserves quoted multiline narrations instead of splitting on \n first
 * - Properly unescapes "" -> "
 * - Auto-detects delimiter (comma, semicolon, tab, pipe) using quote-aware line consistency
 * - Parses HTML <table> bank exports disguised as .xls (SBI / HDFC legacy portals) without DOM/eval
 */

export function decodeTextBuffer(bytes) {
  if (bytes.length >= 2) {
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) {
      return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    }
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) {
      return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '');
}

export function detectDelimiter(text) {
  const candidates = [',', '\t', ';', '|'];
  const sample = text.slice(0, 16384);
  const scores = {};

  for (const delim of candidates) {
    const counts = [];
    let currentCount = 0;
    let inQuotes = false;

    for (let i = 0; i < sample.length; i++) {
      const ch = sample[i];
      if (ch === '"') {
        if (inQuotes && sample[i + 1] === '"') {
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delim && !inQuotes) {
        currentCount++;
      } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
        if (ch === '\r' && sample[i + 1] === '\n') i++;
        if (currentCount > 0) counts.push(currentCount);
        currentCount = 0;
        if (counts.length >= 40) break;
      }
    }
    if (currentCount > 0) counts.push(currentCount);

    if (counts.length === 0) {
      scores[delim] = 0;
      continue;
    }

    // Mode frequency bonus: bank statement tables have consistent column counts across rows
    const freq = new Map();
    let maxFreq = 0;
    for (const c of counts) {
      const next = (freq.get(c) || 0) + 1;
      freq.set(c, next);
      if (c >= 2 && next > maxFreq) maxFreq = next;
    }
    const totalHits = counts.reduce((a, b) => a + b, 0);
    scores[delim] = maxFreq * 10 + Math.min(totalHits, 50);
  }

  let bestDelim = ',';
  let bestScore = -1;
  for (const delim of candidates) {
    if (scores[delim] > bestScore) {
      bestScore = scores[delim];
      bestDelim = delim;
    }
  }
  return bestScore > 0 ? bestDelim : ',';
}

/**
 * Full RFC-4180 streaming CSV parser.
 * @param {string} rawText
 * @param {string} [forcedDelimiter]
 * @returns {{ rows: string[][], delimiter: string }}
 */
export function parseCSVToGrid(rawText, forcedDelimiter = null) {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return { rows: [], delimiter: ',' };

  const delimiter = forcedDelimiter || detectDelimiter(text);
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        cell += ' '; // Flatten internal multiline narration cleanly
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"' && cell.trim().length === 0) {
        cell = '';
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell.trim());
        cell = '';
        if (row.some(c => c.length > 0)) {
          rows.push(row);
        }
        row = [];
      } else {
        cell += ch;
      }
    }
  }

  // Final cell/row
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some(c => c.length > 0)) {
      rows.push(row);
    }
  }

  return { rows, delimiter };
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Safely parses HTML <table> statements (e.g. SBI/HDFC legacy .xls exports)
 * without executing any scripts or requiring DOMParser.
 */
export function parseHTMLTableToGrid(html) {
  const cleaned = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch;

  while ((trMatch = trRe.exec(cleaned)) !== null) {
    const trBody = trMatch[1];
    const cells = [];
    const cellRe = /<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch;

    while ((cellMatch = cellRe.exec(trBody)) !== null) {
      const text = decodeHtmlEntities(cellMatch[1].replace(/<[^>]+>/g, ' '));
      cells.push(text);
    }
    if (cells.some(c => c.length > 0)) {
      rows.push(cells);
    }
  }

  return { rows, delimiter: 'html' };
}
