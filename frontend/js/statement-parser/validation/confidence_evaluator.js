/**
 * CoinSight — Transparent Extraction Quality & Confidence Evaluator
 *
 * Uses clear qualitative labels ('High confidence', 'Review recommended',
 * 'Manual correction required', 'Extraction failed') without fabricated percentages.
 */

export function evaluateConfidence({
  transactions = [],
  bankDetection = {},
  balanceValidation = {},
  schemaValidation = {},
  duplicateSummary = {},
  isOcr = false,
  adapterTier = 'generic_only'
} = {}) {
  const warnings = [];
  const recommendedActions = [];

  if (!transactions || transactions.length === 0) {
    return {
      label: 'Extraction failed',
      level: 'failed',
      warnings: ['No valid transactions could be extracted from this document.'],
      recommendedActions: ['Verify the file format, select the bank manually, or upload a CSV/Excel export.']
    };
  }

  if (bankDetection.confidence === 'low') {
    warnings.push('Bank identity could not be confirmed with high confidence from document headers.');
    recommendedActions.push('Confirm the detected bank or select your bank manually.');
  }

  if (adapterTier === 'generic_only' || adapterTier === 'experimental') {
    warnings.push(`Parsed using ${adapterTier === 'experimental' ? 'experimental adapter' : 'generic layout extraction'}.`);
  }

  if (isOcr) {
    warnings.push('Extracted using local OCR from a scanned PDF — verify amounts against the statement.');
    recommendedActions.push('Review all highlighted amounts or upload a native digital PDF/CSV when available.');
  }

  if (balanceValidation.balanceDiscrepancies > 0) {
    warnings.push(`${balanceValidation.balanceDiscrepancies} running balance discrepancy(ies) detected.`);
    recommendedActions.push('Filter by "Warnings" to inspect rows where running balance did not reconcile.');
  }

  if (balanceValidation.openingClosingReconciled === false) {
    warnings.push('Opening balance + credits - debits did not reconcile with closing balance.');
    recommendedActions.push('Check for missing transactions or reversed Debit/Credit columns.');
  }

  for (const diff of balanceValidation.summaryDiffs || []) {
    warnings.push(diff);
  }

  if (schemaValidation.failedCount > 0) {
    warnings.push(`${schemaValidation.failedCount} transaction(s) have missing/invalid dates or amounts.`);
  }

  if (duplicateSummary.isReusedFile) {
    warnings.push('This exact file hash was already imported earlier.');
  }
  if (duplicateSummary.exactDuplicateCount > 0 || duplicateSummary.possibleDuplicateCount > 0) {
    warnings.push(
      `Detected ${duplicateSummary.exactDuplicateCount} exact and ${duplicateSummary.possibleDuplicateCount} possible duplicate(s) (deselected by default).`
    );
  }

  let level = 'high';
  let label = 'High confidence';

  if (schemaValidation.failedCount > 0 || balanceValidation.openingClosingReconciled === false) {
    level = 'manual_required';
    label = 'Manual correction required';
  } else if (
    isOcr ||
    balanceValidation.balanceDiscrepancies > 0 ||
    schemaValidation.warningCount > 0 ||
    bankDetection.confidence === 'low' ||
    adapterTier === 'generic_only' ||
    (balanceValidation.balanceChecksTotal === 0 && transactions.length > 2)
  ) {
    level = 'review';
    label = 'Review recommended';
  }

  return {
    label,
    level,
    warnings,
    recommendedActions
  };
}
