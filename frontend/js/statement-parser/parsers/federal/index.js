import { BaseBankParser } from '../base_parser.js';

export class FederalBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'federal',
      bankName: 'Federal Bank / Scapia',
      supportTier: 'experimental',
      supportedLayouts: ['federal_pdf', 'federal_csv']
    });
  }
}
