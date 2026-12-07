/**
 * CoinSight — State Bank of India (SBI) Adapter (Priority 1 — Verified)
 * Supports: YONO / OnlineSBI PDF (including wrapped 2-line dates like "05 Jan\n2025"),
 * HTML-disguised .xls exports, and tab-delimited OnlineSBI text exports.
 */

import { BaseBankParser } from '../base_parser.js';

export class SbiBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'sbi',
      bankName: 'State Bank of India (SBI)',
      supportTier: 'verified',
      supportedLayouts: ['sbi_yono_pdf', 'sbi_onlinesbi_pdf', 'sbi_xls_html', 'sbi_tsv']
    });
  }

  preprocessBlock(block) {
    // Clean SBI transfer prefixes while preserving original narration in original_description
    if (block.ref && /^(?:TRANSFER|BY\s+TRANSFER|TO\s+TRANSFER)$/i.test(block.ref)) {
      block.ref = null;
    }
    return block;
  }
}
