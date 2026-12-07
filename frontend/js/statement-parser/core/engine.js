/**
 * CoinSight — Modular Statement Parsing Engine Orchestrator
 *
 * Executes the 20-stage pipeline:
 * 1. Validate document & compute SHA-256 hash
 * 2. Extract structured grid (CSV/Excel/HTML-xls) or PDF token coordinates (+ optional WASM OCR)
 * 3. Identify bank & statement layout strictly from document-level preamble/metadata
 * 4. Select bank adapter (+ compare against generic fallback if warnings/empty)
 * 5. Reconstruct multi-line & cross-page transactions
 * 6. Normalize dates, exact paise amounts, narrations, payment methods & categories
 * 7. Validate running balances, opening/closing reconciliation & schema completeness
 * 8. Detect duplicates & evaluate transparent statement/row confidence
 */

import { PARSER_VERSION } from './config.js';
import { ERROR_CODES, ParserError } from './exceptions.js';
import { getBankById } from './registry.js';
import { validateAndDetectDocument } from '../detection/document_detector.js';
import { detectBank } from '../detection/bank_detector.js';
import { detectLayout } from '../detection/layout_detector.js';
import { decodeTextBuffer, parseCSVToGrid } from '../extractors/csv_extractor.js';
import { extractExcelGrids } from '../extractors/excel_extractor.js';
import { extractPdfPages } from '../extractors/pdf_text_extractor.js';
import { extractPdfTableData } from '../extractors/table_extractor.js';
import { runPdfOcr } from '../extractors/ocr_extractor.js';
import { extractStatementMetadata } from '../processing/metadata_extractor.js';
import { maskSensitiveText } from '../processing/narration_processor.js';
import { validateBalances } from '../validation/balance_validator.js';
import { validateTransactionsSchema } from '../validation/schema_validator.js';
import { detectDuplicates } from '../validation/duplicate_detector.js';
import { evaluateConfidence } from '../validation/confidence_evaluator.js';

import { HdfcBankParser } from '../parsers/hdfc/index.js';
import { IciciBankParser } from '../parsers/icici/index.js';
import { SbiBankParser } from '../parsers/sbi/index.js';
import { CanaraBankParser } from '../parsers/canara/index.js';
import { AxisBankParser } from '../parsers/axis/index.js';
import { KotakBankParser } from '../parsers/kotak/index.js';
import { BobBankParser } from '../parsers/bob/index.js';
import { PnbBankParser } from '../parsers/pnb/index.js';
import { FederalBankParser } from '../parsers/federal/index.js';
import { IdfcBankParser } from '../parsers/idfc/index.js';
import { WalletStatementParser } from '../parsers/wallets/index.js';
import { GenericStatementParser } from '../parsers/generic/index.js';

const ADAPTER_FACTORIES = {
  hdfc: () => new HdfcBankParser(),
  icici: () => new IciciBankParser(),
  sbi: () => new SbiBankParser(),
  canara: () => new CanaraBankParser(),
  axis: () => new AxisBankParser(),
  kotak: () => new KotakBankParser(),
  bob: () => new BobBankParser(),
  pnb: () => new PnbBankParser(),
  federal: () => new FederalBankParser(),
  idfc: () => new IdfcBankParser(),
  phonepe: () => new WalletStatementParser('phonepe', 'PhonePe Statement'),
  paytm: () => new WalletStatementParser('paytm', 'Paytm Statement'),
  gpay: () => new WalletStatementParser('gpay', 'Google Pay Statement')
};

export function selectParserAdapter(bankId) {
  const factory = ADAPTER_FACTORIES[bankId];
  if (factory) return factory();
  const reg = getBankById(bankId);
  return new GenericStatementParser(reg.id, reg.name);
}

function stage(cb, key, label) {
  if (typeof cb === 'function') cb(key, label);
}

function scoreParseCandidate(transactions, metadata) {
  if (!transactions || transactions.length === 0) return -1;
  const bal = validateBalances([...transactions], metadata);
  let score = transactions.length;
  score += bal.balanceChecksPassed * 10;
  score -= bal.balanceDiscrepancies * 15;
  if (bal.openingClosingReconciled === true) score += 50;
  return score;
}

/**
 * Main statement parsing entry point (works in Browser and Node.js).
 */
