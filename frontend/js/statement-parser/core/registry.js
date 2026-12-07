/**
 * CoinSight — Centralized Indian Bank Registry
 *
 * Classifies bank support honestly into:
 * - 'verified': Dedicated adapter tested against ground-truth fixtures
 * - 'experimental': Dedicated adapter implemented; limited fixture coverage
 * - 'generic_only': Recognized by detector; parsed via generic/coordinate engine
 * - 'unsupported': Known unsupported/blocked format
 */

const BANK_ENTRIES = [
  // ── Priority 1 — Core Banks (Verified) ──
  {
    id: 'hdfc',
    name: 'HDFC Bank',
    aliases: ['hdfc bank', 'hdfcbank', 'hdfc', 'hdfc credit card'],
    ifscPrefixes: ['HDFC'],
    domains: ['hdfcbank.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['hdfc_netbanking_pdf', 'hdfc_email_pdf', 'hdfc_csv', 'hdfc_cc_pdf'],
    priority: 1,
    supportTier: 'verified',
    limitations: ['Scanned PDFs require local OCR pass; Credit Card repayments default to excluded.']
  },
  {
    id: 'icici',
    name: 'ICICI Bank',
    aliases: ['icici bank', 'icicibank', 'icici'],
    ifscPrefixes: ['ICIC'],
    domains: ['icicibank.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['icici_serial_pdf', 'icici_detailed_pdf', 'icici_csv', 'icici_cc_pdf'],
    priority: 1,
    supportTier: 'verified',
    limitations: ['Older password-protected PDFs require customer Name+DOB unlock.']
  },
  {
    id: 'sbi',
    name: 'State Bank of India (SBI)',
    aliases: ['state bank of india', 'state bank', 'sbi', 'onlinesbi', 'yono sbi', 'sbi card'],
    ifscPrefixes: ['SBIN'],
    domains: ['onlinesbi.sbi', 'sbi.co.in', 'sbicard.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls', 'tsv'],
    layouts: ['sbi_yono_pdf', 'sbi_onlinesbi_pdf', 'sbi_xls_html', 'sbi_tsv'],
    priority: 1,
    supportTier: 'verified',
    limitations: ['OnlineSBI legacy .xls files are HTML/TSV tables handled via fallback reader.']
  },
  {
    id: 'canara',
    name: 'Canara Bank',
    aliases: ['canara bank', 'canara', 'canarabank'],
    ifscPrefixes: ['CNRB'],
    domains: ['canarabank.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['canara_estatement_pdf', 'canara_passbook_pdf', 'canara_csv'],
    priority: 1,
    supportTier: 'verified',
    limitations: ['Multi-line UPI narrations rely on spatial coordinate bucketing.']
  },

  // ── Priority 2 — Major Banks & Wallets ──
  {
    id: 'axis',
    name: 'Axis Bank',
    aliases: ['axis bank', 'axisbank', 'axis'],
    ifscPrefixes: ['UTIB'],
    domains: ['axisbank.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['axis_drcr_pdf', 'axis_dual_pdf', 'axis_csv'],
    priority: 2,
    supportTier: 'verified',
    limitations: ['Some corporate current account exports use DR/CR single-amount columns.']
  },
  {
    id: 'kotak',
    name: 'Kotak Mahindra Bank',
    aliases: ['kotak mahindra bank', 'kotak mahindra', 'kotak bank', 'kotak', 'kotak811'],
    ifscPrefixes: ['KKBK'],
    domains: ['kotak.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['kotak_drcr_pdf', 'kotak_dual_pdf', 'kotak_csv'],
    priority: 2,
    supportTier: 'verified',
    limitations: ['Kotak 811 statements may show Dr/Cr as a separate column.']
  },
  {
    id: 'bob',
    name: 'Bank of Baroda',
    aliases: ['bank of baroda', 'baroda', 'bob world'],
    ifscPrefixes: ['BARB'],
    domains: ['bankofbaroda.in'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['bob_pdf', 'bob_csv'],
    priority: 2,
    supportTier: 'experimental',
    limitations: ['Experimental layout adapter; verify running balance totals in review.']
  },
  {
    id: 'pnb',
    name: 'Punjab National Bank (PNB)',
    aliases: ['punjab national bank', 'punjab national', 'pnb one', 'pnb'],
    ifscPrefixes: ['PUNB'],
    domains: ['pnbindia.in', 'netpnb.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['pnb_pdf', 'pnb_csv'],
    priority: 2,
    supportTier: 'experimental',
    limitations: ['Experimental adapter; PNB legacy PDFs may omit running balances on page breaks.']
  },
  {
    id: 'union_bank',
    name: 'Union Bank of India',
    aliases: ['union bank of india', 'union bank', 'vyom'],
    ifscPrefixes: ['UBIN'],
    domains: ['unionbankofindia.co.in'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['generic_coordinate'],
    priority: 2,
    supportTier: 'generic_only',
    limitations: ['Uses generic coordinate/header extraction; review totals before import.']
  },
  {
    id: 'indian_bank',
    name: 'Indian Bank',
    aliases: ['indian bank', 'indOASIS', 'allahabad bank'],
    ifscPrefixes: ['IDIB'],
    domains: ['indianbank.in'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['generic_coordinate'],
    priority: 2,
    supportTier: 'generic_only',
    limitations: ['Uses generic coordinate/header extraction; review totals before import.']
  },
  {
    id: 'federal',
    name: 'Federal Bank / Scapia',
    aliases: ['federal bank', 'fedmobile', 'scapia', 'fi money', 'epifi', 'jupiter'],
    ifscPrefixes: ['FDRL'],
    domains: ['federalbank.co.in', 'fi.money', 'jupiter.money'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['federal_pdf', 'federal_csv'],
    priority: 2,
    supportTier: 'experimental',
    limitations: ['Covers Federal Bank, Fi, and Jupiter co-branded layouts experimentally.']
  },
  {
    id: 'idfc',
    name: 'IDFC FIRST Bank',
    aliases: ['idfc first bank', 'idfc first', 'idfc'],
    ifscPrefixes: ['IDFB'],
    domains: ['idfcfirstbank.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['idfc_pdf', 'idfc_csv'],
    priority: 2,
    supportTier: 'experimental',
    limitations: ['Experimental adapter for IDFC FIRST e-statements.']
  },
  {
    id: 'indusind',
    name: 'IndusInd Bank',
    aliases: ['indusind bank', 'indusind'],
    ifscPrefixes: ['INDB'],
    domains: ['indusind.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['generic_coordinate'],
    priority: 2,
    supportTier: 'generic_only',
    limitations: ['Uses generic coordinate/header extraction.']
  },
  {
    id: 'yes',
    name: 'YES Bank',
    aliases: ['yes bank', 'yesbank'],
    ifscPrefixes: ['YESB'],
    domains: ['yesbank.in'],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'],
    layouts: ['generic_coordinate'],
    priority: 2,
    supportTier: 'generic_only',
    limitations: ['Uses generic coordinate/header extraction.']
  },

  // ── UPI Wallet Statements ──
  {
    id: 'phonepe',
    name: 'PhonePe Statement',
    aliases: ['phonepe', 'phone pe'],
    ifscPrefixes: [],
    domains: ['phonepe.com'],
    supportedFormats: ['pdf', 'csv'],
    layouts: ['wallet_phonepe_pdf'],
    priority: 2,
    supportTier: 'verified',
    limitations: ['Wallet/UPI statements do not carry a bank running balance column.']
  },
  {
    id: 'paytm',
    name: 'Paytm Statement',
    aliases: ['paytm', 'paytm payments bank'],
    ifscPrefixes: ['PYTM'],
    domains: ['paytm.com'],
    supportedFormats: ['pdf', 'csv', 'xlsx'],
    layouts: ['wallet_paytm_pdf', 'wallet_paytm_csv'],
    priority: 2,
    supportTier: 'experimental',
    limitations: ['Paytm UPI PDF exports omit running balances on some layouts.']
  },
  {
    id: 'gpay',
    name: 'Google Pay Statement',
    aliases: ['google pay', 'gpay', 'tez'],
    ifscPrefixes: [],
    domains: ['pay.google.com'],
    supportedFormats: ['pdf', 'csv'],
    layouts: ['generic_coordinate'],
    priority: 2,
    supportTier: 'generic_only',
    limitations: ['Uses generic coordinate extraction.']
  },

  // ── Priority 3 — Additional Indian Banks (Generic Extraction) ──
  { id: 'iob', name: 'Indian Overseas Bank', aliases: ['indian overseas bank', 'iob'], ifscPrefixes: ['IOBA'], domains: ['iob.in'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'boi', name: 'Bank of India', aliases: ['bank of india'], ifscPrefixes: ['BKID'], domains: ['bankofindia.co.in'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'cbi', name: 'Central Bank of India', aliases: ['central bank of india'], ifscPrefixes: ['CBIN'], domains: ['centralbankofindia.co.in'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'uco', name: 'UCO Bank', aliases: ['uco bank'], ifscPrefixes: ['UCBA'], domains: ['ucobank.com'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'karnataka', name: 'Karnataka Bank', aliases: ['karnataka bank'], ifscPrefixes: ['KARB'], domains: ['karnatakabank.com'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'sib', name: 'South Indian Bank', aliases: ['south indian bank'], ifscPrefixes: ['SIBL'], domains: ['southindianbank.com'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'kvb', name: 'Karur Vysya Bank', aliases: ['karur vysya bank', 'kvb'], ifscPrefixes: ['KVBL'], domains: ['kvb.co.in'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'tmb', name: 'Tamilnad Mercantile Bank', aliases: ['tamilnad mercantile bank', 'tmb'], ifscPrefixes: ['TMBL'], domains: ['tmb.in'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'bandhan', name: 'Bandhan Bank', aliases: ['bandhan bank'], ifscPrefixes: ['BDBL'], domains: ['bandhanbank.com'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'rbl', name: 'RBL Bank', aliases: ['rbl bank', 'ratnakar bank'], ifscPrefixes: ['RATN'], domains: ['rblbank.com'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'au_sfb', name: 'AU Small Finance Bank', aliases: ['au small finance bank', 'au bank'], ifscPrefixes: ['AUBL'], domains: ['aubank.in'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'equitas', name: 'Equitas Small Finance Bank', aliases: ['equitas small finance', 'equitas bank'], ifscPrefixes: ['ESFB'], domains: ['equitasbank.com'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },
  { id: 'ujjivan', name: 'Ujjivan Small Finance Bank', aliases: ['ujjivan small finance', 'ujjivan bank'], ifscPrefixes: ['UJVN'], domains: ['ujjivansfb.in'], supportedFormats: ['pdf', 'csv', 'xlsx', 'xls'], layouts: ['generic_coordinate'], priority: 3, supportTier: 'generic_only', limitations: ['Generic coordinate extraction; verify before import.'] },

  // ── Generic Fallback Entry ──
  {
    id: 'generic',
    name: 'Indian Bank Statement',
    aliases: [],
    ifscPrefixes: [],
    domains: [],
    supportedFormats: ['pdf', 'csv', 'xlsx', 'xls', 'tsv'],
    layouts: ['generic_coordinate', 'generic_tabular'],
    priority: 99,
    supportTier: 'generic_only',
    limitations: ['Generic header/coordinate detection; user verification recommended.']
  }
];

const registryMap = new Map(BANK_ENTRIES.map(entry => [entry.id, entry]));

export function getBankRegistry() {
  return Array.from(registryMap.values());
}

export function getBankById(id) {
  return registryMap.get(id) || registryMap.get('generic');
}

export function registerBank(entry) {
  if (!entry || !entry.id) throw new Error('Bank registry entry requires an id.');
  registryMap.set(entry.id, entry);
}

// Legacy compatibility view
export const BANK_PROFILES = BANK_ENTRIES
  .filter(b => b.id !== 'generic')
  .map(b => ({
    code: b.id,
    name: b.name,
    keywords: b.aliases,
    ifscPrefixes: b.ifscPrefixes
  }));
