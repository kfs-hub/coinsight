/**
 * CoinSight — Synthetic Ground-Truth Bank Statement Fixtures
 *
 * NOTE: All fixtures are strictly synthetic test data (zero real customer PII).
 * Includes PDF token-coordinate fixtures modeling exact glyph geometry from
 * HDFC, ICICI, SBI, Canara, Axis, Kotak, PhonePe, and Credit Card statements.
 */

export function makeToken(str, x, y, width = str.length * 5, height = 9) {
  return { str, x, xEnd: x + width, y, width, height, ocrConfidence: null };
}

export const HDFC_MULTILINE_CSV = [
  'HDFC BANK LIMITED',
  'Account Statement - Savings Account',
  'Branch: KORAMANGALA BANGALORE, IFSC: HDFC0000053',
  'Account No: 50100123456789',
  'Statement Period: 01/09/2026 to 30/09/2026',
  '',
  'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
  '********,********,****,****,****,****,****',
  '01/09/2026,"UPI/DR/428912001/SWIGGY/HDFC\nOrder #9981 Food",000428912001,01/09/2026,450.00,,49550.00',
  '03/09/2026,NEFT CR-SBIN0001234-TECH MAHINDRA-SALARY,000428913002,03/09/2026,,85000.00,134550.00',
  '05/09/2026,"UPI/DR/428914003/UBER ""TRIP""/AXIS",000428914003,05/09/2026,220.50,,134329.50',
  '10/09/2026,UPI/CR/428918004/RAHUL SHARMA/SBIN/Freelance Project,000428918004,10/09/2026,,15000.00,149329.50',
  'Statement Summary',
  'Opening Balance: 50,000.00',
  'Closing Balance: 1,49,329.50'
].join('\n');

export const HDFC_PDF_COORDINATE_PAGES = [
  {
    pageNumber: 1,
    width: 595,
    height: 842,
    tokens: [
      makeToken('HDFC BANK LIMITED', 40, 800, 120, 12),
      makeToken('Account Statement', 40, 784, 100, 10),
      makeToken('IFSC: HDFC0000053', 40, 768, 90, 9),
      makeToken('Opening Balance: 10,000.00', 40, 750, 130, 9),
      // Stacked 2-line PDF header
      makeToken('Date', 40, 710, 25),
      makeToken('Narration', 100, 710, 50),
      makeToken('Chq./Ref.No.', 280, 710, 60),
      makeToken('Withdrawal', 360, 714, 52),
      makeToken('Amt.', 372, 704, 24),
      makeToken('Deposit', 435, 714, 42),
      makeToken('Amt.', 442, 704, 24),
      makeToken('Closing', 505, 714, 42),
      makeToken('Balance', 505, 704, 42),
      // Tx 1: Multi-line narration with BOTTOM-ALIGNED amount on line 3!
      makeToken('01/09/2026', 40, 680, 52),
      makeToken('UPI/123456789012', 100, 680, 95),
      makeToken('000123456789', 280, 680, 60),
      makeToken('SWIGGY PAYMENT', 100, 668, 95),
      makeToken('UPI TRANSFER', 100, 656, 80),
      makeToken('450.00', 375, 656, 35),
      makeToken('9,550.00', 510, 656, 45),
      // Tx 2: Multi-page continuation starts at bottom of Page 1
      makeToken('03/09/2026', 40, 90, 52),
      makeToken('NEFT CR-SBIN0001122-INFOSYS', 100, 90, 140),
      makeToken('Page 1 of 2', 260, 35, 55)
    ]
  },
  {
    pageNumber: 2,
    width: 595,
    height: 842,
    tokens: [
      makeToken('HDFC BANK LIMITED', 40, 800, 120, 12),
      // Repeated header on Page 2
      makeToken('Date', 40, 760, 25),
      makeToken('Narration', 100, 760, 50),
      makeToken('Chq./Ref.No.', 280, 760, 60),
      makeToken('Withdrawal Amt.', 360, 760, 65),
      makeToken('Deposit Amt.', 435, 760, 55),
      makeToken('Closing Balance', 505, 760, 65),
      // Continuation of Tx 2 from Page 1 with amount on Page 2!
      makeToken('SALARY CREDIT AUG', 100, 735, 110),
      makeToken('50,000.00', 440, 735, 48),
      makeToken('59,550.00', 510, 735, 48),
      makeToken('Page 2 of 2', 260, 35, 55)
    ]
  }
];

