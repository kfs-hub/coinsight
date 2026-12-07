/**
 * CoinSight — Normalized Statement & Transaction Data Models
 */

import { PARSER_VERSION, DEFAULT_CURRENCY } from './config.js';
import { paiseToNumber } from './money.js';

/**
 * Creates a normalized transaction compatible with both CoinSight UI/Supabase
 * and detailed financial validation/audit trails.
 */
export function createNormalizedTransaction(fields) {
  const txDate = fields.transaction_date || fields.date || null;
  const amountPaise = Number.isInteger(fields.amount_paise) ? fields.amount_paise : 0;
  const direction = fields.direction === 'credit' ? 'credit' : 'debit';
  const type = direction === 'credit' ? 'income' : 'expense';
  const debitPaise = direction === 'debit' ? amountPaise : 0;
  const creditPaise = direction === 'credit' ? amountPaise : 0;
  const balancePaise = Number.isInteger(fields.balance_paise) ? fields.balance_paise : null;

  return {
    transaction_date: txDate,
    value_date: fields.value_date || null,
    date: txDate, // Backward compatibility with existing UI/upload code
    description: fields.description || 'Bank Transaction',
    original_description: fields.original_description || fields.description || '',
    reference_number: fields.reference_number || null,
    debit_paise: debitPaise,
    credit_paise: creditPaise,
    amount_paise: amountPaise,
    amount: paiseToNumber(amountPaise) || 0,
    direction,
    type,
    balance_paise: balancePaise,
    balance: balancePaise !== null ? paiseToNumber(balancePaise) : null,
    currency: fields.currency || DEFAULT_CURRENCY,
    bank: fields.bank || 'generic',
    account_type: fields.account_type || 'savings',
    payment_method: fields.payment_method || 'Other',
    merchant: fields.merchant || null,
    category: fields.category || (type === 'income' ? 'Other Income' : 'Other'),
    source_page: fields.source_page || 1,
    source_row: fields.source_row || 0,
    parser_version: PARSER_VERSION,
    validation_status: fields.validation_status || 'unverified',
    duplicate_status: fields.duplicate_status || 'none',
    duplicate_match_id: fields.duplicate_match_id || null,
    duplicate_fingerprint: fields.duplicate_fingerprint || null,
    is_cc_payment: Boolean(fields.is_cc_payment),
    ocr_low_confidence: Boolean(fields.ocr_low_confidence),
    warnings: Array.isArray(fields.warnings) ? [...fields.warnings] : [],
    _original: fields._original || fields.original_description || '',
    _selected: fields._selected !== undefined ? Boolean(fields._selected) : !fields.is_cc_payment
  };
}

export function createStatementMetadata(overrides = {}) {
  return {
    maskedAccountNumber: overrides.maskedAccountNumber || null,
    accountType: overrides.accountType || 'savings',
    statementPeriod: overrides.statementPeriod || { startDate: null, endDate: null },
    reportedOpeningBalancePaise: overrides.reportedOpeningBalancePaise ?? null,
    reportedClosingBalancePaise: overrides.reportedClosingBalancePaise ?? null,
    reportedTotalDebitsPaise: overrides.reportedTotalDebitsPaise ?? null,
    reportedTotalCreditsPaise: overrides.reportedTotalCreditsPaise ?? null,
    reportedTxCount: overrides.reportedTxCount ?? null,
    currency: overrides.currency || DEFAULT_CURRENCY
  };
}
