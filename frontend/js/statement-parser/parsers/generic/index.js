/**
 * CoinSight — Generic Fallback Parser (Coordinate + Content Sniffing + Manual Mapping)
 */

import { BaseBankParser } from '../base_parser.js';

export class GenericStatementParser extends BaseBankParser {
  constructor(bankId = 'generic', bankName = 'Indian Bank Statement') {
    super({
      bankId,
      bankName,
      supportTier: 'generic_only',
      supportedLayouts: ['generic_coordinate', 'generic_tabular']
    });
  }
}
