/**
 * CoinSight — Base Bank Parser Adapter
 *
 * Provides shared multi-layout tabular & PDF extraction pipelines,
 * content-verified header scoring, content-sniffed column fallback,
 * and normalized transaction assembly.
 */

import { classifyHeaderRole } from '../extractors/table_extractor.js';
import { createNormalizedTransaction } from '../core/models.js';
import { parsePaise } from '../core/money.js';
import { normalizeDate } from '../processing/date_normalizer.js';
import { cleanDescription, extractPaymentMetadata } from '../processing/narration_processor.js';
import { classifyTransaction } from '../processing/transaction_classifier.js';
import { inferCategory } from '../processing/categorizer.js';
import {
  isSkippableNoiseRow,
  isTerminalSummaryRow,
  reconstructFromBucketedRows,
  reconstructFromVisualLines,
  resolveBlockAmounts
} from '../processing/row_reconstructor.js';

export function detectColumnsFromHeaders(headers) {
  const mapping = {
    serial: -1,
    date: -1,
    valueDate: -1,
    description: -1,
    debit: -1,
    credit: -1,
    amount: -1,
    balance: -1,
    type: -1,
    ref: -1,
    branch: -1
  };

  (headers || []).forEach((rawH, idx) => {
    const role = classifyHeaderRole(rawH);
    if (!role) return;
    if (mapping[role] < 0) {
      mapping[role] = idx;
    } else if (role === 'date' && mapping.valueDate < 0) {
      mapping.valueDate = idx;
    }
  });

  return mapping;
}

function hasDataRowsFollowing(rows, headerIdx, mapping) {
  let validHits = 0;
  const limit = Math.min(rows.length, headerIdx + 8);

  for (let i = headerIdx + 1; i < limit; i++) {
    const r = rows[i];
    if (!r || r.length < 2) continue;
    const d = mapping.date >= 0 ? normalizeDate(r[mapping.date]) : null;
    const hasMoney =
      (mapping.debit >= 0 && parsePaise(r[mapping.debit]).absPaise !== null) ||
      (mapping.credit >= 0 && parsePaise(r[mapping.credit]).absPaise !== null) ||
      (mapping.amount >= 0 && parsePaise(r[mapping.amount]).absPaise !== null);

    if (d && hasMoney) validHits++;
  }
  return validHits > 0;
}

export function findTabularHeaderRow(rows) {
  let best = null;
  const maxScan = Math.min(rows.length, 60);

  for (let i = 0; i < maxScan; i++) {
    const row = rows[i];
    if (!row || row.filter(c => String(c || '').trim().length > 0).length < 2) continue;

    const map = detectColumnsFromHeaders(row);
    let score = 0;
    if (map.date >= 0) score += 3;
    if (map.description >= 0) score += 3;
    if (map.debit >= 0) score += 2;
    if (map.credit >= 0) score += 2;
    if (map.amount >= 0) score += 2;
    if (map.balance >= 0) score += 1;
    if (map.type >= 0) score += 1;

    if (map.date < 0 || (map.description < 0 && map.debit < 0 && map.amount < 0)) continue;

    const confirmedByData = hasDataRowsFollowing(rows, i, map);
    const effectiveScore = score + (confirmedByData ? 10 : 0);

    if (!best || effectiveScore > best.effectiveScore) {
      best = { headerIdx: i, mapping: map, score, effectiveScore, confirmedByData };
    }
    if (confirmedByData && score >= 7) break;
  }

  return best;
}

/**
 * Content-based column sniffing fallback for headerless CSV/Excel tables.
 */
export function sniffColumnsByContent(rows) {
  if (!rows || rows.length === 0) return null;
  const colCount = Math.max(...rows.slice(0, 20).map(r => r.length));
  if (colCount < 3) return null;

  const stats = Array.from({ length: colCount }, () => ({
    dates: 0,
    amounts: 0,
    drcr: 0,
    totalLen: 0,
    nonEmpty: 0
  }));

  const sampleRows = rows.slice(0, 30);
  for (const r of sampleRows) {
    for (let c = 0; c < colCount; c++) {
      const val = String(r[c] ?? '').trim();
      if (!val) continue;
      stats[c].nonEmpty++;
      stats[c].totalLen += val.length;
      if (normalizeDate(val)) stats[c].dates++;
      if (/^(?:cr|dr|credit|debit|c|d)$/i.test(val)) stats[c].drcr++;
      else if (parsePaise(val).absPaise !== null && !/^\d{6,}$/.test(val.replace(/,/g, ''))) {
        stats[c].amounts++;
      }
    }
  }

  const mapping = {
    serial: -1, date: -1, valueDate: -1, description: -1,
    debit: -1, credit: -1, amount: -1, balance: -1, type: -1, ref: -1, branch: -1
  };

  // Date column = highest date hits
  let bestDateHits = 0;
  stats.forEach((s, idx) => {
    if (s.dates > bestDateHits && s.dates >= 2) {
      bestDateHits = s.dates;
      mapping.date = idx;
    }
  });

  // Type column = highest DR/CR hits
  stats.forEach((s, idx) => {
    if (idx !== mapping.date && s.drcr >= 2 && mapping.type < 0) {
      mapping.type = idx;
    }
  });

  // Description = longest average non-date/non-numeric text column
  let bestAvgLen = 0;
  stats.forEach((s, idx) => {
    if (idx === mapping.date || idx === mapping.type || s.nonEmpty === 0) return;
    if (s.amounts > s.nonEmpty * 0.5) return;
    const avg = s.totalLen / s.nonEmpty;
    if (avg > bestAvgLen) {
      bestAvgLen = avg;
      mapping.description = idx;
    }
  });

  // Numeric columns left-to-right
  const numCols = stats
    .map((s, idx) => ({ idx, hits: s.amounts }))
    .filter(x => x.idx !== mapping.date && x.idx !== mapping.description && x.idx !== mapping.type && x.hits >= 2)
    .map(x => x.idx);

  if (numCols.length >= 3) {
    mapping.debit = numCols[0];
    mapping.credit = numCols[1];
    mapping.balance = numCols[numCols.length - 1];
  } else if (numCols.length === 2) {
    mapping.amount = numCols[0];
    mapping.balance = numCols[1];
  } else if (numCols.length === 1) {
    mapping.amount = numCols[0];
  }

  if (mapping.date < 0 || (mapping.amount < 0 && mapping.debit < 0)) return null;
  return mapping;
}

