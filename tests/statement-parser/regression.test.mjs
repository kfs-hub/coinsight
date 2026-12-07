import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { parseStatementEngine } from '../../frontend/js/statement-parser/core/engine.js';
import { ERROR_CODES } from '../../frontend/js/statement-parser/core/exceptions.js';
import { makeToken } from './fixtures/bank_fixtures.mjs';

describe('Regression Suite: Previously Audited Parser Failures', () => {
  it('does not break early when mid-file page breaks contain "Page 1 of 2" or "Carried Forward"', async () => {
    const csv = [
      'Date,Narration,Withdrawal,Deposit,Balance',
      '01/10/2026,Swiggy Order,300.00,,9700.00',
      'Page 1 of 2,Carried Forward,,,',
      '02/10/2026,Zomato Order,200.00,,9500.00'
    ].join('\n');
    const res = await parseStatementEngine(csv, { filename: 'midpage.csv' });
    assert.equal(res.transactions.length, 2);
  });

  it('ignores narration decimals like "USD 12.50" when extracting headerless PDF amounts', async () => {
    const pages = [{
      pageNumber: 1,
      width: 595,
      height: 842,
      tokens: [
        makeToken('04/10/2026', 40, 700, 50),
        makeToken('POS APPLE USD 12.50 INTL', 110, 700, 140),
        makeToken('1,050.00 DR', 420, 700, 60),
        makeToken('8,950.00', 510, 700, 45)
      ]
    }];
    const res = await parseStatementEngine(null, { filename: 'intl.pdf', syntheticPdfPages: pages });
    assert.equal(res.transactions.length, 1);
    assert.equal(res.transactions[0].amount_paise, 105000);
  });

  it('supports manual column mapping for unrecognized headerless CSVs', async () => {
    const weirdCsv = [
      '01/10/2026|Coffee Shop|150.00|DR',
      '02/10/2026|Refund|150.00|CR'
    ].join('\n');
    const res = await parseStatementEngine(weirdCsv, {
      filename: 'unknown.csv',
      manualMapping: {
        headerIdx: -1,
        mapping: { date: 0, description: 1, amount: 2, type: 3, debit: -1, credit: -1, balance: -1, ref: -1, serial: -1, valueDate: -1, branch: -1 }
      }
    });
    assert.equal(res.transactions.length, 2);
    assert.equal(res.transactions[0].direction, 'debit');
    assert.equal(res.transactions[1].direction, 'credit');
  });

  it('rejects empty files and disguised executables with structured ParserError codes', async () => {
    await assert.rejects(
      () => parseStatementEngine(new Uint8Array(0), { filename: 'empty.csv' }),
      err => err.code === ERROR_CODES.FILE_EMPTY
    );
    await assert.rejects(
      () => parseStatementEngine(new Uint8Array([0x4D, 0x5A, 0x90, 0x00, 0x03]), { filename: 'bad.csv' }),
      err => err.code === ERROR_CODES.CORRUPTED_FILE
    );
    await assert.rejects(
      () => parseStatementEngine('<html><body>Error 404</body></html>', { filename: 'broken.pdf' }),
      err => err.code === ERROR_CODES.CORRUPTED_FILE
    );
  });

  it('flags scanned PDFs cleanly when PDF text layer is below minimum threshold', async () => {
    const fakePdfBytes = new TextEncoder().encode('%PDF-1.4\n%fake');
    const fakePdfJs = {
      getDocument: () => ({
        promise: Promise.resolve({
          numPages: 1,
          getMetadata: async () => ({ info: {} }),
          getPage: async () => ({
            getViewport: () => ({ width: 595, height: 842 }),
            getTextContent: async () => ({ items: [] })
          })
        })
      })
    };

    await assert.rejects(
      () => parseStatementEngine(fakePdfBytes, { filename: 'scanned.pdf', pdfjsLib: fakePdfJs }),
      err => err.code === ERROR_CODES.SCANNED_PDF_DETECTED
    );
  });
});
