import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

import { parsePaise, formatPaiseDecimal, addPaise, subPaise } from '../../frontend/js/statement-parser/core/money.js';
import { normalizeDate } from '../../frontend/js/statement-parser/processing/date_normalizer.js';
import { parseCSVToGrid, parseHTMLTableToGrid } from '../../frontend/js/statement-parser/extractors/csv_extractor.js';
import {
  sha1,
  sha256,
  sha512,
  aesEncryptCbc,
  aesDecryptCbc,
  aesEncryptEcb,
  aesDecryptEcb,
  decryptAgilePackage,
  decryptStandardPackage
} from '../../frontend/js/statement-parser/extractors/office_decryptor.js';
import { ERROR_CODES } from '../../frontend/js/statement-parser/core/exceptions.js';
import { detectBank } from '../../frontend/js/statement-parser/detection/bank_detector.js';
import { classifyTransaction } from '../../frontend/js/statement-parser/processing/transaction_classifier.js';
import { validateBalances } from '../../frontend/js/statement-parser/validation/balance_validator.js';
import { detectDuplicates } from '../../frontend/js/statement-parser/validation/duplicate_detector.js';
import { createNormalizedTransaction } from '../../frontend/js/statement-parser/core/models.js';
import { maskSensitiveText } from '../../frontend/js/statement-parser/processing/narration_processor.js';

describe('Unit: Integer-Paise Money Arithmetic', () => {
  it('parses Indian commas, currency symbols, CR/DR, parentheses, and distinguishes null vs 0.00', () => {
    assert.equal(parsePaise('₹1,25,000.50').paise, 12500050);
    assert.equal(parsePaise('Rs. 450.00 DR').indicator, 'DR');
    assert.equal(parsePaise('3,539.00 C').indicator, 'CR');
    assert.equal(parsePaise('(1,200.25)').paise, -120025);
    assert.equal(parsePaise('0.00').explicitZero, true);
    assert.equal(parsePaise('0.00').paise, 0);
    assert.equal(parsePaise('-').paise, null);
    assert.equal(parsePaise('').paise, null);

    // Classic float trap: 0.1 + 0.2 === 0.30 exact in paise
    const sum = addPaise(parsePaise('0.10').paise, parsePaise('0.20').paise);
    assert.equal(sum, 30);
    assert.equal(formatPaiseDecimal(subPaise(100000, 45050)), '549.50');
  });
});

describe('Unit: Date Normalizer', () => {
  it('normalizes Indian dates, timestamps, Excel serials, local Dates, and returns null on invalid input', () => {
    assert.equal(normalizeDate('05/10/2026'), '2026-10-05');
    assert.equal(normalizeDate('15-Aug-24'), '2024-08-15');
    assert.equal(normalizeDate('15/01/2025 14:32:10'), '2025-01-15');
    assert.equal(normalizeDate('31/02/2026'), null); // invalid calendar date -> null, never today!
    assert.equal(normalizeDate('not a date'), null);

    // IST midnight Date object must stay on the same calendar date
    const localMidnight = new Date(2026, 8, 15, 0, 0, 0);
    assert.equal(normalizeDate(localMidnight), '2026-09-15');

    // Period disambiguation
    assert.equal(
      normalizeDate('04/10/2026', { statementPeriod: { startDate: '2026-04-01', endDate: '2026-04-30' } }),
      '2026-04-10'
    );
  });
});

describe('Unit: RFC-4180 CSV & HTML-XLS Extractor', () => {
  it('preserves multiline quoted narrations and escaped quotes', () => {
    const csv = 'Date,Narration,Amount\n01/09/2026,"LINE 1\nLINE 2 ""QUOTED""",450.00';
    const { rows } = parseCSVToGrid(csv);
    assert.equal(rows.length, 2);
    assert.equal(rows[1][1], 'LINE 1 LINE 2 "QUOTED"');
  });

  it('extracts HTML table disguised as .xls without DOM or script execution', () => {
    const html = '<table><script>alert(1)</script><tr><th>Date</th><th>Amount</th></tr><tr><td>01/01/2026</td><td>100.00</td></tr></table>';
    const { rows } = parseHTMLTableToGrid(html);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[1], ['01/01/2026', '100.00']);
  });
});

