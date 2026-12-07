/**
 * CoinSight — Multi-Line & Cross-Page Transaction Row Reconstructor
 *
 * Reconstructs fragmented PDF and tabular rows into complete transaction blocks:
 * - Joins multi-line descriptions & wrapped 2-line dates ("05 Jan" + "2025")
 * - Handles leading S.No. columns (never requires ^ anchor on dates)
 * - Captures bottom-aligned amounts sitting on continuation lines
 * - Continues across page boundaries while stripping repeated headers, page numbers,
 *   carried-forward/brought-forward lines, disclaimers, and ads
 */

import { normalizeDate, isWrappedDatePrefix, isWrappedYearSuffix } from './date_normalizer.js';
import { extractMonetaryTokens, parseColumnAmountCell } from './amount_normalizer.js';

const SKIPPABLE_NOISE_PATTERNS = [
  /\bpage\s+\d+(?:\s+of\s+\d+)?\b/i,
  /\bbrought\s+forward\b|\bb\/f\b/i,
  /\bcarried\s+forward\b|\bc\/f\b/i,
  /\bopening\s+balance\b/i,
  /\bclosing\s+balance\s*(?:includes|:)/i,
  /\bcontinued\s+(?:on|from)\b/i,
  /\bcomputer\s+generated\b|\bdoes\s+not\s+require\s+(?:a\s+)?signature\b/i,
  /\bplease\s+do\s+not\s+share\b|\bnever\s+share\s+(?:your\s+)?(?:otp|pin|password)\b/i,
  /\bregistered\s+office\b|\bcin\s*:\s*l\d+/i,
  /\bdisclaimer\b|\bterms\s*(?:and|&)\s*conditions\b/i,
  /^\*+$/
];

const TERMINAL_SUMMARY_PATTERNS = [
  /^\s*(?:statement\s+summary|end\s+of\s+statement|grand\s+total)\b/i,
  /^\s*total\s*(?:debits?|credits?|withdrawals?|deposits?)?\s*[:\-]?\s*(?:₹|rs|inr|\d)/i
];

export function isSkippableNoiseRow(text) {
  const s = String(text || '').trim();
  if (!s) return true;
  if (/^[-_=*•\s]{4,}$/.test(s)) return true;
  return SKIPPABLE_NOISE_PATTERNS.some(re => re.test(s));
}

export function isTerminalSummaryRow(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  return TERMINAL_SUMMARY_PATTERNS.some(re => re.test(s));
}

function isRepeatedColumnHeader(row) {
  const s = String(row.rawText || row.text || '').toLowerCase();
  const hits = [
    /\b(?:txn|tran|transaction|value)?\s*date\b/.test(s),
    /\b(?:narration|particulars|description|remarks)\b/.test(s),
    /\b(?:withdrawal|debit|deposit|credit|amount)\b/.test(s),
    /\b(?:balance|bal)\b/.test(s)
  ].filter(Boolean).length;
  return hits >= 3;
}

/**
 * Reconstructs transactions from coordinate-bucketed PDF rows (`bucketedRows`).
 */
