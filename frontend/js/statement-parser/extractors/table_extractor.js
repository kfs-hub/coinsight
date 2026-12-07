/**
 * CoinSight — Coordinate-Based PDF Table Header & Column Band Extractor
 *
 * Handles both bordered and borderless PDF tables:
 * - Detects single-line and stacked two-line column headers (e.g., "Withdrawal\nAmt.")
 * - Computes horizontal X-intervals [xMin, xMax] for each column role
 * - Buckets visual rows into structured column cells so Debit vs Credit vs Balance
 *   are determined geometrically rather than guessed from space-joined strings.
 */

import { clusterPageTokensIntoRows, computeMedianFontHeight } from './coordinate_extractor.js';

export function normalizeHeaderLabel(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyHeaderRole(rawLabel) {
  const h = normalizeHeaderLabel(rawLabel);
  if (!h) return null;

  // Serial No / Row index
  if (/^(?:s\.?\s*no|sl\.?\s*no|sr\.?\s*no|serial|sno)\.?$/i.test(h) || h === '#') {
    return 'serial';
  }
  // Combined DR/CR type indicator MUST be checked BEFORE debit/credit!
  if (
    h === 'type' || h === 'dr cr' || h === 'cr dr' || h === 'dr/cr' || h === 'cr/dr' ||
    h === 'debit/credit' || h === 'credit/debit' || h.includes('tran type') || h.includes('txn type') ||
    h.includes('transaction type')
  ) {
    return 'type';
  }
  // Balance
  if (h.includes('balance') || h === 'bal' || h.includes('closing bal') || h.includes('running bal') || h.includes('avail bal')) {
    return 'balance';
  }
  // Value Date (separate from Transaction Date)
  if (h.includes('value date') || h.includes('value dt') || h === 'val dt' || h === 'val date') {
    return 'valueDate';
  }
  // Transaction Date
  if (
    h === 'date' || h === 'dt' || h.includes('txn date') || h.includes('txn dt') ||
    h.includes('tran date') || h.includes('tran dt') || h.includes('trans date') ||
    h.includes('transaction date') || h.includes('posting date') || h.includes('entry date') ||
    h.includes('booking date') || h.includes('date time') ||
    (h.includes('date') && !h.includes('due'))
  ) {
    return 'date';
  }
  // Branch
  if (h === 'branch' || h.includes('branch code') || h === 'sol' || h === 'sol id') {
    return 'branch';
  }
  // Reference / Cheque
  if (h.includes('chq') || h.includes('cheque') || h.includes('ref') || h.includes('utr') || h.includes('tran id') || h.includes('txn id')) {
    return 'ref';
  }
  // Description / Narration
  if (
    h.includes('narration') || h.includes('particular') || h.includes('description') ||
    h.includes('remark') || h.includes('detail') || h === 'memo' || h === 'transaction' ||
    h === 'merchant' || h === 'payee' || h === 'beneficiary' || h === 'summary' || h === 'activity'
  ) {
    return 'description';
  }
  // Debit / Withdrawal
  if (
    h.includes('withdrawal') || h.includes('debit') || h === 'dr' || h.startsWith('dr ') ||
    h.endsWith(' dr') || h.includes('dr)') || h.includes('paid out') || h.includes('outflow') ||
    h.includes('money out') || h.includes('purchase') || h.includes('charge')
  ) {
    return 'debit';
  }
  // Credit / Deposit
  if (
    h.includes('deposit') || h.includes('credit') || h === 'cr' || h.startsWith('cr ') ||
    h.endsWith(' cr') || h.includes('cr)') || h.includes('paid in') || h.includes('inflow') ||
    h.includes('money in') || h.includes('payment received') || h === 'payments' || h === 'payment'
  ) {
    return 'credit';
  }
  // Single Amount
  if (h === 'amount' || h.includes('amount') || h === 'amt' || h.includes('txn amt') || h === 'value') {
    return 'amount';
  }

  return null;
}

/**
 * Groups nearby horizontal tokens on a header line into logical header cells.
 */
function groupHeaderLineTokens(row, medianH) {
  const maxGap = Math.max(8, medianH * 1.15);
  const groups = [];

  for (const tok of row.tokens) {
    const prev = groups[groups.length - 1];
    if (prev && (tok.x - prev.xEnd) <= maxGap) {
      prev.text += ' ' + tok.str;
      prev.xEnd = Math.max(prev.xEnd, tok.xEnd);
      prev.tokens.push(tok);
    } else {
      groups.push({
        text: tok.str,
        x: tok.x,
        xEnd: tok.xEnd,
        y: row.y,
        tokens: [tok]
      });
    }
  }
  return groups;
}

function tryMergeStackedHeaders(rowA, rowB, medianH) {
  if (!rowA || !rowB) return null;
  const verticalGap = Math.abs(rowA.y - rowB.y);
  if (verticalGap > medianH * 2.2) return null;

  const groupsA = groupHeaderLineTokens(rowA, medianH);
  const groupsB = groupHeaderLineTokens(rowB, medianH);
  const merged = groupsA.map(g => ({ ...g }));

  for (const gb of groupsB) {
    const gbCenter = (gb.x + gb.xEnd) / 2;
    const match = merged.find(ga => gbCenter >= ga.x - 18 && gbCenter <= ga.xEnd + 18);
    if (match) {
      match.text = `${match.text} ${gb.text}`.trim();
      match.x = Math.min(match.x, gb.x);
      match.xEnd = Math.max(match.xEnd, gb.xEnd);
    } else {
      merged.push({ ...gb });
    }
  }
  merged.sort((a, b) => a.x - b.x);
  return merged;
}

function scoreHeaderGroups(groups) {
  const rolesSeen = new Set();
  const mapped = [];

  for (const g of groups) {
    const role = classifyHeaderRole(g.text);
    if (role && !rolesSeen.has(role)) {
      rolesSeen.add(role);
      mapped.push({ ...g, role });
    } else if (role === 'date' && rolesSeen.has('date') && !rolesSeen.has('valueDate')) {
      // Second date column defaults to valueDate
      rolesSeen.add('valueDate');
      mapped.push({ ...g, role: 'valueDate' });
    }
  }

  let score = 0;
  if (rolesSeen.has('date')) score += 3;
  if (rolesSeen.has('description')) score += 3;
  if (rolesSeen.has('debit')) score += 2;
  if (rolesSeen.has('credit')) score += 2;
  if (rolesSeen.has('amount')) score += 2;
  if (rolesSeen.has('balance')) score += 1;
  if (rolesSeen.has('type')) score += 1;

  const hasMoneyCol = rolesSeen.has('debit') || rolesSeen.has('credit') || rolesSeen.has('amount');
  const valid = rolesSeen.has('date') && (rolesSeen.has('description') || hasMoneyCol);

  return { score, valid, mapped, rolesSeen };
}

function buildColumnBands(mappedHeaders, pageWidth) {
  const sorted = [...mappedHeaders].sort((a, b) => a.x - b.x);
  const bands = [];

  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    const prev = sorted[i - 1];
    const next = sorted[i + 1];

    const currCenter = (curr.x + curr.xEnd) / 2;
    const prevCenter = prev ? (prev.x + prev.xEnd) / 2 : 0;
    const nextCenter = next ? (next.x + next.xEnd) / 2 : pageWidth;

    const xMin = i === 0 ? 0 : (prev.xEnd + curr.x) / 2;
    const xMax = i === sorted.length - 1 ? pageWidth + 50 : (curr.xEnd + next.x) / 2;

    // Numeric columns (debit, credit, amount, balance) often right-align slightly left of header start
    const isNumeric = ['debit', 'credit', 'amount', 'balance'].includes(curr.role);
    const adjustedMin = isNumeric && prev ? Math.min(xMin, curr.x - 14) : xMin;

    bands.push({
      role: curr.role,
      label: curr.text,
      xStart: curr.x,
      xEnd: curr.xEnd,
      center: currCenter,
      prevCenter,
      nextCenter,
      xMin: adjustedMin,
      xMax
    });
  }

  // Ensure adjacent bands don't overlap after numeric left-extension
  for (let i = 1; i < bands.length; i++) {
    if (bands[i].xMin < bands[i - 1].xMax) {
      const boundary = (bands[i - 1].xEnd + bands[i].xStart) / 2;
      bands[i - 1].xMax = boundary;
      bands[i].xMin = boundary;
    }
  }

  return bands;
}

