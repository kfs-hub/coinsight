/**
 * CoinSight — Canara Bank Adapter (Priority 1 — Verified)
 * Supports: e-Statement & Passbook PDFs (Txn Date | Value Date | Cheque No | Description | Branch | Debit | Credit | Balance)
 * and CSV exports.
 */

import { BaseBankParser } from '../base_parser.js';

export class CanaraBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'canara',
      bankName: 'Canara Bank',
      supportTier: 'verified',
      supportedLayouts: ['canara_estatement_pdf', 'canara_passbook_pdf', 'canara_csv']
    });
  }

  preprocessBlock(block) {
    if (/^0+(?:\.0+)?$/.test((block.debitCell || '').trim())) block.debitCell = '';
    if (/^0+(?:\.0+)?$/.test((block.creditCell || '').trim())) block.creditCell = '';
    return block;
  }
}
