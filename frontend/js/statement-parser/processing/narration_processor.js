/**
 * CoinSight — Indian Payment Metadata & Narration Processor
 *
 * - Preserves original_description verbatim
 * - Produces a clean human-readable description separately
 * - Extracts payment_method, reference_number, and evidenced merchant
 * - Provides PII masking for logs and diagnostics
 */

export function maskSensitiveText(str) {
  if (!str) return '';
  return String(str)
    // Mask 10-18 digit account/card numbers keeping last 4
    .replace(/\b(\d{6,14})(\d{4})\b/g, (_, prefix, last4) => `${'X'.repeat(Math.min(prefix.length, 8))}${last4}`)
    // Mask UPI VPAs (user@bank -> u***@bank)
    .replace(/\b([a-zA-Z0-9._-]{2})[a-zA-Z0-9._-]+@([a-zA-Z0-9]+)\b/g, '$1***@$2');
}

function cleanPartyName(str) {
  let name = String(str || '')
    .replace(/[-_/]+/g, ' ')
    .replace(/\b(?:PVT|LTD|LIMITED|INDIA|CORP|SERVICES|COMMERCE|PAYTMQR|QR|MERCHANT)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!name) return '';
  return name
    .split(' ')
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

export function extractPaymentMetadata(rawDesc, explicitRef = null) {
  const desc = String(rawDesc || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const upper = desc.toUpperCase();

  let paymentMethod = 'Other';
  let referenceNumber = explicitRef ? String(explicitRef).trim() : null;
  let merchant = null;

  // Payment channel detection
  if (/\bUPI\b|UPI\//i.test(desc)) paymentMethod = 'UPI';
  else if (/\bNEFT\b/i.test(desc)) paymentMethod = 'NEFT';
  else if (/\bRTGS\b/i.test(desc)) paymentMethod = 'RTGS';
  else if (/\bIMPS\b/i.test(desc)) paymentMethod = 'IMPS';
  else if (/\bATM\b/i.test(desc)) paymentMethod = 'ATM';
  else if (/\bNACH\b/i.test(desc)) paymentMethod = 'NACH';
  else if (/\bACH\b/i.test(desc)) paymentMethod = 'ACH';
  else if (/\bECS\b/i.test(desc)) paymentMethod = 'ECS';
  else if (/\bPOS\b|\bECOM\b|\bDEBIT\s*CARD\b|\bVISA\b|\bMASTERCARD\b|\bRUPAY\b/i.test(desc)) paymentMethod = 'Debit Card';
  else if (/\bCHQ\b|\bCHEQUE\b|\bCLG\b/i.test(desc)) paymentMethod = 'Cheque';
  else if (/\bCASH\s*DEP/i.test(desc)) paymentMethod = 'Cash Deposit';
  else if (/\bCASH\s*WDL|\bSELF\s*WDL/i.test(desc)) paymentMethod = 'Cash Withdrawal';
  else if (/\bCHARGES?\b|\bSMS\s*ALERT\b|\bAMC\b|\bFEE\b/i.test(desc)) paymentMethod = 'Bank Charges';
  else if (/\bINT\.?PD|\bINTEREST\b/i.test(desc)) paymentMethod = 'Interest';
  else if (/\bREFUND\b|\bREVERSAL\b|\bREV\b/i.test(desc)) paymentMethod = 'Refund';

  // Reference number extraction if not already supplied by Ref column
  if (!referenceNumber || !/[A-Za-z0-9]{4,}/.test(referenceNumber)) {
    const upiRef = desc.match(/UPI\/(?:CR|DR)?\/?(\d{9,16})/i) || desc.match(/UPI[-/][A-Za-z0-9\s]+[-/](\d{9,16})/i);
    const utrRef = desc.match(/\b(?:UTR|REF|RRN)[:\s#-]*([A-Z0-9]{8,22})\b/i);
    const neftRef = desc.match(/(?:NEFT|IMPS|RTGS)[\s:-]+(?:CR|DR)?[\s:-]*([A-Z0-9]{8,22})/i);
    if (upiRef) referenceNumber = upiRef[1];
    else if (utrRef) referenceNumber = utrRef[1];
    else if (neftRef) referenceNumber = neftRef[1];
    else referenceNumber = null;
  }
  if (referenceNumber && /^(?:-|nil|na|n\/a|0+)$/i.test(referenceNumber)) {
    referenceNumber = null;
  }

  // Merchant / Counterparty extraction (only when structural evidence exists)
  const upi1 = desc.match(/UPI\/(CR|DR)\/\d+\/([^/]+)/i);
  const upi2 = desc.match(/UPI\/\d+\/([^/]+)/i);
  const upi3 = desc.match(/^UPI[/-]([A-Za-z0-9\s._]+?)(?:-[A-Za-z0-9@]+|$)/i);
  const paidTo = desc.match(/(?:paid to|received from|transfer to|transfer from)\s+([A-Za-z0-9 .&-]{2,40})/i);

  if (upi1) merchant = cleanPartyName(upi1[2]);
  else if (upi2) merchant = cleanPartyName(upi2[1]);
  else if (upi3 && upi3[1].length > 2) merchant = cleanPartyName(upi3[1]);
  else if (paidTo) merchant = cleanPartyName(paidTo[1]);
  else if (upper.includes('SWIGGY')) merchant = 'Swiggy';
  else if (upper.includes('ZOMATO')) merchant = 'Zomato';
  else if (upper.includes('AMAZON')) merchant = 'Amazon';
  else if (upper.includes('FLIPKART')) merchant = 'Flipkart';
  else if (upper.includes('BLINKIT')) merchant = 'Blinkit';
  else if (upper.includes('ZEPTO')) merchant = 'Zepto';
  else if (upper.includes('UBER')) merchant = 'Uber';
  else if (upper.includes('OLA')) merchant = 'Ola';
  else if (upper.includes('NETFLIX')) merchant = 'Netflix';
  else if (upper.includes('SPOTIFY')) merchant = 'Spotify';

  if (merchant && merchant.length < 2) merchant = null;

  return { paymentMethod, referenceNumber, merchant };
}

export function cleanDescription(raw) {
  let desc = String(raw || '').trim();
  desc = desc.replace(/\\n/g, ' ').replace(/\\t/g, ' ').replace(/[\n\r\t]/g, ' ').replace(/\s{2,}/g, ' ');

  // Strip branch suffixes
  desc = desc.replace(/\s+\d{6,}\s+AT\s+\d+\s+[A-Za-z\s]+BRANCH$/i, '');
  desc = desc.replace(/\s+AT\s+\d+\s+[A-Za-z\s]+BRANCH$/i, '');

  const upiMatch1 = desc.match(/UPI\/(CR|DR)\/\d+\/([^/]+)/i);
  if (upiMatch1) {
    const isCr = upiMatch1[1].toUpperCase() === 'CR';
    const party = cleanPartyName(upiMatch1[2]);
    return `${party || 'UPI Transfer'} (${isCr ? 'UPI Received' : 'UPI'})`;
  }

  const upiMatch2 = desc.match(/UPI\/\d+\/([^/]+)/i);
  if (upiMatch2) {
    return `${cleanPartyName(upiMatch2[1]) || 'UPI Transfer'} (UPI)`;
  }

  const upiMatch3 = desc.match(/^UPI[/-]([A-Za-z0-9\s._]+?)(?:-[A-Za-z0-9@]+|$)/i);
  if (upiMatch3 && upiMatch3[1].trim().length > 2) {
    return `${cleanPartyName(upiMatch3[1]) || 'UPI Transfer'} (UPI)`;
  }

  const neftMatch = desc.match(/NEFT\s*(CR|DR)?[-:\s]+[A-Za-z0-9]+[-:\s]+([^/-]+)(?:[-:\s]+(.*))?/i);
  if (neftMatch) {
    const isCr = (neftMatch[1] || '').toUpperCase() === 'CR';
    const party = cleanPartyName(neftMatch[2]);
    const extra = neftMatch[3] && !/^\d+$/.test(neftMatch[3].trim()) ? ` - ${cleanPartyName(neftMatch[3])}` : '';
    return `${party || 'NEFT'}${extra} (${isCr ? 'NEFT Credit' : 'NEFT Debit'})`;
  }

  const impsMatch = desc.match(/IMPS[-:\s]+[A-Za-z0-9]+[-:\s]+([^/-]+)/i);
  if (impsMatch) {
    return `${cleanPartyName(impsMatch[1]) || 'IMPS Transfer'} (IMPS)`;
  }

  const posMatch = desc.match(/POS\s+(?:\d+[X*]+\d+\s+)?(.*)/i);
  if (posMatch && posMatch[1].trim()) {
    return `${cleanPartyName(posMatch[1]) || posMatch[1].trim()} (Card)`;
  }

  if (/ATM\s*(?:WDL|CASH|WITHDRAWAL)/i.test(desc)) {
    return 'Cash Withdrawal (ATM)';
  }

  const achMatch = desc.match(/A[CN]H\s*[DC]?[-:\s]+([^/-]+)/i);
  if (achMatch && achMatch[1].trim()) {
    return `${cleanPartyName(achMatch[1]) || achMatch[1].trim()} (Auto-Debit)`;
  }

  desc = desc
    .replace(/^DEP\s*TFR\s*/i, 'Transfer In - ')
    .replace(/^WDL\s*TFR\s*/i, 'Transfer Out - ')
    .replace(/^INT\.?PD[:\s]*/i, 'Interest Credited - ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return desc.length > 1 ? desc : 'Bank Transaction';
}
