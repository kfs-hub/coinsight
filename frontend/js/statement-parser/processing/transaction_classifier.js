/**
 * CoinSight — Multi-Signal Transaction Direction (Debit vs Credit) Classifier
 *
 * Strict reliability hierarchy:
 * 1. Explicit Debit & Credit columns (flags conflict if both > 0)
 * 2. Explicit DR/CR indicator on amount or type column
 * 3. Bank-specific type field (Withdrawal/Deposit/Debit/Credit)
 * 4. Signed single-amount format (- / parens vs +)
 * 5. Running balance delta (currentBalPaise - prevBalPaise, respecting chronological order)
 * 6. Supporting narration signals ONLY (never blindly assigns UPI/NEFT/IMPS without CR/DR markers)
 *
 * Credit Card convention:
 * - Purchases/Charges -> debit ('expense')
 * - Credits: Card bill payments (BBPS/NEFT/AUTOPAY/PAYMENT RECEIVED) -> 'credit' with is_cc_payment=true (_selected=false)
 *   Refunds/Cashback -> 'credit' with is_cc_payment=false
 */

import { parsePaise } from '../core/money.js';

const CC_PAYMENT_PATTERNS = [
  /\bpayment\s*received\b/i,
  /\bbbPS\s*(?:payment|credit)\b/i,
  /\bauto\s*debit\s*payment\b/i,
  /\bcredit\s*card\s*bill\s*pay/i,
  /\bthank\s*you\b.*\bpayment\b/i,
  /\bcred\s*(?:club|payment)\b/i,
  /\bneft\s*payment\s*received\b/i,
  /\bimps\s*payment\s*received\b/i
];

export function isCreditCardBillPayment(description) {
  const d = String(description || '');
  return CC_PAYMENT_PATTERNS.some(re => re.test(d));
}

