/**
 * CoinSight — HDFC Bank Adapter (Priority 1 — Verified)
 * Supports: NetBanking PDF, Email e-Statement PDF, CSV/XLS exports, HDFC Credit Card guard.
 */

import { BaseBankParser } from '../base_parser.js';

export class HdfcBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'hdfc',
      bankName: 'HDFC Bank',
      supportTier: 'verified',
      supportedLayouts: ['hdfc_netbanking_pdf', 'hdfc_email_pdf', 'hdfc_csv', 'hdfc_cc_pdf']
    });
  }

  shouldSkipTabularRow(row, mapping) {
    if (super.shouldSkipTabularRow(row, mapping)) return true;
    const joined = row.join('').trim();
    // HDFC CSVs contain separator rows of asterisks "********"
    if (/^\*{4,}$/.test(joined)) return true;
    return false;
  }

  preprocessBlock(block) {
    // HDFC NetBanking PDFs occasionally append Chq/Ref No. inside Narration when unbanded
    if (block.description && !block.ref) {
      const m = block.description.match(/\b(\d{12,16})\s*$/);
      if (m) block.ref = m[1];
    }
    return block;
  }
}