export const ICICI_SERIAL_PDF_PAGES = [
  {
    pageNumber: 1,
    width: 620,
    height: 842,
    tokens: [
      makeToken('ICICI Bank Limited', 40, 800, 110, 12),
      makeToken('Statement of Transactions - Savings Account', 40, 784, 190, 9),
      makeToken('IFSC: ICIC0000104', 40, 768, 90, 9),
      // Header with leading S No. column
      makeToken('S No.', 30, 720, 25),
      makeToken('Value Date', 70, 720, 50),
      makeToken('Transaction Date', 135, 720, 70),
      makeToken('Transaction Remarks', 220, 720, 110),
      makeToken('Withdrawal Amount (INR)', 365, 720, 85),
      makeToken('Deposit Amount (INR)', 465, 720, 75),
      makeToken('Balance (INR)', 555, 720, 55),
      // Rows with 0.00 placeholders in unused column
      makeToken('1', 35, 695, 8),
      makeToken('02/10/2026', 70, 695, 50),
      makeToken('02/10/2026', 135, 695, 50),
      makeToken('UPI/DR/777111222/ZOMATO/ICIC', 220, 695, 130),
      makeToken('320.00', 385, 695, 35),
      makeToken('0.00', 485, 695, 25),
      makeToken('19,680.00', 560, 695, 45),

      makeToken('2', 35, 675, 8),
      makeToken('05/10/2026', 70, 675, 50),
      makeToken('05/10/2026', 135, 675, 50),
      makeToken('NEFT/CR/999888777/ACME CORP', 220, 675, 130),
      makeToken('0.00', 385, 675, 25),
      makeToken('25,000.00', 475, 675, 45),
      makeToken('44,680.00', 560, 675, 45)
    ]
  }
];

export const SBI_WRAPPED_DATE_PDF_PAGES = [
  {
    pageNumber: 1,
    width: 595,
    height: 842,
    tokens: [
      makeToken('State Bank of India', 40, 800, 110, 12),
      makeToken('Account Statement - https://www.onlinesbi.sbi', 40, 784, 210, 9),
      makeToken('IFS Code: SBIN0000813', 40, 768, 100, 9),
      makeToken('Txn Date', 40, 720, 42),
      makeToken('Value Date', 98, 720, 48),
      makeToken('Description', 160, 720, 65),
      makeToken('Ref No./Cheque No.', 300, 720, 75),
      makeToken('Debit', 395, 720, 30),
      makeToken('Credit', 450, 720, 32),
      makeToken('Balance', 515, 720, 40),
      // Wrapped 2-line date: "05 Jan" on row 1, "2026" on row 2
      makeToken('05 Jan', 40, 690, 32),
      makeToken('05 Jan', 98, 690, 32),
      makeToken('BY TRANSFER-UPI/CR/555666777/ANITA', 160, 690, 130),
      makeToken('555666777', 300, 690, 50),
      makeToken('2,500.00', 450, 690, 40),
      makeToken('12,500.00', 515, 690, 45),
      makeToken('2026', 40, 678, 24),
      makeToken('2026', 98, 678, 24),
      // Second wrapped date row
      makeToken('07 Jan', 40, 655, 32),
      makeToken('07 Jan', 98, 655, 32),
      makeToken('TO TRANSFER-UPI/DR/888999000/BESCOM', 160, 655, 130),
      makeToken('1,200.00', 395, 655, 40),
      makeToken('11,300.00', 515, 655, 45),
      makeToken('2026', 40, 643, 24),
      makeToken('2026', 98, 643, 24)
    ]
  }
];

