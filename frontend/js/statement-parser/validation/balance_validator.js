/**
 * CoinSight — Independent Financial & Running Balance Validator (Integer Paise)
 *
 * Validates:
 * - Chronological order detection (oldest-first vs newest-first) without reordering same-day rows
 * - Consecutive running balance math: prevBal + credit - debit === currBal (or CC equivalent)
 * - Opening + totalCredits - totalDebits === Closing balance reconciliation
 * - Comparison of bank-reported totals vs CoinSight-calculated totals
 */

import { BALANCE_TOLERANCE_PAISE } from '../core/config.js';
import { formatINR } from '../core/money.js';

function checkSequenceMatches(rows, isDesc, accountType) {
  let matches = 0;
  let comparisons = 0;
  let prevBal = null;

  const list = isDesc ? [...rows].reverse() : rows;

  for (const tx of list) {
    if (tx.balance_paise !== null && tx.balance_paise !== undefined) {
      if (prevBal !== null) {
        comparisons++;
        const expected = accountType === 'credit_card'
          ? prevBal + (tx.debit_paise || 0) - (tx.credit_paise || 0)
          : prevBal + (tx.credit_paise || 0) - (tx.debit_paise || 0);
        if (Math.abs(expected - tx.balance_paise) <= BALANCE_TOLERANCE_PAISE) {
          matches++;
        }
      }
      prevBal = tx.balance_paise;
    }
  }

  return { matches, comparisons };
}

export function detectChronologicalOrder(transactions, accountType = 'savings') {
  if (!Array.isArray(transactions) || transactions.length < 2) return 'asc';

  const firstDate = transactions[0]?.transaction_date;
  const lastDate = transactions[transactions.length - 1]?.transaction_date;

  if (firstDate && lastDate && firstDate !== lastDate) {
    return firstDate > lastDate ? 'desc' : 'asc';
  }

  // Fallback to balance consistency if dates span same day
  const ascStats = checkSequenceMatches(transactions, false, accountType);
  const descStats = checkSequenceMatches(transactions, true, accountType);
  if (descStats.comparisons > 0 && descStats.matches > ascStats.matches) {
    return 'desc';
  }
  return 'asc';
}

