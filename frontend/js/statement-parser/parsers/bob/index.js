import { BaseBankParser } from '../base_parser.js';

export class BobBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'bob',
      bankName: 'Bank of Baroda',
      supportTier: 'experimental',
      supportedLayouts: ['bob_pdf', 'bob_csv']
    });
  }
}