export class BaseBankParser {
  constructor(config) {
    this.bankId = config.bankId;
    this.bankName = config.bankName;
    this.supportTier = config.supportTier || 'experimental';
    this.supportedLayouts = config.supportedLayouts || [];
  }

  canParse(bankDetection) {
    return bankDetection?.bankId === this.bankId;
  }

  /**
   * Bank-specific hook to clean or pre-normalize raw cell text before classification.
   */
  preprocessBlock(block) {
    return block;
  }

  /**
   * Bank-specific row filter (optional override).
   */
  shouldSkipTabularRow(row, mapping) {
    const joined = row.join(' ');
    if (isSkippableNoiseRow(joined)) return true;
    // Skip repeated header rows inside multi-page CSV/Excel exports
    const dateVal = mapping.date >= 0 ? String(row[mapping.date] || '').trim().toLowerCase() : '';
    if (dateVal === 'date' || dateVal === 'txn date' || dateVal === 'tran date') return true;
    return false;
  }

  parseTabular(grid, ctx = {}) {
    const rows = grid?.rows || [];
    if (rows.length < 2) return { transactions: [], headerIdx: -1, mapping: null, footerLines: [], preambleLines: [] };

    let headerIdx = -1;
    let mapping = null;
    let mappingSource = 'header';

    if (ctx.manualMapping) {
      headerIdx = Number.isInteger(ctx.manualMapping.headerIdx) ? ctx.manualMapping.headerIdx : 0;
      mapping = ctx.manualMapping.mapping;
      mappingSource = 'manual';
    } else {
      const detected = findTabularHeaderRow(rows);
      if (detected) {
        headerIdx = detected.headerIdx;
        mapping = detected.mapping;
      } else {
        const sniffed = sniffColumnsByContent(rows);
        if (sniffed) {
          headerIdx = -1;
          mapping = sniffed;
          mappingSource = 'sniffed';
        }
      }
    }

    if (!mapping || mapping.date < 0) {
      return {
        transactions: [],
        headerIdx: -1,
        mapping: null,
        mappingSource: 'none',
        preambleLines: rows.slice(0, 20).map(r => r.join(' ')),
        footerLines: []
      };
    }

    const preambleLines = headerIdx > 0
      ? rows.slice(0, headerIdx).map(r => r.join(' '))
      : rows.slice(0, 15).map(r => r.join(' '));

    const footerLines = [];
    const blocks = [];
    let current = null;
    let inSummary = false;

    for (let i = headerIdx + 1; i < rows.length; i++) {
      const row = rows[i];
      const lineText = row.join(' ').trim();
      const rawCommaLine = row.join(',').replace(/,+$/, '').trim();
      if (!lineText) continue;

      if (isTerminalSummaryRow(lineText)) {
        if (current) {
          blocks.push(current);
          current = null;
        }
        inSummary = true;
        footerLines.push(rawCommaLine);
        continue;
      }

      if (inSummary) {
        const maybeDate = normalizeDate(row[mapping.date], { statementPeriod: ctx.statementPeriod });
        if (!maybeDate) {
          footerLines.push(rawCommaLine);
          continue;
        }
        inSummary = false;
      }

      if (this.shouldSkipTabularRow(row, mapping)) {
        if (/\b(?:opening|closing|total)\b/i.test(lineText)) footerLines.push(rawCommaLine);
        continue;
      }

      const rawDate = row[mapping.date];
      const parsedDate = normalizeDate(rawDate, { statementPeriod: ctx.statementPeriod });

      if (parsedDate) {
        if (current) blocks.push(current);
        current = {
          transactionDate: parsedDate,
          valueDate: mapping.valueDate >= 0 ? normalizeDate(row[mapping.valueDate], { statementPeriod: ctx.statementPeriod }) : null,
          descParts: mapping.description >= 0 && row[mapping.description] ? [String(row[mapping.description]).trim()] : [],
          ref: mapping.ref >= 0 && row[mapping.ref] ? String(row[mapping.ref]).trim() : null,
          debitCell: mapping.debit >= 0 ? String(row[mapping.debit] ?? '') : '',
          creditCell: mapping.credit >= 0 ? String(row[mapping.credit] ?? '') : '',
          amountCell: mapping.amount >= 0 ? String(row[mapping.amount] ?? '') : '',
          typeCell: mapping.type >= 0 ? String(row[mapping.type] ?? '') : '',
          balanceCell: mapping.balance >= 0 ? String(row[mapping.balance] ?? '') : '',
          sourcePage: 1,
          sourceRow: i + 1,
          minOcrConfidence: null,
          rawLines: [row.join(' | ')]
        };
      } else if (current) {
        // Continuation row in spreadsheet
        const descCol = mapping.description >= 0 ? String(row[mapping.description] || '').trim() : '';
        if (descCol) current.descParts.push(descCol);
        if (!current.debitCell && mapping.debit >= 0 && row[mapping.debit]) current.debitCell = String(row[mapping.debit]);
        if (!current.creditCell && mapping.credit >= 0 && row[mapping.credit]) current.creditCell = String(row[mapping.credit]);
        if (!current.amountCell && mapping.amount >= 0 && row[mapping.amount]) current.amountCell = String(row[mapping.amount]);
        if (!current.balanceCell && mapping.balance >= 0 && row[mapping.balance]) current.balanceCell = String(row[mapping.balance]);
        current.rawLines.push(row.join(' | '));
      }
    }

    if (current) blocks.push(current);

    const finalizedBlocks = blocks.map(b => ({
      ...b,
      description: b.descParts.join(' ').replace(/\s{2,}/g, ' ').trim()
    }));

    const transactions = this.buildTransactionsFromBlocks(finalizedBlocks, ctx);

    return {
      transactions,
      headerIdx,
      mapping,
      mappingSource,
      preambleLines,
      footerLines
    };
  }

