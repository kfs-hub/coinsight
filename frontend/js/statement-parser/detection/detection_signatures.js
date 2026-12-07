/**
 * CoinSight — Document-Level Bank & Account Type Signatures
 * Used strictly on document preambles, titles, headers, and metadata —
 * NOT inside transaction narrations where third-party IFSCs/bank names appear.
 */

export const CREDIT_CARD_INDICATORS = [
  /\bcredit\s*card\s*(?:statement|summary|e-?statement)\b/i,
  /\bminimum\s*(?:amount\s*)?due\b/i,
  /\btotal\s*(?:amount\s*)?due\b/i,
  /\bpayment\s*due\s*date\b/i,
  /\bavailable\s*credit\s*limit\b/i,
  /\btotal\s*credit\s*limit\b/i,
  /\bcash\s*limit\b/i,
  /\breward\s*points?\s*(?:summary|earned|balance)\b/i,
  /\bsbi\s*card\b/i,
  /\bcard\s*(?:no|number)\s*[:\-]?\s*[x*\d]{4}/i
];

export const CURRENT_ACCOUNT_INDICATORS = [
  /\bcurrent\s*(?:account|a\/c)\b/i,
  /\boverdraft\s*(?:account|limit|a\/c)\b/i,
  /\bcash\s*credit\s*a\/c\b/i,
  /\bbusiness\s*(?:banking|statement|account)\b/i
];

export const SAVINGS_ACCOUNT_INDICATORS = [
  /\bsavings?\s*(?:account|bank\s*account|a\/c)\b/i,
  /\bsb\s*account\b/i,
  /\bsalary\s*account\b/i
];

export const WALLET_INDICATORS = [
  /\bphonepe\b.*\btransaction\s*statement\b/i,
  /\bpaytm\b.*\b(?:passbook|upi\s*statement|payment\s*history)\b/i,
  /\bgoogle\s*pay\b.*\bstatement\b/i
];

export const BANK_HEADER_SIGNATURES = {
  hdfc: [
    ['narration', 'withdrawal amt', 'deposit amt', 'closing balance'],
    ['date', 'narration', 'chq', 'value dt', 'withdrawal', 'deposit'],
    ['hdfc bank limited', 'account statement']
  ],
  icici: [
    ['transaction remarks', 'withdrawal amount', 'deposit amount', 'balance'],
    ['s no', 'value date', 'transaction date', 'transaction remarks'],
    ['icici bank limited', 'statement of transactions']
  ],
  sbi: [
    ['txn date', 'value date', 'description', 'ref no'],
    ['txn date', 'value date', 'debit', 'credit', 'balance'],
    ['state bank of india', 'account statement']
  ],
  canara: [
    ['txn date', 'value date', 'cheque no', 'description', 'branch', 'debit', 'credit'],
    ['opening balance', 'closing balance', 'canara bank']
  ],
  axis: [
    ['tran date', 'chq no', 'particulars', 'dr', 'cr', 'bal'],
    ['tran date', 'particulars', 'debit', 'credit', 'balance']
  ],
  kotak: [
    ['narration', 'chq/ref no', 'withdrawal(dr)', 'deposit(cr)'],
    ['date', 'description', 'chq', 'amount', 'dr / cr', 'balance']
  ],
  bob: [
    ['tran date', 'particulars', 'withdrawal', 'deposit', 'balance']
  ],
  pnb: [
    ['transaction date', 'cheque no', 'particulars', 'withdrawal', 'deposit']
  ],
  idfc: [
    ['transaction date', 'value date', 'particulars', 'cheque no', 'debit', 'credit', 'balance']
  ],
  federal: [
    ['date', 'particulars', 'tran id', 'withdrawals', 'deposits', 'balance']
  ]
};
