/**
 * CoinSight — Statement Layout Variant Detector
 */

export function detectLayout({ bankId, format, headerText = '', accountType = 'savings' }) {
  const h = (headerText || '').toLowerCase();

  if (accountType === 'credit_card') {
    return `${bankId}_cc_${format}`;
  }

  if (format === 'csv' || format === 'xlsx' || format === 'xls' || format === 'html_table') {
    if (format === 'html_table') return `${bankId}_xls_html`;
    return `${bankId}_tabular`;
  }

  // PDF layout hints
  if (bankId === 'hdfc') {
    if (h.includes('value dt') && h.includes('withdrawal')) return 'hdfc_netbanking_pdf';
    return 'hdfc_email_pdf';
  }
  if (bankId === 'icici') {
    if (h.includes('s no') || h.includes('sl no') || h.includes('sr no')) return 'icici_serial_pdf';
    return 'icici_detailed_pdf';
  }
  if (bankId === 'sbi') {
    if (h.includes('txn date') && h.includes('value date')) return 'sbi_yono_pdf';
    return 'sbi_onlinesbi_pdf';
  }
  if (bankId === 'canara') {
    return 'canara_estatement_pdf';
  }
  if (bankId === 'axis') {
    return h.includes('dr') && h.includes('cr') && !h.includes('debit') ? 'axis_drcr_pdf' : 'axis_dual_pdf';
  }
  if (bankId === 'kotak') {
    return h.includes('dr / cr') || h.includes('dr/cr') ? 'kotak_drcr_pdf' : 'kotak_dual_pdf';
  }

  return `${bankId}_${format}`;
}
