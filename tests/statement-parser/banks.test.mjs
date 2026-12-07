import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { parseStatementEngine } from '../../frontend/js/statement-parser/core/engine.js';
import {
  HDFC_MULTILINE_CSV,
  HDFC_PDF_COORDINATE_PAGES,
  ICICI_SERIAL_PDF_PAGES,
  SBI_WRAPPED_DATE_PDF_PAGES,
  CANARA_ESTATEMENT_PDF_PAGES,
  AXIS_DRCR_CSV,
  KOTAK_DRCR_CSV,
  PHONEPE_WHOLE_NUMBER_CSV,
  SBI_HTML_XLS,
  HDFC_CREDIT_CARD_CSV
} from './fixtures/bank_fixtures.mjs';

const benchmarkMetrics = [];

function recordMetric(name, extracted, expected) {
  let exactMatches = 0;
  for (let i = 0; i < Math.min(extracted.length, expected.length); i++) {
    const a = extracted[i];
    const e = expected[i];
    if (a.transaction_date === e.date && a.amount_paise === e.paise && a.direction === e.direction) {
      exactMatches++;
    }
  }
  benchmarkMetrics.push({
    fixture: name,
    extracted: extracted.length,
    expected: expected.length,
    exactMatches
  });
}

describe('Priority 1 & 2 Bank Fixtures (Synthetic Ground-Truth)', () => {
  it('HDFC Bank — multiline quoted CSV with summary reconciliation', async () => {
    const res = await parseStatementEngine(HDFC_MULTILINE_CSV, { filename: 'hdfc_sep.csv' });
    assert.equal(res.bank.code, 'hdfc');
    assert.equal(res.transactions.length, 4);
    assert.equal(res.validation.openingClosingReconciled, true);
    assert.equal(res.validation.balanceDiscrepancies, 0);
    assert.equal(res.confidence.label, 'High confidence');
    recordMetric('HDFC CSV', res.transactions, [
      { date: '2026-09-01', paise: 45000, direction: 'debit' },
      { date: '2026-09-03', paise: 8500000, direction: 'credit' },
      { date: '2026-09-05', paise: 22050, direction: 'debit' },
      { date: '2026-09-10', paise: 1500000, direction: 'credit' }
    ]);
  });

  it('HDFC Bank — multi-page PDF with stacked headers, bottom-aligned amounts & page-spanning tx', async () => {
    const res = await parseStatementEngine(null, {
      filename: 'hdfc_stmt.pdf',
      syntheticPdfPages: HDFC_PDF_COORDINATE_PAGES
    });
    assert.equal(res.bank.code, 'hdfc');
    assert.equal(res.transactions.length, 2);
    assert.equal(res.transactions[0].amount_paise, 45000);
    assert.equal(res.transactions[0].direction, 'debit');
    assert.equal(res.transactions[1].amount_paise, 5000000);
    assert.equal(res.transactions[1].direction, 'credit');
    assert.equal(res.validation.openingClosingReconciled, true);
    recordMetric('HDFC Multi-Page PDF', res.transactions, [
      { date: '2026-09-01', paise: 45000, direction: 'debit' },
      { date: '2026-09-03', paise: 5000000, direction: 'credit' }
    ]);
  });

  it('ICICI Bank — leading S No. PDF with 0.00 placeholder columns', async () => {
    const res = await parseStatementEngine(null, {
      filename: 'icici_oct.pdf',
      syntheticPdfPages: ICICI_SERIAL_PDF_PAGES
    });
    assert.equal(res.bank.code, 'icici');
    assert.equal(res.transactions.length, 2);
    assert.equal(res.transactions[0].transaction_date, '2026-10-02');
    assert.equal(res.transactions[0].amount_paise, 32000);
    assert.equal(res.transactions[0].direction, 'debit');
    assert.equal(res.transactions[1].amount_paise, 2500000);
    assert.equal(res.transactions[1].direction, 'credit');
    assert.equal(res.validation.balanceDiscrepancies, 0);
    recordMetric('ICICI S.No PDF', res.transactions, [
      { date: '2026-10-02', paise: 32000, direction: 'debit' },
      { date: '2026-10-05', paise: 2500000, direction: 'credit' }
    ]);
  });

  it('SBI — wrapped 2-line dates PDF & HTML-disguised .xls export', async () => {
    const pdfRes = await parseStatementEngine(null, {
      filename: 'sbi_yono.pdf',
      syntheticPdfPages: SBI_WRAPPED_DATE_PDF_PAGES
    });
    assert.equal(pdfRes.bank.code, 'sbi');
    assert.equal(pdfRes.transactions.length, 2);
    assert.equal(pdfRes.transactions[0].transaction_date, '2026-01-05');
    assert.equal(pdfRes.transactions[0].amount_paise, 250000);
    assert.equal(pdfRes.transactions[0].direction, 'credit');
    assert.equal(pdfRes.transactions[1].transaction_date, '2026-01-07');
    assert.equal(pdfRes.transactions[1].amount_paise, 120000);
    assert.equal(pdfRes.transactions[1].direction, 'debit');
    assert.equal(pdfRes.validation.balanceDiscrepancies, 0);

    const htmlRes = await parseStatementEngine(SBI_HTML_XLS, { filename: 'sbi_export.xls' });
    assert.equal(htmlRes.bank.code, 'sbi');
    assert.equal(htmlRes.transactions.length, 2);
    assert.equal(htmlRes.validation.balanceDiscrepancies, 0);
    recordMetric('SBI Wrapped-Date PDF', pdfRes.transactions, [
      { date: '2026-01-05', paise: 250000, direction: 'credit' },
      { date: '2026-01-07', paise: 120000, direction: 'debit' }
    ]);
  });

  it('Canara Bank — e-Statement PDF with Branch column and Opening Balance reconciliation', async () => {
    const res = await parseStatementEngine(null, {
      filename: 'canara.pdf',
      syntheticPdfPages: CANARA_ESTATEMENT_PDF_PAGES
    });
    assert.equal(res.bank.code, 'canara');
    assert.equal(res.transactions.length, 2);
    assert.equal(res.transactions[0].amount_paise, 85000);
    assert.equal(res.transactions[0].direction, 'debit');
    assert.equal(res.transactions[1].amount_paise, 1000000);
    assert.equal(res.transactions[1].direction, 'credit');
    assert.equal(res.validation.openingClosingReconciled, true);
    recordMetric('Canara PDF', res.transactions, [
      { date: '2026-10-11', paise: 85000, direction: 'debit' },
      { date: '2026-10-12', paise: 1000000, direction: 'credit' }
    ]);
  });

  it('Axis Bank (DR/CR), Kotak Mahindra (Dr / Cr), PhonePe (whole numbers) & HDFC Credit Card', async () => {
    const axis = await parseStatementEngine(AXIS_DRCR_CSV, { filename: 'axis.csv' });
    assert.equal(axis.bank.code, 'axis');
    assert.equal(axis.transactions.length, 2);
    assert.equal(axis.transactions[0].direction, 'debit');
    assert.equal(axis.transactions[1].direction, 'credit');

    const kotak = await parseStatementEngine(KOTAK_DRCR_CSV, { filename: 'kotak.csv' });
    assert.equal(kotak.bank.code, 'kotak');
    assert.equal(kotak.transactions.length, 2);
    assert.equal(kotak.transactions[0].direction, 'debit');
    assert.equal(kotak.transactions[1].direction, 'credit');

    const phonepe = await parseStatementEngine(PHONEPE_WHOLE_NUMBER_CSV, { filename: 'phonepe.csv' });
    assert.equal(phonepe.bank.code, 'phonepe');
    assert.equal(phonepe.transactions.length, 2);
    assert.equal(phonepe.transactions[0].amount_paise, 5000);
    assert.equal(phonepe.transactions[1].amount_paise, 50000);

    const cc = await parseStatementEngine(HDFC_CREDIT_CARD_CSV, { filename: 'hdfc_cc.csv' });
    assert.equal(cc.bank.accountType, 'credit_card');
    assert.equal(cc.transactions.length, 3);
    assert.equal(cc.transactions[1].is_cc_payment, true);
    assert.equal(cc.transactions[1]._selected, false);
    assert.equal(cc.transactions[0]._selected, true);
  });
});