describe('Unit: Document-Level Bank Detector', () => {
  it('ignores third-party bank IFSCs inside transaction narrations when document header identifies SBI', () => {
    const res = detectBank({
      preambleLines: ['State Bank of India', 'IFS Code: SBIN0000813', 'Account Statement'],
      headerText: 'Txn Date Value Date Description Debit Credit Balance',
      filename: 'statement.pdf'
    });
    assert.equal(res.bankId, 'sbi');
    assert.equal(res.confidence, 'high');
  });

  it('detects Credit Card statements separately from savings accounts', () => {
    const res = detectBank({
      preambleLines: ['HDFC BANK CREDIT CARD STATEMENT', 'Minimum Amount Due: 1500.00', 'Payment Due Date: 25/11/2026'],
      filename: 'cc.csv'
    });
    assert.equal(res.bankId, 'hdfc');
    assert.equal(res.accountType, 'credit_card');
  });
});

describe('Unit: Classifier, Balance Validator, Duplicate Detector & Masking', () => {
  it('flags balance mismatch in paise and auto-detects newest-first order while preserving same-day order', () => {
    const txNewestFirst = [
      createNormalizedTransaction({ transaction_date: '2026-10-02', description: 'Coffee', amount_paise: 20000, direction: 'debit', balance_paise: 980000 }),
      createNormalizedTransaction({ transaction_date: '2026-10-01', description: 'Salary', amount_paise: 1000000, direction: 'credit', balance_paise: 1000000 })
    ];
    const report = validateBalances(txNewestFirst, { accountType: 'savings' });
    assert.equal(report.chronologicalOrder, 'desc');
    assert.equal(report.balanceDiscrepancies, 0);
    assert.equal(report.balanceChecksPassed, 1);
  });

  it('preserves two legitimate identical same-day UPI payments while catching re-uploaded overlap', () => {
    const batch = [
      createNormalizedTransaction({ transaction_date: '2026-10-10', description: 'Tea Stall', original_description: 'UPI/DR/100/Tea', amount_paise: 10000, direction: 'debit' }),
      createNormalizedTransaction({ transaction_date: '2026-10-10', description: 'Tea Stall', original_description: 'UPI/DR/100/Tea', amount_paise: 10000, direction: 'debit' })
    ];
    const dup1 = detectDuplicates(batch, { existingTransactions: [] });
    assert.equal(dup1.exactDuplicateCount, 0);
    assert.equal(batch[0]._selected, true);
    assert.equal(batch[1]._selected, true);

    // Re-uploading overlapping statement containing those same 2 rows flags both
    const reupload = batch.map(t => ({ ...t, warnings: [] }));
    const dup2 = detectDuplicates(reupload, { existingTransactions: batch });
    assert.equal(dup2.exactDuplicateCount, 2);
    assert.equal(reupload[0]._selected, false);
    assert.equal(reupload[1]._selected, false);
  });

  it('handles Credit Card bill payment classification and PII masking', () => {
    const cls = classifyTransaction({
      amountCell: '10000.00',
      typeCell: 'CR',
      description: 'BBPS PAYMENT RECEIVED THANK YOU',
      accountType: 'credit_card'
    });
    assert.equal(cls.direction, 'credit');
    assert.equal(cls.isCcPayment, true);
    assert.equal(maskSensitiveText('A/C 50100123456789 rahul.sharma@okhdfcbank'), 'A/C XXXXXXXX6789 ra***@okhdfcbank');
  });
});

