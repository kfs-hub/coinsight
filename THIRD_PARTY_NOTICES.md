# Third-Party Notices & Attributions

CoinSight's Bank Statement Parsing Engine uses or was informed by the following open-source libraries and projects. No proprietary or unlicensed code has been copied.

## Runtime Libraries (Browser Client-Side)

### 1. PDF.js (`pdf.js`)
- **License:** Apache License 2.0
- **Usage:** Native digital PDF text extraction, bounding-box coordinate retrieval (`transform` matrix), encrypted PDF decryption (`password` option), and canvas rendering for local OCR.
- **Source:** https://github.com/mozilla/pdf.js

### 2. SheetJS Community Edition (`xlsx`)
- **License:** Apache License 2.0
- **Usage:** Parsing `.xlsx` and `.xls` spreadsheet bank statements locally in the browser.
- **Source:** https://git.sheetjs.com/sheetjs/sheetjs

### 3. Tesseract.js (`tesseract.js`)
- **License:** Apache License 2.0
- **Usage:** Lazy-loaded WebAssembly OCR fallback triggered exclusively when a user uploads a scanned/image-only PDF without a usable text layer and opts in to local OCR.
- **Source:** https://github.com/naptha/tesseract.js

## Researched Open-Source References

- **`cajyotsana/bank-statement-pdf-to-excel-tally`** (MIT License — https://github.com/cajyotsana/bank-statement-pdf-to-excel-tally):
  Evaluated during Phase 2 research. Architectural concepts (document-level IFSC/header bank routing, word-coordinate column bucketing, and scanned-PDF OCR routing) informed the clean-room JavaScript design. No Python code was copied.
- **`Club-Asymmetric/Bank-Statement-Parser`** (No explicit open-source LICENSE file at inspection time):
  Evaluated for layout awareness only; no code reused or copied.
- **`iharshlalakiya/statementparser`** & **`iambalaji-k/bankstatementparser`**:
  Not reused (unclear license / inaccessible repository).