export function reconstructFromBucketedRows(bucketedRows, { statementPeriod = null } = {}) {
  const blocks = [];
  const footerLines = [];
  let current = null;
  let pendingWrappedDate = null;
  let inSummaryFooter = false;

  const flushCurrent = () => {
    if (!current) return;
    current.description = current.descParts.join(' ').replace(/\s{2,}/g, ' ').trim();
    blocks.push(current);
    current = null;
  };

  for (let i = 0; i < bucketedRows.length; i++) {
    const row = bucketedRows[i];
    const rawText = (row.rawText || '').trim();

    if (!rawText) continue;

    if (isTerminalSummaryRow(rawText)) {
      flushCurrent();
      inSummaryFooter = true;
      footerLines.push(rawText);
      continue;
    }

    if (inSummaryFooter) {
      // Only resume if a clear new transaction date appears (e.g. a mid-file sub-total)
      const maybeDate = normalizeDate(row.date, { statementPeriod });
      if (!maybeDate) {
        footerLines.push(rawText);
        continue;
      }
      inSummaryFooter = false;
    }

    if (isRepeatedColumnHeader(row) || isSkippableNoiseRow(rawText)) {
      if (/\b(?:opening|closing|total)\b/i.test(rawText)) {
        footerLines.push(rawText);
      }
      continue;
    }

    // Handle 2-line wrapped date inside Date column (e.g. "05 Jan" followed by "2025")
    let dateCell = (row.date || '').trim();
    if (pendingWrappedDate && isWrappedYearSuffix(dateCell)) {
      dateCell = `${pendingWrappedDate.prefix} ${dateCell}`;
      pendingWrappedDate = null;
    } else if (isWrappedDatePrefix(dateCell) && i + 1 < bucketedRows.length) {
      const nextDateCell = (bucketedRows[i + 1].date || '').trim();
      if (isWrappedYearSuffix(nextDateCell)) {
        pendingWrappedDate = { prefix: dateCell };
        // Combine current row's other columns into a staging block
        const joinedDate = `${dateCell} ${nextDateCell}`;
        const parsedJoined = normalizeDate(joinedDate, { statementPeriod });
        if (parsedJoined) {
          flushCurrent();
          current = initBlockFromBucket(row, parsedJoined, statementPeriod);
          // Clear pending since we already resolved it cleanly
          pendingWrappedDate = null;
          // Consume year token on next row while keeping next row's description/amounts
          bucketedRows[i + 1] = { ...bucketedRows[i + 1], date: '' };
          continue;
        }
      }
    }

    const parsedDate = normalizeDate(dateCell, { statementPeriod });

    if (parsedDate) {
      flushCurrent();
      current = initBlockFromBucket(row, parsedDate, statementPeriod);
    } else if (current) {
      // Continuation line for current transaction (wrapped narration OR bottom-aligned amounts!)
      if (row.description) current.descParts.push(row.description);
      if (row.ref && !current.ref) current.ref = row.ref.trim();
      if (row.valueDate && !current.valueDate) {
        current.valueDate = normalizeDate(row.valueDate, { statementPeriod });
      }
      if (row.debit && !current.debitCell) current.debitCell = row.debit.trim();
      if (row.credit && !current.creditCell) current.creditCell = row.credit.trim();
      if (row.amount && !current.amountCell) current.amountCell = row.amount.trim();
      if (row.type && !current.typeCell) current.typeCell = row.type.trim();
      if (row.balance) current.balanceCell = row.balance.trim();
      if (row.minOcrConfidence !== null && row.minOcrConfidence !== undefined) {
        current.minOcrConfidence = current.minOcrConfidence === null
          ? row.minOcrConfidence
          : Math.min(current.minOcrConfidence, row.minOcrConfidence);
      }
      current.rawLines.push(rawText);
    }
  }

  flushCurrent();
  return { blocks, footerLines };
}

function initBlockFromBucket(row, parsedDate, statementPeriod) {
  return {
    transactionDate: parsedDate,
    valueDate: row.valueDate ? normalizeDate(row.valueDate, { statementPeriod }) : null,
    descParts: row.description ? [row.description] : [],
    ref: row.ref ? row.ref.trim() : null,
    debitCell: row.debit ? row.debit.trim() : '',
    creditCell: row.credit ? row.credit.trim() : '',
    amountCell: row.amount ? row.amount.trim() : '',
    typeCell: row.type ? row.type.trim() : '',
    balanceCell: row.balance ? row.balance.trim() : '',
    sourcePage: row.pageNumber || 1,
    sourceRow: row.rowNumber || 0,
    minOcrConfidence: row.minOcrConfidence ?? null,
    rawLines: [row.rawText || '']
  };
}

/**
 * Headerless PDF fallback reconstructor:
 * Allows optional leading serial numbers, supports wrapped 2-line dates,
 * buffers multi-line narrations BEFORE checking for bottom-aligned amounts,
 * and skips 0.00 column placeholders when selecting the transaction amount.
 */
const LINE_DATE_PREFIX_RE = /^(?:(\d{1,5})\s+)?(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}[\s\-/.]+[A-Za-z]{3,9},?[\s\-/.]+\d{2,4}|\d{4}[\/\-.]\d{1,2}[\/\-.]\d{1,2})\b/;