  parsePdf(pdfTableData, ctx = {}) {
    let result;
    if (pdfTableData.hasTableStructure && pdfTableData.bucketedRows.length > 0) {
      result = reconstructFromBucketedRows(pdfTableData.bucketedRows, {
        statementPeriod: ctx.statementPeriod
      });
    } else {
      result = reconstructFromVisualLines(pdfTableData.allVisualRows, {
        statementPeriod: ctx.statementPeriod
      });
    }

    const transactions = this.buildTransactionsFromBlocks(result.blocks, ctx);
    return {
      transactions,
      footerLines: result.footerLines,
      strategy: pdfTableData.hasTableStructure ? 'coordinate_table' : 'visual_line_fallback'
    };
  }

  buildTransactionsFromBlocks(blocks, ctx = {}) {
    const transactions = [];
    let prevBalancePaise = ctx.openingBalancePaise ?? null;
    const accountType = ctx.accountType || 'savings';
    const orderHint = blocks.length >= 2 && blocks[0].transactionDate > blocks[blocks.length - 1].transactionDate
      ? 'desc'
      : 'asc';

    for (let i = 0; i < blocks.length; i++) {
      const blk = this.preprocessBlock({ ...blocks[i] }, ctx);
      const originalDesc = blk.description || blk.rawLines.join(' ');
      if (!originalDesc) continue;

      const { balance } = resolveBlockAmounts(blk);
      const balancePaise = balance.paise;

      const cls = classifyTransaction({
        debitCell: blk.debitCell,
        creditCell: blk.creditCell,
        typeCell: blk.typeCell,
        amountCell: blk.amountCell,
        description: originalDesc,
        balancePaise,
        prevBalancePaise,
        chronologicalOrder: orderHint,
        accountType
      });

      if (cls.amountPaise === null || cls.amountPaise <= 0) continue;

      if (balancePaise !== null) {
        prevBalancePaise = balancePaise;
      }

      const { paymentMethod, referenceNumber, merchant } = extractPaymentMetadata(originalDesc, blk.ref);
      const cleanedDesc = cleanDescription(originalDesc);
      const category = inferCategory(cleanedDesc + ' ' + originalDesc, cls.type, merchant);

      const ocrLow = blk.minOcrConfidence !== null && blk.minOcrConfidence !== undefined && blk.minOcrConfidence < 75;

      transactions.push(createNormalizedTransaction({
        transaction_date: blk.transactionDate,
        value_date: blk.valueDate,
        description: cleanedDesc,
        original_description: originalDesc,
        reference_number: referenceNumber,
        amount_paise: cls.amountPaise,
        direction: cls.direction,
        balance_paise: balancePaise,
        bank: this.bankId,
        account_type: accountType,
        payment_method: paymentMethod,
        merchant,
        category,
        source_page: blk.sourcePage || 1,
        source_row: blk.sourceRow || (i + 1),
        is_cc_payment: cls.isCcPayment,
        ocr_low_confidence: ocrLow,
        warnings: cls.warnings,
        _original: blk.rawLines.join(' | ')
      }));
    }

    return transactions;
  }
}