export function validateBalances(transactions, metadata = {}) {
  const accountType = metadata.accountType || 'savings';
  const order = detectChronologicalOrder(transactions, accountType);

  let totalDebitsPaise = 0;
  let totalCreditsPaise = 0;

  for (const tx of transactions) {
    totalDebitsPaise += tx.debit_paise || 0;
    totalCreditsPaise += tx.credit_paise || 0;
  }

  // Process chronologically without mutating input array order (preserving same-day order!)
  const orderedIndices = order === 'desc'
    ? transactions.map((_, idx) => transactions.length - 1 - idx)
    : transactions.map((_, idx) => idx);

  let prevBalPaise = metadata.reportedOpeningBalancePaise ?? null;
  let balanceChecksTotal = 0;
  let balanceChecksPassed = 0;
  let balanceDiscrepancies = 0;

  for (let pos = 0; pos < orderedIndices.length; pos++) {
    const idx = orderedIndices[pos];
    const tx = transactions[idx];

    if (tx.balance_paise === null || tx.balance_paise === undefined) {
      if (tx.validation_status === 'unverified') {
        tx.validation_status = tx.warnings.length > 0 ? 'warning' : 'unverified';
      }
      continue;
    }

    if (prevBalPaise !== null) {
      balanceChecksTotal++;
      const expectedBal = accountType === 'credit_card'
        ? prevBalPaise + (tx.debit_paise || 0) - (tx.credit_paise || 0)
        : prevBalPaise + (tx.credit_paise || 0) - (tx.debit_paise || 0);

      const diff = Math.abs(expectedBal - tx.balance_paise);
      if (diff <= BALANCE_TOLERANCE_PAISE) {
        balanceChecksPassed++;
        if (tx.warnings.length === 0) {
          tx.validation_status = 'verified';
        } else {
          tx.validation_status = 'warning';
        }
      } else {
        balanceDiscrepancies++;
        tx.validation_status = 'warning';
        const msg = `Running balance mismatch: expected ${formatINR(expectedBal)}, statement shows ${formatINR(tx.balance_paise)}.`;
        if (!tx.warnings.includes(msg)) tx.warnings.push(msg);
      }
    }

    prevBalPaise = tx.balance_paise;
  }

  // Determine calculated opening/closing from chronological endpoints if available
  const firstChrono = orderedIndices.length > 0 ? transactions[orderedIndices[0]] : null;
  const lastChrono = orderedIndices.length > 0 ? transactions[orderedIndices[orderedIndices.length - 1]] : null;

  let calculatedOpeningPaise = metadata.reportedOpeningBalancePaise ?? null;
  if (calculatedOpeningPaise === null && firstChrono && firstChrono.balance_paise !== null) {
    calculatedOpeningPaise = accountType === 'credit_card'
      ? firstChrono.balance_paise - (firstChrono.debit_paise || 0) + (firstChrono.credit_paise || 0)
      : firstChrono.balance_paise - (firstChrono.credit_paise || 0) + (firstChrono.debit_paise || 0);
  }

  const calculatedClosingPaise = (lastChrono && lastChrono.balance_paise !== null)
    ? lastChrono.balance_paise
    : (calculatedOpeningPaise !== null
      ? (accountType === 'credit_card'
        ? calculatedOpeningPaise + totalDebitsPaise - totalCreditsPaise
        : calculatedOpeningPaise + totalCreditsPaise - totalDebitsPaise)
      : null);

  let openingClosingReconciled = null;
  if (
    calculatedOpeningPaise !== null &&
    (metadata.reportedClosingBalancePaise !== null && metadata.reportedClosingBalancePaise !== undefined)
  ) {
    const expectedClosing = accountType === 'credit_card'
      ? calculatedOpeningPaise + totalDebitsPaise - totalCreditsPaise
      : calculatedOpeningPaise + totalCreditsPaise - totalDebitsPaise;
    openingClosingReconciled = Math.abs(expectedClosing - metadata.reportedClosingBalancePaise) <= BALANCE_TOLERANCE_PAISE;
  } else if (calculatedOpeningPaise !== null && calculatedClosingPaise !== null && balanceChecksTotal > 0) {
    const expectedClosing = accountType === 'credit_card'
      ? calculatedOpeningPaise + totalDebitsPaise - totalCreditsPaise
      : calculatedOpeningPaise + totalCreditsPaise - totalDebitsPaise;
    openingClosingReconciled = Math.abs(expectedClosing - calculatedClosingPaise) <= BALANCE_TOLERANCE_PAISE;
  }

  const summaryDiffs = [];
  if (
    metadata.reportedTotalDebitsPaise !== null &&
    metadata.reportedTotalDebitsPaise !== undefined &&
    Math.abs(metadata.reportedTotalDebitsPaise - totalDebitsPaise) > BALANCE_TOLERANCE_PAISE
  ) {
    summaryDiffs.push(
      `Bank reported total debits ${formatINR(metadata.reportedTotalDebitsPaise)} vs calculated ${formatINR(totalDebitsPaise)}.`
    );
  }
  if (
    metadata.reportedTotalCreditsPaise !== null &&
    metadata.reportedTotalCreditsPaise !== undefined &&
    Math.abs(metadata.reportedTotalCreditsPaise - totalCreditsPaise) > BALANCE_TOLERANCE_PAISE
  ) {
    summaryDiffs.push(
      `Bank reported total credits ${formatINR(metadata.reportedTotalCreditsPaise)} vs calculated ${formatINR(totalCreditsPaise)}.`
    );
  }

  return {
    chronologicalOrder: order,
    totalDebitsPaise,
    totalCreditsPaise,
    calculatedOpeningPaise,
    calculatedClosingPaise,
    reportedOpeningPaise: metadata.reportedOpeningBalancePaise ?? null,
    reportedClosingPaise: metadata.reportedClosingBalancePaise ?? null,
    reportedTotalDebitsPaise: metadata.reportedTotalDebitsPaise ?? null,
    reportedTotalCreditsPaise: metadata.reportedTotalCreditsPaise ?? null,
    balanceChecksTotal,
    balanceChecksPassed,
    balanceDiscrepancies,
    openingClosingReconciled,
    summaryDiffs
  };
}