export function reconstructFromVisualLines(visualRows, { statementPeriod = null } = {}) {
  const blocks = [];
  const footerLines = [];
  let current = null;
  let inSummaryFooter = false;

  const finalizeBlock = (blk) => {
    if (!blk) return;
    const combinedText = blk.bodyParts.join(' ').replace(/\s{2,}/g, ' ').trim();
    const tokens = extractMonetaryTokens(combinedText);
    if (tokens.length === 0) return;

    // Strip matched monetary tokens from narration
    let descText = combinedText;
    // Strip right-to-left using original indices so text stays clean
    for (let k = tokens.length - 1; k >= 0; k--) {
      const t = tokens[k];
      descText = descText.slice(0, t.index) + ' ' + descText.slice(t.endIndex);
    }
    descText = descText.replace(/\s{2,}/g, ' ').trim();

    // Pick tx amount and balance while ignoring 0.00 empty-column placeholders!
    let txToken = null;
    let balanceToken = null;

    if (tokens.length >= 2) {
      balanceToken = tokens[tokens.length - 1];
      const candidates = tokens.slice(0, -1);
      txToken = candidates.find(t => (t.absPaise || 0) > 0) || candidates[0];
    } else {
      txToken = tokens[0];
    }

    if (!txToken || (txToken.absPaise || 0) <= 0) return;

    blocks.push({
      transactionDate: blk.transactionDate,
      valueDate: null,
      description: descText,
      ref: null,
      debitCell: txToken.indicator === 'DR' ? txToken.raw : '',
      creditCell: txToken.indicator === 'CR' ? txToken.raw : '',
      amountCell: txToken.raw,
      typeCell: txToken.indicator || '',
      balanceCell: balanceToken ? balanceToken.raw : '',
      sourcePage: blk.sourcePage,
      sourceRow: blk.sourceRow,
      minOcrConfidence: blk.minOcrConfidence,
      rawLines: blk.rawLines
    });
  };

  for (let i = 0; i < visualRows.length; i++) {
    const vr = visualRows[i];
    const line = (vr.text || '').trim();
    if (!line) continue;

    if (isTerminalSummaryRow(line)) {
      finalizeBlock(current);
      current = null;
      inSummaryFooter = true;
      footerLines.push(line);
      continue;
    }

    if (inSummaryFooter) {
      if (!LINE_DATE_PREFIX_RE.test(line)) {
        footerLines.push(line);
        continue;
      }
      inSummaryFooter = false;
    }

    if (isRepeatedColumnHeader(vr) || isSkippableNoiseRow(line)) {
      if (/\b(?:opening|closing|total)\b/i.test(line)) footerLines.push(line);
      continue;
    }

    const m = line.match(LINE_DATE_PREFIX_RE);
    if (m) {
      const parsedDate = normalizeDate(m[2], { statementPeriod });
      if (parsedDate) {
        finalizeBlock(current);
        const rest = line.slice(m[0].length).trim();
        let minConf = null;
        for (const t of vr.tokens || []) {
          if (t.ocrConfidence !== null && t.ocrConfidence !== undefined) {
            minConf = minConf === null ? t.ocrConfidence : Math.min(minConf, t.ocrConfidence);
          }
        }
        current = {
          transactionDate: parsedDate,
          bodyParts: rest ? [rest] : [],
          sourcePage: vr.pageNumber || 1,
          sourceRow: vr.rowNumber || 0,
          minOcrConfidence: minConf,
          rawLines: [line]
        };
        continue;
      }
    }

    if (current) {
      current.bodyParts.push(line);
      current.rawLines.push(line);
    }
  }

  finalizeBlock(current);
  return { blocks, footerLines };
}

/**
 * Helper to parse a block's numeric cells uniformly.
 */
export function resolveBlockAmounts(block) {
  const debit = parseColumnAmountCell(block.debitCell);
  const credit = parseColumnAmountCell(block.creditCell);
  const amount = parseColumnAmountCell(block.amountCell);
  const balance = parseColumnAmountCell(block.balanceCell);
  return { debit, credit, amount, balance };
}
