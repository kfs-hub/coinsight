import { BaseBankParser } from '../base_parser.js';

export class IdfcBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'idfc',
      bankName: 'IDFC FIRST Bank',
      supportTier: 'experimental',
      supportedLayouts: ['idfc_pdf', 'idfc_csv']
    });
  }
}
