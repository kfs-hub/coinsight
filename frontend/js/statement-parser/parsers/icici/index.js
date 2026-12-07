/**
 * CoinSight — ICICI Bank Adapter (Priority 1 — Verified)
 * Supports: Serial-Number PDF (S No. | Value Date | Transaction Date | ...),
 * Detailed NetBanking PDF, CSV/XLS exports (including leading blank column).
 */

import { BaseBankParser } from '../base_parser.js';

export class IciciBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'icici',
      bankName: 'ICICI Bank',
      supportTier: 'verified',
      supportedLayouts: ['icici_serial_pdf', 'icici_detailed_pdf', 'icici_csv', 'icici_cc_pdf']
    });
  }

  preprocessBlock(block) {
    // ICICI exports often show "0.00" in the unused Debit/Credit column; normalize away
    if (/^0+(?:\.0+)?$/.test((block.debitCell || '').trim())) block.debitCell = '';
    if (/^0+(?:\.0+)?$/.test((block.creditCell || '').trim())) block.creditCell = '';
    return block;
  }
}