export function bucketRowByBands(visualRow, bands) {
  const cells = {
    serial: '',
    date: '',
    valueDate: '',
    ref: '',
    branch: '',
    description: '',
    debit: '',
    credit: '',
    amount: '',
    type: '',
    balance: ''
  };

  let minConfidence = null;

  for (const tok of visualRow.tokens) {
    if (tok.ocrConfidence !== null && tok.ocrConfidence !== undefined) {
      minConfidence = minConfidence === null ? tok.ocrConfidence : Math.min(minConfidence, tok.ocrConfidence);
    }
    const tokCenter = (tok.x + tok.xEnd) / 2;

    // Prefer exact band match; for right-aligned numeric tokens check right edge too
    let targetBand = bands.find(b => tokCenter >= b.xMin && tokCenter < b.xMax);
    if (!targetBand) {
      // Nearest band by center distance
      let bestDist = Infinity;
      for (const b of bands) {
        const d = Math.abs(tokCenter - b.center);
        if (d < bestDist) {
          bestDist = d;
          targetBand = b;
        }
      }
    }

    if (targetBand) {
      const key = targetBand.role;
      cells[key] = cells[key] ? `${cells[key]} ${tok.str}` : tok.str;
    }
  }

  return {
    ...cells,
    rawText: visualRow.text,
    pageNumber: visualRow.pageNumber,
    rowNumber: visualRow.rowNumber,
    minOcrConfidence: minConfidence
  };
}