export function classifyTransaction({
  debitCell = '',
  creditCell = '',
  typeCell = '',
  amountCell = '',
  description = '',
  balancePaise = null,
  prevBalancePaise = null,
  chronologicalOrder = 'asc',
  accountType = 'savings'
} = {}) {
  const warnings = [];
  const dParsed = parsePaise(debitCell);
  const cParsed = parsePaise(creditCell);
  const aParsed = parsePaise(amountCell);

  const dVal = dParsed.absPaise || 0;
  const cVal = cParsed.absPaise || 0;

  let direction = null;
  let amountPaise = null;
  let confidence = 'high';

  // 1. Dual Debit/Credit columns
  if (dVal > 0 && cVal > 0) {
    warnings.push('Both Debit and Credit columns have non-zero values; verify direction.');
    confidence = 'low';
    if (balancePaise !== null && prevBalancePaise !== null) {
      const delta = chronologicalOrder === 'desc' ? prevBalancePaise - balancePaise : balancePaise - prevBalancePaise;
      direction = delta > 0 ? 'credit' : 'debit';
      amountPaise = direction === 'credit' ? cVal : dVal;
    } else {
      direction = 'debit';
      amountPaise = dVal;
    }
  } else if (cVal > 0 && dVal === 0) {
    direction = 'credit';
    amountPaise = cVal;
  } else if (dVal > 0 && cVal === 0) {
    direction = 'debit';
    amountPaise = dVal;
  }

  // Extract single amount if dual columns didn't supply it
  if (amountPaise === null) {
    if (aParsed.absPaise !== null && aParsed.absPaise > 0) {
      amountPaise = aParsed.absPaise;
    } else if (dParsed.explicitZero || cParsed.explicitZero || aParsed.explicitZero) {
      amountPaise = 0;
    }
  }

  // 2. Explicit DR/CR indicator on amount or type column
  if (!direction) {
    const typeUpper = String(typeCell || '').trim().toUpperCase();
    if (/^(?:C|CR|CREDIT|DEP|DEPOSIT|\+|INCOME)$/i.test(typeUpper)) {
      direction = 'credit';
    } else if (/^(?:D|DR|DEBIT|WDL|WITHDRAWAL|-|EXPENSE)$/i.test(typeUpper)) {
      direction = 'debit';
    } else if (aParsed.indicator === 'CR' || cParsed.indicator === 'CR') {
      direction = 'credit';
    } else if (aParsed.indicator === 'DR' || dParsed.indicator === 'DR') {
      direction = 'debit';
    }
  }

  // 3. Signed single amount (-100 / (100) vs +100)
  if (!direction && aParsed.sign !== 0 && amountCell !== '') {
    const rawTrim = String(amountCell).trim();
    if (rawTrim.startsWith('-') || rawTrim.startsWith('(') || rawTrim.endsWith('-')) {
      direction = 'debit';
    } else if (rawTrim.startsWith('+')) {
      direction = 'credit';
    }
  }

  // 4. Running balance delta (authoritative mathematical check)
  if (balancePaise !== null && prevBalancePaise !== null && amountPaise !== null && amountPaise > 0) {
    const delta = chronologicalOrder === 'desc'
      ? prevBalancePaise - balancePaise
      : balancePaise - prevBalancePaise;

    if (accountType === 'credit_card') {
      // On credit card statements, outstanding balance INCREASES on debits (purchases) and DECREASES on payments/credits
      if (Math.abs(delta - amountPaise) <= 1) {
        if (!direction) direction = 'debit';
      } else if (Math.abs(delta + amountPaise) <= 1) {
        if (!direction) direction = 'credit';
      }
    } else {
      if (Math.abs(delta - amountPaise) <= 1) {
        if (direction && direction !== 'credit') {
          warnings.push('Extracted Debit/Credit conflicts with running balance increase.');
          confidence = 'low';
        }
        if (!direction) direction = 'credit';
      } else if (Math.abs(delta + amountPaise) <= 1) {
        if (direction && direction !== 'debit') {
          warnings.push('Extracted Debit/Credit conflicts with running balance decrease.');
          confidence = 'low';
        }
        if (!direction) direction = 'debit';
      }
    }
  }

  // 5. Narration supporting evidence (strictly directional markers or unambiguous retail/salary clues)
  if (!direction) {
    const descUpper = String(description || '').toUpperCase();
    if (
      /\bUPI\/CR\/|\bNEFT\s+CR\b|\bIMPS\s+CR\b|\bRTGS\s+CR\b|\bDEP\s+TFR\b|\bBY\s+TRANSFER\b|\bCREDITED\b|\bSALARY\b|\bSTIPEND\b|\bDIVIDEND\b|\bINTEREST\s+CREDITED\b|\bCASHBACK\b|\bRECEIVED\s+FROM\b|\bPAYMENT\s+RECEIVED\b/i.test(descUpper)
    ) {
      direction = 'credit';
      confidence = 'medium';
    } else if (
      /\bUPI\/DR\/|\bNEFT\s+DR\b|\bIMPS\s+DR\b|\bRTGS\s+DR\b|\bWDL\s+TFR\b|\bTO\s+TRANSFER\b|\bATM\s*(?:WDL|CASH)\b|\bPOS\s|\bPAID\s+TO\b|\bCHARGES\b|\bBILL\s*PAY/i.test(descUpper)
    ) {
      direction = 'debit';
      confidence = 'medium';
    } else {
      direction = 'debit';
      confidence = 'low';
      warnings.push('Debit/Credit direction inferred without explicit column or balance proof; please verify.');
    }
  }

  // 6. Credit Card Bill Payment safeguard
  let isCcPayment = false;
  if (accountType === 'credit_card' && direction === 'credit' && isCreditCardBillPayment(description)) {
    isCcPayment = true;
    warnings.push('Credit card bill repayment — deselected by default so it is not double-counted as income.');
  }

  return {
    direction,
    type: direction === 'credit' ? 'income' : 'expense',
    amountPaise,
    confidence,
    isCcPayment,
    warnings
  };
}

/**
 * Legacy compatibility export for callers passing raw parameters.
 */
export function resolveTransactionType(opts) {
  return classifyTransaction(opts).type;
}