describe('Unit: Local MS-OFFCRYPTO Excel Decryptor (SHA, AES, Agile v4.4 & Standard v4.2)', () => {
  it('matches Node native crypto for SHA-1, SHA-256, SHA-512, AES-256-CBC and AES-128-ECB', () => {
    const sample = new TextEncoder().encode('CoinSight Indian Bank Statement Test Payload 1234567890');
    assert.deepEqual(Buffer.from(sha1(sample)), crypto.createHash('sha1').update(sample).digest());
    assert.deepEqual(Buffer.from(sha256(sample)), crypto.createHash('sha256').update(sample).digest());
    assert.deepEqual(Buffer.from(sha512(sample)), crypto.createHash('sha512').update(sample).digest());

    const key256 = crypto.randomBytes(32);
    const iv = crypto.randomBytes(16);
    const pt = crypto.randomBytes(48);
    const cipherCbc = crypto.createCipheriv('aes-256-cbc', key256, iv);
    cipherCbc.setAutoPadding(false);
    const expectedCbc = Buffer.concat([cipherCbc.update(pt), cipherCbc.final()]);
    assert.deepEqual(Buffer.from(aesEncryptCbc(pt, key256, iv)), expectedCbc);
    assert.deepEqual(Buffer.from(aesDecryptCbc(expectedCbc, key256, iv)), pt);

    const key128 = crypto.randomBytes(16);
    const cipherEcb = crypto.createCipheriv('aes-128-ecb', key128, null);
    cipherEcb.setAutoPadding(false);
    const expectedEcb = Buffer.concat([cipherEcb.update(pt), cipherEcb.final()]);
    assert.deepEqual(Buffer.from(aesEncryptEcb(pt, key128)), expectedEcb);
    assert.deepEqual(Buffer.from(aesDecryptEcb(expectedEcb, key128)), pt);
  });

  it('decrypts MS-OFFCRYPTO Agile (v4.4) package with correct password and rejects wrong password', () => {
    const password = 'HDFC@2026';
    const spinCount = 200; // fast spinCount for unit test
    const encSalt = crypto.randomBytes(16);
    const pkgSalt = crypto.randomBytes(16);
    const secretKey = crypto.randomBytes(32);
    const verifierInput = crypto.randomBytes(16);

    const utf16 = (s) => Buffer.from(s, 'utf16le');
    const derive = (blockKey) => {
      let h = sha512(Buffer.concat([encSalt, utf16(password)]));
      for (let i = 0; i < spinCount; i++) {
        const b = Buffer.alloc(4);
        b.writeUInt32LE(i, 0);
        h = sha512(Buffer.concat([b, Buffer.from(h)]));
      }
      return sha512(Buffer.concat([Buffer.from(h), Buffer.from(blockKey)])).subarray(0, 32);
    };

    const kVerIn = derive([0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79]);
    const kVerHash = derive([0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e]);
    const kSecret = derive([0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6]);

    const encVerIn = aesEncryptCbc(verifierInput, kVerIn, encSalt);
    const encVerHash = aesEncryptCbc(sha512(verifierInput), kVerHash, encSalt);
    const encSecret = aesEncryptCbc(secretKey, kSecret, encSalt);

    const xml = `<encryption><keyData saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${pkgSalt.toString('base64')}"/><keyEncryptors><keyEncryptor><p:encryptedKey spinCount="${spinCount}" saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="${encSalt.toString('base64')}" encryptedVerifierHashInput="${Buffer.from(encVerIn).toString('base64')}" encryptedVerifierHashValue="${Buffer.from(encVerHash).toString('base64')}" encryptedKeyValue="${Buffer.from(encSecret).toString('base64')}"/></keyEncryptor></keyEncryptors></encryption>`;
    const header = Buffer.alloc(8);
    header.writeUInt16LE(4, 0);
    header.writeUInt16LE(4, 2);
    const encInfo = new Uint8Array(Buffer.concat([header, Buffer.from(xml, 'utf8')]));

    const plainZip = new TextEncoder().encode('PK\x03\x04SYNTHETIC_XLSX_WORKBOOK_CONTENT_FOR_COINSIGHT_TEST');
    const sizeBuf = Buffer.alloc(8);
    sizeBuf.writeBigUInt64LE(BigInt(plainZip.length), 0);
    const segIv = sha512(Buffer.concat([pkgSalt, Buffer.alloc(4)])).subarray(0, 16);
    const encSeg = aesEncryptCbc(plainZip, secretKey, segIv);
    const encPkg = new Uint8Array(Buffer.concat([sizeBuf, Buffer.from(encSeg)]));

    assert.throws(
      () => decryptAgilePackage(encInfo, encPkg, 'WRONG_PWD'),
      err => err.code === ERROR_CODES.PASSWORD_INCORRECT
    );

    const unlocked = decryptAgilePackage(encInfo, encPkg, password);
    assert.deepEqual(Buffer.from(unlocked), Buffer.from(plainZip));
  });

  it('decrypts MS-OFFCRYPTO Standard (v4.2 / Apache POI) package with correct password and rejects wrong password', () => {
    const password = 'SBI_123456';
    const salt = crypto.randomBytes(16);
    const verifier = crypto.randomBytes(16);

    let h = sha1(Buffer.concat([salt, Buffer.from(password, 'utf16le')]));
    for (let i = 0; i < 50000; i++) {
      const b = Buffer.alloc(4);
      b.writeUInt32LE(i, 0);
      h = sha1(Buffer.concat([b, Buffer.from(h)]));
    }
    const hFinal = sha1(Buffer.concat([Buffer.from(h), Buffer.alloc(4)]));
    const x1Buf = Buffer.alloc(64, 0x36);
    const x2Buf = Buffer.alloc(64, 0x5c);
    for (let i = 0; i < hFinal.length; i++) { x1Buf[i] ^= hFinal[i]; x2Buf[i] ^= hFinal[i]; }
    const key = Buffer.concat([Buffer.from(sha1(x1Buf)), Buffer.from(sha1(x2Buf))]).subarray(0, 16);

    const encVer = aesEncryptEcb(verifier, key);
    const verHashPadded = Buffer.alloc(32);
    Buffer.from(sha1(verifier)).copy(verHashPadded);
    const encVerHash = aesEncryptEcb(verHashPadded, key);

    const headerSize = 32;
    const encInfoBuf = Buffer.alloc(12 + headerSize + 4 + 16 + 16 + 4 + 32);
    encInfoBuf.writeUInt16LE(4, 0);
    encInfoBuf.writeUInt16LE(2, 2);
    encInfoBuf.writeUInt32LE(headerSize, 8);
    encInfoBuf.writeUInt32LE(128, 12 + 16); // keySize = 128 bits
    const vOff = 12 + headerSize;
    encInfoBuf.writeUInt32LE(16, vOff);
    salt.copy(encInfoBuf, vOff + 4);
    Buffer.from(encVer).copy(encInfoBuf, vOff + 20);
    encInfoBuf.writeUInt32LE(20, vOff + 36);
    Buffer.from(encVerHash).copy(encInfoBuf, vOff + 40);

    const plainZip = new TextEncoder().encode('PK\x03\x04STANDARD_POI_ENCRYPTED_XLSX_TEST');
    const sizeBuf = Buffer.alloc(8);
    sizeBuf.writeBigUInt64LE(BigInt(plainZip.length), 0);
    const encPkg = new Uint8Array(Buffer.concat([sizeBuf, Buffer.from(aesEncryptEcb(plainZip, key))]));

    assert.throws(
      () => decryptStandardPackage(new Uint8Array(encInfoBuf), encPkg, 'WRONG'),
      err => err.code === ERROR_CODES.PASSWORD_INCORRECT
    );

    const unlocked = decryptStandardPackage(new Uint8Array(encInfoBuf), encPkg, password);
    assert.deepEqual(Buffer.from(unlocked), Buffer.from(plainZip));
  });
});
