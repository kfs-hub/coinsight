/**
 * CoinSight — Schema & Completeness Validator
 */

export function validateTransactionsSchema(transactions, metadata = {}) {
  const errors = [];
  const period = metadata.statementPeriod || {};

  for (const tx of transactions) {
    if (!tx.transaction_date || !/^\d{4}-\d{2}-\d{2}$/.test(tx.transaction_date)) {
      tx.validation_status = 'failed';
      tx.warnings.push('Missing or invalid transaction date.');
      errors.push('One or more transactions have missing/invalid dates.');
    } else if (period.startDate && period.endDate) {
      if (tx.transaction_date < period.startDate || tx.transaction_date > period.endDate) {
        tx.warnings.push(`Date ${tx.transaction_date} is outside statement period (${period.startDate} to ${period.endDate}).`);
        if (tx.validation_status === 'verified') tx.validation_status = 'warning';
      }
    }

    if (!Number.isInteger(tx.amount_paise) || tx.amount_paise <= 0) {
      tx.validation_status = 'failed';
      tx.warnings.push('Transaction amount could not be extracted or is zero.');
      errors.push('One or more transactions have invalid or zero amounts.');
    }

    if (tx.ocr_low_confidence) {
      if (tx.validation_status !== 'failed') tx.validation_status = 'warning';
      const msg = 'Extracted via local OCR with low confidence — verify amount and date carefully.';
      if (!tx.warnings.includes(msg)) tx.warnings.push(msg);
    }

    if (tx.warnings.length > 0 && tx.validation_status === 'unverified') {
      tx.validation_status = 'warning';
    }
  }

  return {
    schemaErrors: [...new Set(errors)],
    verifiedCount: transactions.filter(t => t.validation_status === 'verified').length,
    warningCount: transactions.filter(t => t.validation_status === 'warning').length,
    failedCount: transactions.filter(t => t.validation_status === 'failed').length,
    unverifiedCount: transactions.filter(t => t.validation_status === 'unverified').length
  };
}