/**
 * Extracts structured visual rows and detects PDF column header bands across all pages.
 */
export function extractPdfTableData(pages) {
  const pageVisualRows = pages.map(page => ({
    pageNumber: page.pageNumber,
    width: page.width || 595,
    medianH: computeMedianFontHeight(page.tokens),
    rows: clusterPageTokensIntoRows(page)
  }));

  let headerInfo = null;
  let preambleLines = [];

  // Search Page 1 (and Page 2 if Page 1 is cover sheet) for table header
  for (let pIdx = 0; pIdx < Math.min(pageVisualRows.length, 2); pIdx++) {
    const pv = pageVisualRows[pIdx];
    for (let rIdx = 0; rIdx < pv.rows.length; rIdx++) {
      const row = pv.rows[rIdx];
      const singleGroups = groupHeaderLineTokens(row, pv.medianH);
      const singleEval = scoreHeaderGroups(singleGroups);

      let chosen = singleEval;
      let headerRowSpan = 1;
      let headerText = row.text;

      // Check stacked 2-line header (e.g., "Withdrawal\nAmt.")
      if (rIdx + 1 < pv.rows.length) {
        const mergedGroups = tryMergeStackedHeaders(row, pv.rows[rIdx + 1], pv.medianH);
        if (mergedGroups) {
          const mergedEval = scoreHeaderGroups(mergedGroups);
          if (mergedEval.score > singleEval.score) {
            chosen = mergedEval;
            headerRowSpan = 2;
            headerText = `${row.text} | ${pv.rows[rIdx + 1].text}`;
          }
        }
      }

      if (chosen.valid && (!headerInfo || chosen.score > headerInfo.score)) {
        headerInfo = {
          pageNumber: pv.pageNumber,
          rowIndex: rIdx,
          rowSpan: headerRowSpan,
          score: chosen.score,
          headerText,
          bands: buildColumnBands(chosen.mapped, pv.width)
        };
        if (chosen.score >= 7) break;
      }
    }
    if (headerInfo && headerInfo.score >= 7) break;
  }

  // Collect document-level preamble lines strictly BEFORE the transaction table header
  if (headerInfo) {
    for (const pv of pageVisualRows) {
      if (pv.pageNumber < headerInfo.pageNumber) {
        preambleLines.push(...pv.rows.map(r => r.text));
      } else if (pv.pageNumber === headerInfo.pageNumber) {
        preambleLines.push(...pv.rows.slice(0, headerInfo.rowIndex).map(r => r.text));
        break;
      }
    }
  } else if (pageVisualRows[0]) {
    preambleLines = pageVisualRows[0].rows.slice(0, 25).map(r => r.text);
  }

  // Also append page footer lines (last 2 rows of pages) if they contain bank URLs/IFSCs
  for (const pv of pageVisualRows) {
    if (pv.rows.length > 3) {
      const tail = pv.rows.slice(-2).map(r => r.text);
      for (const t of tail) {
        if (/https?:\/\/|www\.|ifsc|bank/i.test(t)) {
          preambleLines.push(t);
        }
      }
    }
  }

  // Bucket rows across all pages if table bands were identified
  const bucketedRows = [];
  const allVisualRows = [];

  for (const pv of pageVisualRows) {
    for (let rIdx = 0; rIdx < pv.rows.length; rIdx++) {
      const vr = pv.rows[rIdx];
      allVisualRows.push(vr);

      if (!headerInfo) continue;
      if (pv.pageNumber < headerInfo.pageNumber) continue;
      if (pv.pageNumber === headerInfo.pageNumber && rIdx < headerInfo.rowIndex + headerInfo.rowSpan) {
        continue;
      }

      // Skip repeated table headers on pages 2+
      if (pv.pageNumber > headerInfo.pageNumber) {
        const evalRow = scoreHeaderGroups(groupHeaderLineTokens(vr, pv.medianH));
        if (evalRow.valid && evalRow.score >= 5) {
          continue;
        }
      }

      bucketedRows.push(bucketRowByBands(vr, headerInfo.bands));
    }
  }

  return {
    hasTableStructure: Boolean(headerInfo),
    headerInfo,
    preambleLines,
    bucketedRows,
    allVisualRows
  };
}
