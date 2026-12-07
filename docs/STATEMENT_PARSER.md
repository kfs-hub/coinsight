# CoinSight — Indian Bank Statement Parsing Engine (`v2.0.0`)

## 1. Overview & Processing Pipeline

CoinSight parses Indian bank and UPI wallet statements **100% locally in the browser** (zero server upload of raw PDFs or passwords, zero paid external AI APIs, zero build step on Vercel).

The same ES Module engine under `frontend/js/statement-parser/` runs identically in:
- **Browser** (lazy-loaded on Upload click via `frontend/js/app.js`, preserving `window.StatementParser`)
- **Node.js** (automated test suite & local developer CLI `scripts/parse-statement.mjs`)

### Pipeline Stages
1. **Document Validation (`detection/document_detector.js`)**: Magic-byte verification (`%PDF-`, ZIP/XLSX, OLE2/XLS, HTML-disguised `.xls`, UTF-8/UTF-16 CSV/TSV), 20 MB size cap, executable rejection, SHA-256 content hashing.
2. **Extraction (`extractors/`)**:
   - `csv_extractor.js`: RFC-4180 streaming CSV tokenizer (multiline quoted fields, escaped quotes, auto-detected delimiter) + script-stripped HTML `<table>` extractor.
   - `excel_extractor.js`: Multi-sheet SheetJS extractor with local-timezone-safe `Date` conversion (prevents IST `-1 day` shift) and HTML/TSV fallback.
   - `pdf_text_extractor.js`: PDF.js decryption (`PASSWORD_REQUIRED` vs `PASSWORD_INCORRECT`), 100-page safety cap, token bounding-box extraction, scanned PDF detection (`< 40 chars/page`).
   - `coordinate_extractor.js` & `table_extractor.js`: Adaptive font-height Y-clustering + stacked 2-line header merging + horizontal X-band column bucketing.
   - `ocr_extractor.js`: Lazy-loaded client-side WASM `tesseract.js` OCR (opt-in only for scanned PDFs; preserves bounding boxes and flags low-confidence monetary tokens).
3. **Document-Level Bank & Account Detection (`detection/bank_detector.js`)**: Scores official domains, account IFSC prefixes, document titles, and PDF metadata strictly from the pre-table preamble/headers—never from transaction narrations. Separately classifies `credit_card`, `wallet`, `current`, and `savings`.
4. **Row Reconstruction & Normalization (`processing/`)**: Joins multi-line narrations, wrapped 2-line dates (`05 Jan` + `2025`), leading `S.No.` columns, bottom-aligned amounts, and cross-page continuations while filtering repeated headers/footers. All monetary arithmetic uses exact integer **paise** (`core/money.js`).
5. **Validation & Deduplication (`validation/`)**: Chronological order detection (`asc`/`desc` preserving same-day order), running balance validation (`prev + credit - debit === curr`), opening/closing reconciliation, SHA-256 + multi-field duplicate detection (preserving legitimate identical same-day payments), and transparent qualitative confidence labels.
6. **Review, Confirmation & Rollback (`statement-upload.js`, `database/statement_imports_migration.sql`)**: Manual column mapper, Credit Card repayment auto-exclusion, bulk category edit, explicit confirmation summary, and atomic per-import rollback (`rollback_statement_import`).

---

## 2. Bank Compatibility Matrix

> **Honest Support Classification:** Only banks with passing ground-truth fixture tests in `tests/statement-parser/banks.test.mjs` are marked **Verified**.

