import { BaseBankParser } from '../base_parser.js';

export class AxisBankParser extends BaseBankParser {
  constructor() {
    super({
      bankId: 'axis',
      bankName: 'Axis Bank',
      supportTier: 'verified',
      supportedLayouts: ['axis_drcr_pdf', 'axis_dual_pdf', 'axis_csv']
    });
  }
}
