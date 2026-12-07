/**
 * CoinSight — Multi-Signal Document-Level Bank Detector
 *
 * Prioritizes document-level evidence (document preamble before transaction table,
 * official bank URLs, statement title, IFSC prefix in account metadata, PDF metadata,
 * column header layout) over transaction-level narrations so transfers to/from other
 * banks never hijack bank identification.
 */

import { getBankRegistry, getBankById } from '../core/registry.js';
import {
  CREDIT_CARD_INDICATORS,
  CURRENT_ACCOUNT_INDICATORS,
  SAVINGS_ACCOUNT_INDICATORS,
  WALLET_INDICATORS,
  BANK_HEADER_SIGNATURES
} from './detection_signatures.js';

function wordRegex(term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
}

export function detectAccountType(preambleText = '', filename = '') {
  const combined = `${preambleText}\n${filename}`;
  if (CREDIT_CARD_INDICATORS.some(re => re.test(combined))) return 'credit_card';
  if (WALLET_INDICATORS.some(re => re.test(combined))) return 'wallet';
  if (CURRENT_ACCOUNT_INDICATORS.some(re => re.test(combined))) return 'current';
  if (SAVINGS_ACCOUNT_INDICATORS.some(re => re.test(combined))) return 'savings';
  return 'savings';
}

/**
 * @param {object} input
 * @param {string[]} [input.preambleLines] Lines BEFORE transaction table header
 * @param {string} [input.headerText] Normalized table header line(s)
 * @param {string} [input.filename]
 * @param {object} [input.pdfMetadata]
 * @param {string} [input.forcedBankId]
 */
export function detectBank({
  preambleLines = [],
  headerText = '',
  filename = '',
  pdfMetadata = null,
  forcedBankId = null
} = {}) {
  const registry = getBankRegistry().filter(b => b.id !== 'generic');
  const preambleText = preambleLines.join('\n');
  const preambleLower = preambleText.toLowerCase();
  const headerLower = (headerText || '').toLowerCase();
  const filenameLower = (filename || '').toLowerCase();
  const metaText = pdfMetadata
    ? [pdfMetadata.Title, pdfMetadata.Author, pdfMetadata.Creator, pdfMetadata.Producer, pdfMetadata.Subject]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
    : '';

  const accountType = detectAccountType(`${preambleText}\n${metaText}`, filename);

  if (forcedBankId && forcedBankId !== 'auto') {
    const forced = getBankById(forcedBankId);
    return {
      bankId: forced.id,
      bankName: forced.name,
      supportTier: forced.supportTier,
      confidence: 'high',
      score: 100,
      evidence: ['Manually selected by user'],
      alternatives: [],
      accountType
    };
  }

  const scored = [];

  for (const bank of registry) {
    let score = 0;
    const evidence = [];

    // 1. Official bank domains in document preamble/footer (+45)
    for (const domain of bank.domains || []) {
      if (preambleLower.includes(domain)) {
        score += 45;
        evidence.push(`Official domain matched: ${domain}`);
        break;
      }
    }

    // 2. Document-level IFSC code (11 chars: 4-letter prefix + '0' + 6 alphanumeric) (+40)
    // Checked ONLY in document preamble/account details, never inside transaction narrations.
    for (const prefix of bank.ifscPrefixes || []) {
      const ifscRe = new RegExp(`\\b${prefix}0[A-Z0-9]{6}\\b`, 'i');
      if (ifscRe.test(preambleText)) {
        score += 40;
        evidence.push(`Account IFSC prefix matched: ${prefix}`);
        break;
      }
    }

    // 3. Bank aliases in document preamble (+35 for full name, +20 for short alias)
    for (const alias of bank.aliases || []) {
      if (wordRegex(alias).test(preambleLower)) {
        const pts = alias.length >= 8 ? 35 : 22;
        score += pts;
        evidence.push(`Preamble name matched: "${alias}"`);
        break;
      }
    }

    // 4. PDF metadata (+25)
    if (metaText) {
      for (const alias of bank.aliases || []) {
        if (wordRegex(alias).test(metaText)) {
          score += 25;
          evidence.push(`PDF metadata matched: "${alias}"`);
          break;
        }
      }
    }

    // 5. Table header column layout signatures (+25)
    const sigList = BANK_HEADER_SIGNATURES[bank.id] || [];
    for (const sigTokens of sigList) {
      if (sigTokens.every(tok => headerLower.includes(tok) || preambleLower.includes(tok))) {
        score += 25;
        evidence.push('Statement header column layout matched');
        break;
      }
    }

    // 6. Filename signal (+18) — lower weight than document preamble
    for (const alias of bank.aliases || []) {
      if (wordRegex(alias).test(filenameLower)) {
        score += 18;
        evidence.push(`Filename matched: "${alias}"`);
        break;
      }
    }

    if (score > 0) {
      scored.push({
        bankId: bank.id,
        bankName: bank.name,
        supportTier: bank.supportTier,
        score,
        evidence
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    const gen = getBankById('generic');
    return {
      bankId: gen.id,
      bankName: gen.name,
      supportTier: gen.supportTier,
      confidence: 'low',
      score: 0,
      evidence: ['No bank-specific signature matched in document preamble'],
      alternatives: [],
      accountType
    };
  }

  const top = scored[0];
  const second = scored[1];
  const margin = second ? top.score - second.score : top.score;

  let confidence = 'low';
  if (top.score >= 45 && margin >= 15) {
    confidence = 'high';
  } else if (top.score >= 22) {
    confidence = 'medium';
  }

  return {
    bankId: top.bankId,
    bankName: top.bankName,
    supportTier: top.supportTier,
    confidence,
    score: top.score,
    evidence: top.evidence,
    alternatives: scored.slice(1, 4).map(s => ({
      bankId: s.bankId,
      bankName: s.bankName,
      score: s.score
    })),
    accountType
  };
}