export async function parseStatementEngine(input, options = {}) {
  const startTime = Date.now();
  const {
    filename = '',
    password = '',
    forcedBankId = null,
    manualMapping = null,
    runOcr = false,
    existingTransactions = [],
    existingImports = [],
    onStage = null,
    xlsxLib = null,
    pdfjsLib = null,
    // Optional pre-extracted pages for Node.js coordinate fixture tests
    syntheticPdfPages = null,
    syntheticPdfMetadata = null
  } = options;

  let doc;
  let pdfHandle = null;
  let isOcr = false;
  let pdfTableData = null;
  let grid = null;
  let pdfMetadata = syntheticPdfMetadata || null;
  let pageCount = 1;

  stage(onStage, 'reading', 'Reading and validating document…');

  if (syntheticPdfPages) {
    doc = {
      filename: filename || 'synthetic.pdf',
      format: 'pdf',
      ext: 'pdf',
      size: 1024,
      fileHash: `synthetic_${filename || 'pdf'}`
    };
    pageCount = syntheticPdfPages.length;
    pdfTableData = extractPdfTableData(syntheticPdfPages);
  } else {
    doc = await validateAndDetectDocument(input, filename);

    if (doc.format === 'csv') {
      const text = decodeTextBuffer(doc.bytes);
      grid = parseCSVToGrid(text);
    } else if (doc.format === 'xlsx' || doc.format === 'xls' || doc.format === 'html_table') {
      grid = extractExcelGrids(doc.bytes, { password, format: doc.format, xlsxLib });
    } else if (doc.format === 'pdf') {
      const extracted = await extractPdfPages(doc.bytes, { password, pdfjsLib });
      pdfHandle = extracted.pdf;
      pdfMetadata = extracted.pdfMetadata;
      pageCount = extracted.pageCount;

      if (extracted.isScannedPdf) {
        if (!runOcr) {
          throw new ParserError(
            ERROR_CODES.SCANNED_PDF_DETECTED,
            'This PDF appears to be a scanned image with no selectable text layer.',
            {
              recoverable: true,
              suggestedAction: 'Run local browser OCR or upload a digital PDF / CSV export from your bank.',
              details: { pageCount: extracted.pageCount, totalChars: extracted.totalChars }
            }
          );
        }
        stage(onStage, 'ocr', 'Running local browser OCR on scanned PDF…');
        const ocrPages = await runPdfOcr(pdfHandle, {
          onProgress: msg => stage(onStage, 'ocr', msg)
        });
        isOcr = true;
        pdfTableData = extractPdfTableData(ocrPages);
      } else {
        pdfTableData = extractPdfTableData(extracted.pages);
      }
    }
  }

  stage(onStage, 'detecting', 'Identifying bank and statement layout…');

  let preambleLines = [];
  let headerText = '';
  let rawPreview = [];

  if (grid) {
    const rows = grid.rows || [];
    rawPreview = rows.slice(0, 8);
    // Use pre-header rows for bank detection if header is detected later
    preambleLines = rows.slice(0, 25).map(r => r.join(' '));
    headerText = rows.slice(0, 25).map(r => r.join(' ')).join(' ');
  } else if (pdfTableData) {
    preambleLines = pdfTableData.preambleLines || [];
    headerText = pdfTableData.headerInfo?.headerText || '';
  }

  const bankDetection = detectBank({
    preambleLines,
    headerText,
    filename: doc.filename,
    pdfMetadata,
    forcedBankId
  });

  const layout = detectLayout({
    bankId: bankDetection.bankId,
    format: doc.format,
    headerText,
    accountType: bankDetection.accountType
  });

  stage(onStage, 'extracting', `Extracting transactions (${bankDetection.bankName})…`);

  const adapter = selectParserAdapter(bankDetection.bankId);
  const initialMetadata = extractStatementMetadata({
    preambleLines,
    accountType: bankDetection.accountType
  });

  const ctx = {
    accountType: bankDetection.accountType,
    statementPeriod: initialMetadata.statementPeriod,
    openingBalancePaise: initialMetadata.reportedOpeningBalancePaise,
    manualMapping
  };

  let parseOutput;
  let extractionStrategy;

  if (grid) {
    parseOutput = adapter.parseTabular(grid, ctx);
    extractionStrategy = manualMapping ? 'manual_column_mapping' : `tabular_${parseOutput.mappingSource || 'header'}`;

    // If bank adapter missed columns or returned 0 rows, try generic parser comparison
    if (parseOutput.transactions.length === 0 && adapter.bankId !== 'generic') {
      const genericOut = new GenericStatementParser().parseTabular(grid, ctx);
      if (genericOut.transactions.length > 0) {
        parseOutput = genericOut;
        extractionStrategy = `generic_tabular_${genericOut.mappingSource || 'header'}`;
      }
    }

    // Refine bank detection using strict pre-header lines only
    if (parseOutput.preambleLines && parseOutput.preambleLines.length > 0 && !forcedBankId) {
      const refined = detectBank({
        preambleLines: parseOutput.preambleLines,
        headerText: parseOutput.headerIdx >= 0 ? (grid.rows[parseOutput.headerIdx] || []).join(' ') : '',
        filename: doc.filename,
        forcedBankId
      });
      if (refined.score >= bankDetection.score) {
        Object.assign(bankDetection, refined);
      }
    }
  } else if (pdfTableData) {
    parseOutput = adapter.parsePdf(pdfTableData, ctx);
    extractionStrategy = parseOutput.strategy;

    // Strategy comparison: if table bands produced weak results, test headerless line fallback
    if (pdfTableData.hasTableStructure && parseOutput.transactions.length === 0) {
      const fallbackOut = adapter.parsePdf({ ...pdfTableData, hasTableStructure: false }, ctx);
      if (scoreParseCandidate(fallbackOut.transactions, initialMetadata) > scoreParseCandidate(parseOutput.transactions, initialMetadata)) {
        parseOutput = fallbackOut;
        extractionStrategy = 'visual_line_fallback';
      }
    }
  }

  const transactions = parseOutput?.transactions || [];
  const footerLines = parseOutput?.footerLines || [];

  // Re-extract metadata combining preamble + statement footer totals
  const metadata = extractStatementMetadata({
    preambleLines: parseOutput?.preambleLines || preambleLines,
    footerLines,
    accountType: bankDetection.accountType
  });

  // Derive statement period from parsed transactions if header didn't explicitly state it
  if ((!metadata.statementPeriod.startDate || !metadata.statementPeriod.endDate) && transactions.length > 0) {
    const dates = transactions.map(t => t.transaction_date).filter(Boolean).sort();
    if (dates.length > 0) {
      metadata.statementPeriod = {
        startDate: dates[0],
        endDate: dates[dates.length - 1]
      };
    }
  }

  stage(onStage, 'validating', 'Validating balances, duplicates, and categories…');

  const balanceValidation = validateBalances(transactions, metadata);
  const schemaValidation = validateTransactionsSchema(transactions, metadata);
  const duplicateSummary = detectDuplicates(transactions, {
    fileHash: doc.fileHash,
    existingImports,
    existingTransactions
  });

  const bankInfo = getBankById(bankDetection.bankId);
  const confidence = evaluateConfidence({
    transactions,
    bankDetection,
    balanceValidation,
    schemaValidation,
    duplicateSummary,
    isOcr,
    adapterTier: bankInfo.supportTier
  });

  const durationMs = Date.now() - startTime;

  // Mask any sensitive strings before assembling diagnostics
  const diagnostics = {
    parserName: adapter.constructor.name,
    parserVersion: PARSER_VERSION,
    extractionStrategy,
    layout,
    pageCount,
    isOcr,
    durationMs,
    needsManualMapping: Boolean(grid && transactions.length === 0),
    headerSample: pdfTableData?.headerInfo?.headerText ? maskSensitiveText(pdfTableData.headerInfo.headerText) : null,
    columnBands: pdfTableData?.headerInfo?.bands?.map(b => ({ role: b.role, xMin: Math.round(b.xMin), xMax: Math.round(b.xMax) })) || null,
    evidence: bankDetection.evidence
  };

  return {
    transactions,
    bank: {
      code: bankDetection.bankId,
      name: bankDetection.bankName,
      supportTier: bankInfo.supportTier,
      confidence: bankDetection.confidence,
      accountType: bankDetection.accountType,
      alternatives: bankDetection.alternatives,
      evidence: bankDetection.evidence
    },
    layout,
    metadata,
    validation: {
      ...balanceValidation,
      ...schemaValidation
    },
    duplicates: duplicateSummary,
    confidence,
    diagnostics,
    rawPreview,
    fileHash: doc.fileHash,
    filename: doc.filename
  };
}
