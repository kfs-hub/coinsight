/**
 * CoinSight — Statement Parser Public Facade (ESM + window.StatementParser Bridge)
 */

export * from './core/config.js';
export * from './core/exceptions.js';
export * from './core/money.js';
export * from './core/models.js';
export * from './core/registry.js';
export * from './detection/document_detector.js';
export * from './detection/bank_detector.js';
export * from './detection/layout_detector.js';
export * from './extractors/csv_extractor.js';
export * from './extractors/excel_extractor.js';
export * from './extractors/pdf_text_extractor.js';
export * from './extractors/coordinate_extractor.js';
export * from './extractors/table_extractor.js';
export * from './processing/date_normalizer.js';
export * from './processing/amount_normalizer.js';
export * from './processing/narration_processor.js';
export * from './processing/transaction_classifier.js';
export * from './processing/metadata_extractor.js';
export * from './processing/row_reconstructor.js';
export * from './processing/categorizer.js';
export * from './validation/balance_validator.js';
export * from './validation/schema_validator.js';
export * from './validation/duplicate_detector.js';
export * from './validation/confidence_evaluator.js';
export * from './core/engine.js';

import { parseStatementEngine } from './core/engine.js';
import { getBankRegistry, BANK_PROFILES } from './core/registry.js';
import { parseAmount, parsePaise, formatINR } from './core/money.js';
import { detectBank } from './detection/bank_detector.js';
import { normalizeDate } from './processing/date_normalizer.js';
import { cleanDescription } from './processing/narration_processor.js';
import { resolveTransactionType } from './processing/transaction_classifier.js';
import { inferCategory, saveUserMerchantRule, detectSubscriptions, CATEGORY_RULES } from './processing/categorizer.js';
import { validateBalances } from './validation/balance_validator.js';
import { detectDuplicates } from './validation/duplicate_detector.js';
import { evaluateConfidence } from './validation/confidence_evaluator.js';

/**
 * High-level parseStatement wrapper preserving backward-compatible signature:
 * parseStatement(file, password = '', options = {})
 */
export async function parseStatement(file, password = '', options = {}) {
  return parseStatementEngine(file, {
    filename: file?.name || options.filename || '',
    password: password || options.password || '',
    ...options
  });
}

const StatementParserAPI = {
  parseStatement,
  parseStatementEngine,
  getBankRegistry,
  detectBank: (sampleText = '', filename = '') => {
    const res = detectBank({
      preambleLines: String(sampleText || '').split(/\r?\n/).slice(0, 25),
      filename
    });
    return { code: res.bankId, name: res.bankName, confidence: res.confidence, accountType: res.accountType };
  },
  normalizeDate,
  parseAmount,
  parsePaise,
  formatINR,
  cleanDescription,
  inferCategory,
  saveUserMerchantRule,
  resolveTransactionType,
  detectSubscriptions,
  validateBalances,
  detectDuplicates,
  evaluateConfidence,
  CATEGORY_RULES,
  BANK_PROFILES
};

if (typeof window !== 'undefined') {
  window.StatementParser = StatementParserAPI;
}

export default StatementParserAPI;