| Bank / Provider | Support Tier | Layouts / Notes | PDF | CSV | Excel | Encrypted | Scanned OCR | Balance Check |
|---|---|---|---|---|---|---|---|---|
| **HDFC Bank** | **Verified** (Synthetic) | NetBanking PDF, Email PDF, Multiline CSV, CC Guard | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **ICICI Bank** | **Verified** (Synthetic) | Leading `S No.` PDF, Detailed PDF, `0.00` placeholders | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **State Bank of India (SBI)** | **Verified** (Synthetic) | Wrapped 2-line date PDF, HTML-disguised `.xls`, TSV | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **Canara Bank** | **Verified** (Synthetic) | e-Statement PDF (Branch col + Opening Bal), CSV | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **Axis Bank** | **Verified** (Synthetic) | `DR/CR` single-amount & dual-column layouts | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **Kotak Mahindra Bank** | **Verified** (Synthetic) | `Dr / Cr` indicator & dual-column layouts | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **PhonePe Statement** | **Verified** (Synthetic) | Whole-number amounts without `.00`, `DEBIT`/`CREDIT` | Yes | Yes | — | Yes | Opt-in WASM | N/A (Wallet) |
| **Bank of Baroda (BoB)** | Experimental | Standard tabular/coordinate adapter | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **Punjab National Bank (PNB)** | Experimental | Standard tabular/coordinate adapter | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **Federal Bank / Scapia / Fi / Jupiter** | Experimental | Co-branded & Federal e-statement layouts | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **IDFC FIRST Bank** | Experimental | Standard e-statement layout | Yes | Yes | Yes | Yes | Opt-in WASM | Yes |
| **Paytm Statement** | Experimental | UPI / Passbook exports | Yes | Yes | Yes | Yes | Opt-in WASM | Partial |
| **Union Bank, Indian Bank, IndusInd, YES, Google Pay, IOB, BoI, CBI, UCO, Karnataka, SIB, KVB, TMB, Bandhan, RBL, AU/Equitas/Ujjivan SFB** | Generic Only | Recognized by detector; parsed via Generic Coordinate Engine + Manual Column Mapper | Yes | Yes | Yes | Yes | Opt-in WASM | When Bal Col Present |

---

## 3. Developer CLI Usage

```bash
# Parse and validate a CSV/Excel/PDF statement
node scripts/parse-statement.mjs frontend/assets/sample-statement.csv --validate

# Force a bank adapter and inspect masked coordinate/column diagnostics
node scripts/parse-statement.mjs path/to/statement.pdf --bank hdfc --debug --validate

# Output full normalized JSON
node scripts/parse-statement.mjs path/to/statement.csv --output json
```

> **Security:** Passwords are never accepted as CLI flags. When an encrypted file is passed on an interactive terminal, the CLI prompts securely with masked input.

---

## 4. How to Add a New Bank Adapter

1. **Register the bank** in `frontend/js/statement-parser/core/registry.js` (`id`, `name`, `aliases`, `ifscPrefixes`, `domains`, `layouts`, `supportTier: 'experimental'`).
2. **Add header signatures** in `frontend/js/statement-parser/detection/detection_signatures.js`.
3. **Create an adapter** under `frontend/js/statement-parser/parsers/<bank_id>/index.js` extending `BaseBankParser` (override `preprocessBlock` or `shouldSkipTabularRow` for bank-specific quirks).
4. **Register the factory** in `ADAPTER_FACTORIES` inside `frontend/js/statement-parser/core/engine.js`.
5. **Add synthetic ground-truth fixtures** in `tests/statement-parser/fixtures/` and assertions in `tests/statement-parser/banks.test.mjs`.
6. **Run `npm test`** and promote `supportTier` to `'verified'` only after fixture tests pass.

---

## 5. Deployment & Privacy Notes

- **Vercel Compatibility:** Static ES modules under `frontend/js/statement-parser/` require zero build step and zero serverless execution for parsing.
- **Database:** Apply `database/statement_imports_migration.sql` to Supabase PostgreSQL (already applied to project `czdnalkrtvuvvevvtdds`). Strict RLS (`(select auth.uid()) = user_id`) enforces user isolation on `bank_accounts`, `statement_imports`, and `transactions`.
- **Privacy Guarantee:** Never commit real bank statements to git. Passwords, full account numbers, raw UPI handles, and raw document text are never stored in Supabase or logged in diagnostics.
