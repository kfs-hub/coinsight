/**
 * CoinSight — UPI Wallet Adapter (PhonePe, Paytm, Google Pay)
 * Handles whole-number amounts without .00, DEBIT/CREDIT type badges,
 * and Paid to / Received from narrations.
 */

import { BaseBankParser } from '../base_parser.js';

export class WalletStatementParser extends BaseBankParser {
  constructor(bankId = 'phonepe', bankName = 'PhonePe Statement') {
    super({
      bankId,
      bankName,
      supportTier: bankId === 'phonepe' ? 'verified' : 'experimental',
      supportedLayouts: ['wallet_phonepe_pdf', 'wallet_paytm_pdf', 'wallet_paytm_csv']
    });
  }

  preprocessBlock(block) {
    // Normalize PhonePe/Paytm "DEBIT ₹500" or "CREDIT ₹1,200" markers
    if (!block.typeCell && block.amountCell) {
      if (/\bCREDIT\b|\bRECEIVED\b/i.test(block.rawLines.join(' '))) {
        block.typeCell = 'CR';
      } else if (/\bDEBIT\b|\bPAID\b/i.test(block.rawLines.join(' '))) {
        block.typeCell = 'DR';
      }
    }
    return block;
  }
}
