/**
 * CoinSight — Statement Metadata & Bank-Reported Summary Extractor
 * Extracts masked account number, statement period, and bank-reported
 * opening/closing/total amounts without storing full account numbers.
 */

import { parsePaise } from '../core/money.js';
import { createStatementMetadata } from '../core/models.js';
import { extractDatesFromText } from './date_normalizer.js';

export function maskAccountNumber(raw) {
  const cleaned = String(raw || '').replace(/[\s-]/g, '');
  if (cleaned.length < 4) return null;
  const last4 = cleaned.slice(-4);
  return `XXXX${last4}`;
}

export function extractStatementMetadata({ preambleLines = [], footerLines = [], accountType = 'savings' } = {}) {
  const allLines = [...preambleLines, ...footerLines];
  const combined = allLines.join('\n');

  // Masked Account Number
  let maskedAccountNumber = null;
  const acctMatch = combined.match(
    /(?:account\s*(?:no|number|#)|a\/c\s*(?:no|number)?|card\s*(?:no|number))[:\s\-]*([X*0-9-]{4,24})/i
  );
  if (acctMatch) {
    const digits = acctMatch[1].replace(/[^0-9]/g, '');
    if (digits.length >= 4) {
      maskedAccountNumber = maskAccountNumber(digits);
    } else if (/[X*]{2,}\d{4}/i.test(acctMatch[1])) {
      maskedAccountNumber = `XXXX${acctMatch[1].slice(-4)}`;
    }
  }

  // Statement Period
  let startDate = null;
  let endDate = null;
  const periodLine = allLines.find(l =>
    /(?:statement\s*(?:period|from|date)|period\s*:|from\s+\d)/i.test(l)
  );
  if (periodLine) {
    const dates = extractDatesFromText(periodLine);
    if (dates.length >= 2) {
      startDate = dates[0] <= dates[1] ? dates[0] : dates[1];
      endDate = dates[0] <= dates[1] ? dates[1] : dates[0];
    }
  }

  // Bank-reported Opening / Closing / Summary Totals
  let reportedOpeningBalancePaise = null;
  let reportedClosingBalancePaise = null;
  let reportedTotalDebitsPaise = null;
  let reportedTotalCreditsPaise = null;

  for (const line of allLines) {
    const lower = line.toLowerCase();
    const moneyMatches = line.match(/(?:₹|rs\.?|inr)?\s*[\d,]+\.\d{2}(?:\s*(?:cr|dr))?/gi) || [];
    if (moneyMatches.length === 0) continue;

    if (reportedOpeningBalancePaise === null && /(?:opening\s*bal|brought\s*forward|b\/f)/i.test(lower)) {
      const p = parsePaise(moneyMatches[moneyMatches.length - 1]);
      if (p.paise !== null) reportedOpeningBalancePaise = p.paise;
    }
    if (reportedClosingBalancePaise === null && /(?:closing\s*bal|carried\s*forward|c\/f|total\s*amount\s*due)/i.test(lower)) {
      const p = parsePaise(moneyMatches[moneyMatches.length - 1]);
      if (p.paise !== null) reportedClosingBalancePaise = p.paise;
    }
    if (reportedTotalDebitsPaise === null && /(?:total\s*(?:debits?|withdrawals?)|debit\s*total)/i.test(lower)) {
      const p = parsePaise(moneyMatches[0]);
      if (p.absPaise !== null) reportedTotalDebitsPaise = p.absPaise;
    }
    if (reportedTotalCreditsPaise === null && /(?:total\s*(?:credits?|deposits?)|credit\s*total)/i.test(lower)) {
      const p = parsePaise(moneyMatches[moneyMatches.length - 1]);
      if (p.absPaise !== null) reportedTotalCreditsPaise = p.absPaise;
    }
  }

  return createStatementMetadata({
    maskedAccountNumber,
    accountType,
    statementPeriod: { startDate, endDate },
    reportedOpeningBalancePaise,
    reportedClosingBalancePaise,
    reportedTotalDebitsPaise,
    reportedTotalCreditsPaise
  });
}
