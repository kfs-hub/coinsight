import { BaseBankParser } from '../base_parser.js';

export class KotakBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'kotak',
      bankName: 'Kotak Mahindra Bank',
      supportTier: 'verified',
      supportedLayouts: ['kotak_drcr_pdf', 'kotak_dual_pdf', 'kotak_csv']
    });
  }
}
