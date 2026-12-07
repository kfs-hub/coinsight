import { BaseBankParser } from '../base_parser.js';

export class PnbBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'pnb',
      bankName: 'Punjab National Bank (PNB)',
      supportTier: 'experimental',
      supportedLayouts: ['pnb_pdf', 'pnb_csv']
    });
  }
}