export const CANARA_ESTATEMENT_PDF_PAGES = [
  {
    pageNumber: 1,
    width: 610,
    height: 842,
    tokens: [
      makeToken('CANARA BANK', 40, 800, 90, 12),
      makeToken('e-Passbook Account Statement', 40, 784, 140, 9),
      makeToken('IFSC Code: CNRB0001204', 40, 768, 110, 9),
      makeToken('Opening Balance 15,000.00', 40, 748, 130, 9),
      makeToken('Txn Date', 35, 715, 42),
      makeToken('Value Date', 90, 715, 46),
      makeToken('Cheque No', 150, 715, 45),
      makeToken('Description', 210, 715, 60),
      makeToken('Branch', 355, 715, 35),
      makeToken('Debit', 410, 715, 30),
      makeToken('Credit', 470, 715, 32),
      makeToken('Balance', 535, 715, 40),
      // Row 1
      makeToken('11/10/2026', 35, 690, 48),
      makeToken('11/10/2026', 90, 690, 48),
      makeToken('UPI/DR/101010101/BLINKIT', 210, 690, 120),
      makeToken('1204', 355, 690, 22),
      makeToken('850.00', 410, 690, 35),
      makeToken('14,150.00', 535, 690, 45),
      // Row 2
      makeToken('12/10/2026', 35, 668, 48),
      makeToken('12/10/2026', 90, 668, 48),
      makeToken('IMPS-202020202-CLIENT PAY', 210, 668, 120),
      makeToken('1204', 355, 668, 22),
      makeToken('10,000.00', 470, 668, 45),
      makeToken('24,150.00', 535, 668, 45)
    ]
  }
];

export const AXIS_DRCR_CSV = [
  'AXIS BANK LIMITED',
  'IFSC: UTIB0000112',
  'Tran Date,Chq No,Particulars,Amount(INR),DR/CR,Balance',
  '01-11-2026,,UPI/DR/311111111/AIRTEL,799.00,DR,19201.00',
  '02-11-2026,,NEFT CR-HDFC000001-STIPEND,25000.00,CR,44201.00'
].join('\n');

export const KOTAK_DRCR_CSV = [
  'Kotak Mahindra Bank',
  'IFSC: KKBK0000421',
  'Sl. No.,Date,Description,Chq / Ref No,Amount,Dr / Cr,Balance',
  '1,05-11-2026,UPI/APOLLO PHARMACY,909090909,640.00,DR,9360.00',
  '2,06-11-2026,SALARY CREDIT,909090910,40000.00,CR,49360.00'
].join('\n');

export const PHONEPE_WHOLE_NUMBER_CSV = [
  'PhonePe Transaction Statement',
  'Date,Transaction Details,Type,Amount',
  '10 Nov 2026,Paid to Tea Stall,DEBIT,50',
  '11 Nov 2026,Received from Friend,CREDIT,500'
].join('\n');

export const SBI_HTML_XLS = `<!DOCTYPE html><html><body><table>
  <tr><th colspan="6">State Bank of India — Account Statement</th></tr>
  <tr><th>Txn Date</th><th>Value Date</th><th>Description</th><th>Debit</th><th>Credit</th><th>Balance</th></tr>
  <tr><td>14 Nov 2026</td><td>14 Nov 2026</td><td>UPI/DR/112233445/SWIGGY</td><td>350.00</td><td></td><td>9,650.00</td></tr>
  <tr><td>15 Nov 2026</td><td>15 Nov 2026</td><td>BY TRANSFER-NEFT-SALARY</td><td></td><td>50,000.00</td><td>59,650.00</td></tr>
</table></body></html>`;

export const HDFC_CREDIT_CARD_CSV = [
  'HDFC BANK CREDIT CARD STATEMENT',
  'Card Number: XXXX-XXXX-XXXX-4321',
  'Minimum Amount Due: 1,500.00 | Total Amount Due: 12,450.00 | Payment Due Date: 25/11/2026',
  'Date,Transaction Description,Amount,Dr/Cr',
  '02/11/2026,AMAZON INDIA RETAIL,2450.00,DR',
  '05/11/2026,BBPS PAYMENT RECEIVED THANK YOU,10000.00,CR',
  '08/11/2026,SWIGGY INSTAMART,450.00,DR'
].join('\n');
