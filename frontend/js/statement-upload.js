/**
 * Coinsight — Bank Statement Upload, Validation, Confirmation & Import History Module
 */

(function () {
  'use strict';

  // State
  let parsedRows = [];
  let parseResult = null;
  let detectedBankInfo = null;
  let currentFile = null;
  let uploadModalEl = null;
  let currentSearchQuery = '';
  let currentFilterTab = 'all'; // 'all' | 'income' | 'expense' | 'warnings' | 'duplicates' | 'selected'
  let activeModalTab = 'upload'; // 'upload' | 'history'
  let pendingRawPreview = [];

  const STAGE_ORDER = [
    { key: 'reading', label: 'Reading & validating document' },
    { key: 'detecting', label: 'Identifying bank & layout' },
    { key: 'extracting', label: 'Extracting & reconstructing rows' },
    { key: 'validating', label: 'Validating balances, duplicates & categories' }
  ];

  function buildUploadModal() {
    if (document.getElementById('statementUploadModal')) {
      return document.getElementById('statementUploadModal');
    }

    const overlay = document.createElement('div');
    overlay.id = 'statementUploadModal';
    overlay.className = 'modal-overlay upload-modal-overlay';

    overlay.innerHTML = `
      <div class="modal-box upload-modal-box">
        <div class="modal-header">
          <h3 class="modal-title">
            ${typeof getSvgIcon === 'function' ? getSvgIcon('upload-cloud', '', { width: 22, height: 22 }) : ''}
            Bank Statement Engine
          </h3>
          <div class="upload-header-tabs" role="tablist">
            <button type="button" class="upload-header-tab active" data-modal-tab="upload">Upload Statement</button>
            <button type="button" class="upload-header-tab" data-modal-tab="history">Import History</button>
          </div>
          <button type="button" class="modal-close" id="uploadModalClose" aria-label="Close upload modal">
            ${typeof getSvgIcon === 'function' ? getSvgIcon('x', '', { width: 20, height: 20 }) : '&times;'}
          </button>
        </div>

        <!-- Step 1: Upload Area -->
        <div class="modal-body upload-step" id="uploadStep1">
          <div id="uploadStep1Alert" class="upload-banner-warn" style="display: none;">
            <span id="uploadStep1AlertMsg"></span>
            <button type="button" id="uploadStep1AlertClose" aria-label="Dismiss alert" style="background:none;border:none;color:inherit;cursor:pointer;font-size:1rem;line-height:1;padding:0 0.2rem;">&times;</button>
          </div>
          <div class="upload-dropzone" id="uploadDropzone">
            <div class="upload-dropzone-icon">
              ${typeof getSvgIcon === 'function' ? getSvgIcon('upload-cloud', '', { width: 48, height: 48 }) : ''}
            </div>
            <h4 class="upload-dropzone-title">Drop your bank statement here</h4>
            <p class="upload-dropzone-subtitle">or click to browse files from your device (max 20 MB, up to 100 pages)</p>
            <button type="button" class="btn btn-primary btn-sm upload-browse-btn" id="uploadBrowseBtn">
              ${typeof getSvgIcon === 'function' ? getSvgIcon('file-text', '', { width: 15, height: 15 }) : ''}
              Choose File (PDF, CSV, Excel)
            </button>
            <div class="upload-formats">
              <span class="upload-format-badge">CSV / TSV</span>
              <span class="upload-format-badge">Excel (.xlsx, .xls)</span>
              <span class="upload-format-badge">PDF e-Statement</span>
            </div>
            <input type="file" id="statementFileInput" accept=".csv,.xlsx,.xls,.pdf,.txt,.tsv" hidden>
          </div>

          <div class="upload-supported-banks-bar">
            <span>Verified engines:</span>
            <span class="upload-bank-chip">HDFC</span>
            <span class="upload-bank-chip">ICICI</span>
            <span class="upload-bank-chip">SBI</span>
            <span class="upload-bank-chip">Canara</span>
            <span class="upload-bank-chip">Axis</span>
            <span class="upload-bank-chip">Kotak</span>
            <span class="upload-bank-chip">PhonePe</span>
            <span>+ 20 more Indian banks via Generic Coordinate Engine</span>
          </div>

          <div class="upload-sample-prompt">
            <span class="upload-sample-label">Want to test without a real statement?</span>
            <div class="upload-sample-actions">
              <button type="button" class="btn btn-secondary btn-sm upload-demo-btn" id="loadSampleDemoBtn">
                ${typeof getSvgIcon === 'function' ? getSvgIcon('lightning', '', { width: 14, height: 14 }) : ''}
                Load Demo Statement
              </button>
              <a href="assets/sample-statement.csv" download="sample-statement.csv" id="downloadSampleLink" class="upload-sample-link">
                Download Sample CSV
              </a>
            </div>
          </div>

          <div class="upload-info-bar">
            ${typeof getSvgIcon === 'function' ? getSvgIcon('shield', '', { width: 16, height: 16 }) : ''}
            <span>100% Local & Private: Statements and passwords are processed strictly in your browser and never stored or sent to external AI services.</span>
          </div>
        </div>

        <!-- Step 1.2: Password Protected Statement Prompt -->
        <div class="modal-body upload-step" id="uploadStepPassword" style="display: none;">
          <div class="upload-password-box">
            <div class="upload-password-icon">
              ${typeof getSvgIcon === 'function' ? getSvgIcon('lock', '', { width: 44, height: 44 }) : ''}
            </div>
            <h4 style="font-size: 1.15rem; font-weight: 700; color: #FFFFFF; margin: 0;">Statement is Password-Protected</h4>
            <p style="font-size: 0.85rem; color: var(--text-secondary); margin: 0;">
              Enter the password to decrypt locally. Passwords are never saved or logged.
            </p>
            <div id="statementPasswordError" class="upload-password-error" style="display: none;"></div>
            <div class="upload-password-hint">
              <strong>Common Indian Bank Password Formats:</strong><br>
              • <strong>SBI:</strong> 11-digit Account Number or DOB (DDMMYYYY) + last 5 digits of mobile<br>
              • <strong>HDFC:</strong> Customer ID or PAN Number (UPPERCASE)<br>
              • <strong>ICICI / Canara:</strong> First 4 letters of name + DOB (DDMM) or Customer ID
            </div>
            <div class="upload-password-input-group">
              <div class="upload-password-toggle-wrap">
                <input type="password" id="statementPasswordInput" class="form-control" placeholder="Enter statement password" autocomplete="off">
                <button type="button" class="upload-password-toggle-btn" id="togglePasswordVisibilityBtn">Show</button>
              </div>
              <button type="button" class="btn btn-primary" id="statementUnlockBtn">
                ${typeof getSvgIcon === 'function' ? getSvgIcon('unlock', '', { width: 15, height: 15 }) : ''}
                Unlock & Parse
              </button>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="cancelPasswordBtn" style="margin-top: 0.5rem;">
              Cancel & Choose Another File
            </button>
          </div>
        </div>

        <!-- Step 1.4: Scanned PDF Detected (Local OCR Prompt) -->
        <div class="modal-body upload-step" id="uploadStepScanned" style="display: none;">
          <div class="upload-password-box">
            <div class="upload-password-icon">
              ${typeof getSvgIcon === 'function' ? getSvgIcon('alert-circle', '', { width: 44, height: 44 }) : ''}
            </div>
            <h4 style="font-size: 1.15rem; font-weight: 700; color: #FFFFFF; margin: 0;">Scanned Image PDF Detected</h4>
            <p style="font-size: 0.85rem; color: var(--text-secondary); margin: 0; max-width: 520px;">
              This PDF has no selectable text layer (it appears to be scanned images). For highest accuracy, download a digital e-Statement PDF or CSV from your bank portal — or run 100% local browser OCR below.
            </p>
            <div style="display: flex; gap: 0.65rem; flex-wrap: wrap; justify-content: center; margin-top: 0.75rem;">
              <button type="button" class="btn btn-primary" id="runLocalOcrBtn">Run Local OCR (Tesseract.js)</button>
              <button type="button" class="btn btn-secondary" id="scannedCancelBtn">Choose Another File</button>
            </div>
          </div>
        </div>

        <!-- Step 1.45: Manual Column Mapper (Unknown Tabular Layout) -->
        <div class="modal-body upload-step" id="uploadStepMapper" style="display: none;">
          <h4 style="margin: 0 0 0.35rem; color: #fff;">Map Statement Columns</h4>
          <p style="font-size: 0.82rem; color: var(--text-secondary); margin: 0 0 0.75rem;">
            Automatic header matching could not confirm your spreadsheet columns. Select the matching columns below using the preview rows.
          </p>
          <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.6rem; margin-bottom: 0.75rem;">
            <div><label class="form-label">Header Row Index (0-based)</label><input type="number" id="mapperHeaderRow" class="form-control form-control-sm" value="0" min="0"></div>
            <div><label class="form-label">Date Column *</label><select id="mapperColDate" class="form-control form-control-sm"></select></div>
            <div><label class="form-label">Description Column *</label><select id="mapperColDesc" class="form-control form-control-sm"></select></div>
            <div><label class="form-label">Debit / Withdrawal</label><select id="mapperColDebit" class="form-control form-control-sm"></select></div>
            <div><label class="form-label">Credit / Deposit</label><select id="mapperColCredit" class="form-control form-control-sm"></select></div>
            <div><label class="form-label">Single Amount</label><select id="mapperColAmount" class="form-control form-control-sm"></select></div>
            <div><label class="form-label">Dr/Cr Type</label><select id="mapperColType" class="form-control form-control-sm"></select></div>
            <div><label class="form-label">Balance</label><select id="mapperColBalance" class="form-control form-control-sm"></select></div>
          </div>
          <div class="upload-mapper-table-wrap" id="mapperPreviewWrap"></div>
          <div style="display: flex; justify-content: flex-end; gap: 0.6rem;">
            <button type="button" class="btn btn-secondary btn-sm" id="mapperCancelBtn">Cancel</button>
            <button type="button" class="btn btn-primary btn-sm" id="mapperApplyBtn">Parse with Column Mapping</button>
          </div>
        </div>

        <!-- Step 1.5: Loading State with Real Processing Stages -->
        <div class="modal-body upload-step" id="uploadStepLoading" style="display: none;">
          <div class="upload-loading-state">
            <div class="upload-loading-spinner">
              ${typeof getSvgIcon === 'function' ? getSvgIcon('spinner', 'icon-spin', { width: 32, height: 32 }) : '<svg class="icon-spin" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"></path></svg>'}
            </div>
            <h4 id="uploadStageHeadline">Parsing your statement...</h4>
            <p class="upload-loading-filename" id="uploadLoadingFilename">processing file</p>
            <div class="upload-loading-bar" aria-hidden="true"><div class="upload-loading-bar-fill"></div></div>
            <div class="upload-stage-list" id="uploadStageList"></div>
          </div>
        </div>

        <!-- Step 2: Statement Summary & Review Section -->
        <div class="modal-body upload-step" id="uploadStep2" style="display: none;">
          <div id="uploadAccountBanner" class="upload-banner-info" style="display: none;"></div>
          <div id="uploadWarningBanner" class="upload-banner-warn" style="display: none;"></div>

          <!-- Review Header: Stats & Bank Meta -->
          <div class="upload-review-header">
            <div class="upload-review-stats">
              <div class="upload-stat">
                <span class="upload-stat-label">Transactions</span>
                <span class="upload-stat-value" id="reviewTotalCount">0</span>
              </div>
              <div class="upload-stat">
                <span class="upload-stat-label">Selected Credits</span>
                <span class="upload-stat-value income" id="reviewTotalIncome">₹0.00</span>
              </div>
              <div class="upload-stat">
                <span class="upload-stat-label">Selected Debits</span>
                <span class="upload-stat-value expense" id="reviewTotalExpenses">₹0.00</span>
              </div>
              <div class="upload-stat upload-stat-net">
                <span class="upload-stat-label">Net Impact</span>
                <span class="upload-stat-value" id="reviewTotalNet">₹0.00</span>
              </div>
            </div>

            <div class="upload-header-meta">
              <div id="reviewBankBadge" class="upload-bank-badge" style="display: none;">
                <span id="reviewBankName">Bank Statement</span>
              </div>
              <span id="reviewConfidencePill" class="upload-confidence-pill review">Review</span>
              <select id="reviewBankOverrideSelect" class="form-control form-control-sm" style="width: auto; max-width: 175px;" title="Override detected bank"></select>
              <button type="button" class="btn btn-secondary btn-sm" id="uploadBackBtn">
                <span class="upload-btn-text-full">New File</span>
                <span class="upload-btn-text-short">New</span>
              </button>
            </div>
          </div>

          <!-- Statement Reconciliation Summary -->
          <div class="upload-summary-reconcile" id="uploadReconcileSummary"></div>

          <!-- Bulk Tools Row -->
          <div class="upload-bulk-bar">
            <span style="color: var(--text-secondary);">Bulk action on selected:</span>
            <select id="bulkCategorySelect" class="form-control form-control-sm" style="width: auto;"></select>
            <button type="button" class="btn btn-secondary btn-sm" id="applyBulkCategoryBtn">Apply Category</button>
            <button type="button" class="btn btn-secondary btn-sm" id="addMissingRowBtn" style="margin-left: auto;">+ Add Missing Row</button>
          </div>

          <!-- Review Toolbar: Filter Tabs & Search -->
          <div class="upload-review-toolbar">
            <div class="upload-filter-tabs" role="tablist">
              <button type="button" class="upload-filter-tab active" data-filter="all">All <span class="tab-count" id="countTabAll">0</span></button>
              <button type="button" class="upload-filter-tab tab-income" data-filter="income">Income <span class="tab-count" id="countTabIncome">0</span></button>
              <button type="button" class="upload-filter-tab tab-expense" data-filter="expense">Expenses <span class="tab-count" id="countTabExpense">0</span></button>
              <button type="button" class="upload-filter-tab" data-filter="warnings">Warnings <span class="tab-count" id="countTabWarnings">0</span></button>
              <button type="button" class="upload-filter-tab" data-filter="duplicates">Duplicates <span class="tab-count" id="countTabDuplicates">0</span></button>
              <button type="button" class="upload-filter-tab" data-filter="selected">Selected <span class="tab-count" id="countTabSelected">0</span></button>
            </div>

            <div class="upload-toolbar-right">
              <div class="upload-search-wrapper">
                <span class="upload-search-icon">
                  ${typeof getSvgIcon === 'function' ? getSvgIcon('search', '', { width: 14, height: 14 }) : ''}
                </span>
                <input type="text" class="form-control form-control-sm" id="reviewSearchInput" placeholder="Filter description, ref, amount...">
                <button type="button" class="upload-search-clear" id="reviewSearchClear" style="display: none;" aria-label="Clear search">&times;</button>
              </div>
              <div class="upload-toolbar-meta-row">
                <div class="upload-period-badge" id="reviewPeriodBadge">
                  ${typeof getSvgIcon === 'function' ? getSvgIcon('calendar', '', { width: 14, height: 14 }) : ''}
                  <span id="reviewPeriodText">Statement Period</span>
                </div>
                <label class="upload-select-all-label">
                  <input type="checkbox" id="selectAllCheckbox" checked>
                  <span>Select All</span>
                </label>
              </div>
            </div>
          </div>

          <!-- Desktop View -->
          <div class="upload-desktop-view">
            <div class="upload-review-table-wrapper">
              <table class="data-table upload-review-table">
                <thead>
                  <tr>
                    <th style="width: 34px; text-align: center;"><input type="checkbox" id="tableHeaderSelectAll" checked></th>
                    <th style="width: 38px; text-align: center;">#</th>
                    <th style="width: 105px;">Date</th>
                    <th>Description & Status</th>
                    <th style="width: 140px;">Category</th>
                    <th style="width: 95px;">Type</th>
                    <th style="text-align: right; width: 120px;">Amount</th>
                    <th style="text-align: center; width: 85px;">Actions</th>
                  </tr>
                </thead>
                <tbody id="reviewTableBody"></tbody>
              </table>
            </div>
          </div>

          <!-- Mobile View -->
          <div class="upload-mobile-view">
            <div class="upload-mobile-cards-wrapper" id="reviewMobileCards"></div>
          </div>

          <!-- Empty State -->
          <div class="upload-empty-state" id="uploadEmptyState" style="display: none;">
            <div class="upload-empty-icon">
              ${typeof getSvgIcon === 'function' ? getSvgIcon('alert-circle', '', { width: 40, height: 40 }) : ''}
            </div>
            <h4>No transactions match your filter</h4>
            <p>Try clearing your search query or switching to another filter tab.</p>
          </div>
        </div>

        <!-- Step 3: Explicit Final Import Confirmation -->
        <div class="modal-body upload-step" id="uploadStepConfirm" style="display: none;">
          <h4 style="margin: 0 0 0.35rem; color: #fff;">Confirm Statement Import</h4>
          <p style="font-size: 0.84rem; color: var(--text-secondary); margin: 0;">
            Review the summary below before importing transactions into your CoinSight ledger.
          </p>
          <div class="upload-confirm-grid" id="uploadConfirmGrid"></div>
          <div id="uploadConfirmAlert" class="upload-banner-warn" style="display: none;"></div>
          <div style="display: flex; justify-content: flex-end; gap: 0.7rem; margin-top: 1rem;">
            <button type="button" class="btn btn-secondary" id="confirmBackToReviewBtn">Back to Review</button>
            <button type="button" class="btn btn-primary" id="finalConfirmImportBtn">Confirm & Save to Ledger</button>
          </div>
        </div>

        <!-- Step 4: Statement Import History & Safe Rollback -->
        <div class="modal-body upload-step" id="uploadStepHistory" style="display: none;">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 0.85rem;">
            <div>
              <h4 style="margin: 0; color: #fff;">Statement Import History</h4>
              <p style="font-size: 0.8rem; color: var(--text-secondary); margin: 0.2rem 0 0;">
                Undo an import safely without affecting pre-existing or manually added transactions.
              </p>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="refreshHistoryBtn">Refresh</button>
          </div>
          <div id="uploadHistoryList" class="upload-history-list"></div>
        </div>

        <!-- Footer (Shown in Review Step) -->
        <div class="modal-footer upload-footer" id="uploadFooter" style="display: none;">
          <div class="upload-footer-info">
            <span id="uploadSelectedCount" style="font-weight: 700; color: #FFFFFF;">0 transactions</span> selected for import
          </div>
          <div class="upload-footer-buttons">
            <button type="button" class="btn btn-secondary" id="uploadCancelBtn">Cancel</button>
            <button type="button" class="btn btn-primary" id="uploadSubmitBtn">
              Review & Confirm Import
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);
    return overlay;
  }

  function formatPaiseUi(paise) {
    if (paise === null || paise === undefined || !Number.isFinite(paise)) return '—';
    const sign = paise < 0 ? '-' : '';
    const val = Math.abs(paise) / 100;
    return `${sign}₹${val.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function populateBankOverrideDropdown() {
    const sel = document.getElementById('reviewBankOverrideSelect');
    if (!sel || !window.StatementParser?.getBankRegistry) return;
    const banks = window.StatementParser.getBankRegistry();
    sel.innerHTML = banks.map(b =>
      `<option value="${escapeAttr(b.id)}" ${detectedBankInfo?.code === b.id ? 'selected' : ''}>${escapeHtml(b.name)}</option>`
    ).join('');
  }

  function populateBulkCategories() {
    const sel = document.getElementById('bulkCategorySelect');
    if (!sel) return;
    const exp = typeof CATEGORIES !== 'undefined' ? CATEGORIES.expense.map(c => c.name) : ['Other'];
    const inc = typeof CATEGORIES !== 'undefined' ? CATEGORIES.income.map(c => c.name) : ['Other Income'];
    const all = [...new Set([...exp, ...inc])];
    sel.innerHTML = all.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join('');
  }

  function renderReconciliationSummary() {
    const box = document.getElementById('uploadReconcileSummary');
    if (!box || !parseResult) return;
    const val = parseResult.validation || {};
    const meta = parseResult.metadata || {};

    const openingText = val.reportedOpeningPaise !== null && val.reportedOpeningPaise !== undefined
      ? `${formatPaiseUi(val.reportedOpeningPaise)} (bank)`
      : (val.calculatedOpeningPaise !== null ? `${formatPaiseUi(val.calculatedOpeningPaise)} (derived)` : 'Not in file');

    const closingText = val.reportedClosingPaise !== null && val.reportedClosingPaise !== undefined
      ? `${formatPaiseUi(val.reportedClosingPaise)} (bank)`
      : (val.calculatedClosingPaise !== null ? `${formatPaiseUi(val.calculatedClosingPaise)} (derived)` : 'Not in file');

    const balCheckText = val.balanceChecksTotal > 0
      ? `${val.balanceChecksPassed}/${val.balanceChecksTotal} rows matched`
      : 'No running balance column';

    const reconLabel = val.openingClosingReconciled === true
      ? 'Reconciled'
      : val.openingClosingReconciled === false
        ? 'Mismatch detected'
        : 'Partial data';

    box.innerHTML = `
      <div class="upload-reconcile-item">
        <span class="upload-reconcile-label">Account / Period</span>
        <span class="upload-reconcile-val">${escapeHtml(meta.maskedAccountNumber || 'Account')} • ${escapeHtml((meta.accountType || 'savings').replace('_', ' '))}</span>
        <span class="upload-reconcile-sub">Order: ${val.chronologicalOrder === 'desc' ? 'Newest first' : 'Oldest first'}</span>
      </div>
      <div class="upload-reconcile-item">
        <span class="upload-reconcile-label">Opening Balance</span>
        <span class="upload-reconcile-val">${openingText}</span>
        <span class="upload-reconcile-sub">Calculated credits: ${formatPaiseUi(val.totalCreditsPaise)}</span>
      </div>
      <div class="upload-reconcile-item">
        <span class="upload-reconcile-label">Closing Balance</span>
        <span class="upload-reconcile-val">${closingText}</span>
        <span class="upload-reconcile-sub">Calculated debits: ${formatPaiseUi(val.totalDebitsPaise)}</span>
      </div>
      <div class="upload-reconcile-item">
        <span class="upload-reconcile-label">Balance Validation</span>
        <span class="upload-reconcile-val">${escapeHtml(reconLabel)}</span>
        <span class="upload-reconcile-sub">${escapeHtml(balCheckText)}</span>
      </div>
    `;
  }

  function revalidateAfterEdit() {
    if (!parseResult || !window.StatementParser?.validateBalances) return;
    // Re-sync paise fields after user edits
    for (const r of parsedRows) {
      const amtPaise = Math.round((parseFloat(r.amount) || 0) * 100);
      r.amount_paise = amtPaise;
      r.direction = r.type === 'income' ? 'credit' : 'debit';
      r.debit_paise = r.direction === 'debit' ? amtPaise : 0;
      r.credit_paise = r.direction === 'credit' ? amtPaise : 0;
      r.transaction_date = r.date;
      r.warnings = (r.warnings || []).filter(w => !w.startsWith('Running balance mismatch'));
      r.validation_status = r.warnings.length > 0 ? 'warning' : 'unverified';
    }
    const bal = window.StatementParser.validateBalances(parsedRows, parseResult.metadata || {});
    parseResult.validation = { ...(parseResult.validation || {}), ...bal };
    if (window.StatementParser.evaluateConfidence) {
      parseResult.confidence = window.StatementParser.evaluateConfidence({
        transactions: parsedRows,
        bankDetection: { confidence: detectedBankInfo?.confidence || 'medium' },
        balanceValidation: bal,
        schemaValidation: parseResult.validation,
        duplicateSummary: parseResult.duplicates || {},
        isOcr: parseResult.diagnostics?.isOcr,
        adapterTier: detectedBankInfo?.supportTier
      });
    }
  }

  function renderReviewTable() {
    const tbody = document.getElementById('reviewTableBody');
    const mobileCardsContainer = document.getElementById('reviewMobileCards');
    const countEl = document.getElementById('reviewTotalCount');
    const incomeEl = document.getElementById('reviewTotalIncome');
    const expenseEl = document.getElementById('reviewTotalExpenses');
    const netEl = document.getElementById('reviewTotalNet');
    const selectedCountEl = document.getElementById('uploadSelectedCount');
    const emptyState = document.getElementById('uploadEmptyState');
    const desktopView = document.querySelector('.upload-desktop-view');
    const mobileView = document.querySelector('.upload-mobile-view');
    const submitBtn = document.getElementById('uploadSubmitBtn');
    const bankBadge = document.getElementById('reviewBankBadge');
    const bankNameEl = document.getElementById('reviewBankName');
    const confPill = document.getElementById('reviewConfidencePill');
    const periodTextEl = document.getElementById('reviewPeriodText');
    const selectAllCb = document.getElementById('selectAllCheckbox');
    const tableHeaderSelectAllCb = document.getElementById('tableHeaderSelectAll');
    const searchClearBtn = document.getElementById('reviewSearchClear');
    const acctBanner = document.getElementById('uploadAccountBanner');
    const warnBanner = document.getElementById('uploadWarningBanner');

    const countTabAll = document.getElementById('countTabAll');
    const countTabIncome = document.getElementById('countTabIncome');
    const countTabExpense = document.getElementById('countTabExpense');
    const countTabWarnings = document.getElementById('countTabWarnings');
    const countTabDuplicates = document.getElementById('countTabDuplicates');
    const countTabSelected = document.getElementById('countTabSelected');

    if (!tbody || !mobileCardsContainer) return;

    if (detectedBankInfo && detectedBankInfo.name) {
      if (bankBadge) bankBadge.style.display = 'inline-flex';
      const tierLabel = detectedBankInfo.supportTier === 'verified' ? 'Verified' : detectedBankInfo.supportTier === 'experimental' ? 'Experimental' : 'Generic';
      if (bankNameEl) bankNameEl.textContent = `${detectedBankInfo.name} (${tierLabel})`;
    }

    if (confPill && parseResult?.confidence) {
      confPill.textContent = parseResult.confidence.label;
      confPill.className = `upload-confidence-pill ${parseResult.confidence.level || 'review'}`;
    }

    if (acctBanner) {
      if (detectedBankInfo?.accountType === 'credit_card') {
        acctBanner.style.display = 'flex';
        acctBanner.innerHTML = `<span><strong>Credit Card Statement Detected:</strong> Purchases are marked as Expenses; card bill repayments are excluded by default so they aren't double-counted as income.</span>`;
      } else {
        acctBanner.style.display = 'none';
      }
    }

    if (warnBanner) {
      const warnMsgs = parseResult?.confidence?.warnings || [];
      if (warnMsgs.length > 0) {
        warnBanner.style.display = 'flex';
        warnBanner.innerHTML = `<span>${escapeHtml(warnMsgs[0])}${warnMsgs.length > 1 ? ` (+${warnMsgs.length - 1} more)` : ''}</span>`;
      } else {
        warnBanner.style.display = 'none';
      }
    }

    renderReconciliationSummary();

    if (searchClearBtn) {
      searchClearBtn.style.display = currentSearchQuery.trim().length > 0 ? 'inline-block' : 'none';
    }

    if (parsedRows.length > 0 && periodTextEl) {
      const dates = parsedRows.map(r => r.date).filter(Boolean).sort();
      if (dates.length > 0) {
        const start = formatReviewDate(dates[0]);
        const end = formatReviewDate(dates[dates.length - 1]);
        periodTextEl.textContent = start === end ? start : `${start} – ${end}`;
      }
    }

    let selectedCount = 0;
    let totalIncomePaise = 0;
    let totalExpensePaise = 0;
    let countIncome = 0;
    let countExpense = 0;
    let countWarnings = 0;
    let countDuplicates = 0;

    parsedRows.forEach(row => {
      const isSelected = row._selected !== false;
      const amtPaise = Number.isInteger(row.amount_paise) ? row.amount_paise : Math.round((row.amount || 0) * 100);
      if (row.type === 'income') countIncome++;
      else countExpense++;
      if ((row.warnings && row.warnings.length > 0) || row.validation_status === 'warning' || row.validation_status === 'failed') countWarnings++;
      if (row.duplicate_status === 'exact' || row.duplicate_status === 'possible') countDuplicates++;

      if (isSelected) {
        selectedCount++;
        if (row.type === 'income') totalIncomePaise += amtPaise;
        else totalExpensePaise += amtPaise;
      }
    });

    const netPaise = totalIncomePaise - totalExpensePaise;
    if (countEl) countEl.textContent = parsedRows.length;
    if (incomeEl) incomeEl.textContent = formatPaiseUi(totalIncomePaise);
    if (expenseEl) expenseEl.textContent = formatPaiseUi(totalExpensePaise);
    if (netEl) {
      netEl.textContent = `${netPaise >= 0 ? '+' : ''} ${formatPaiseUi(netPaise)}`;
      netEl.className = `upload-stat-value ${netPaise >= 0 ? 'income' : 'expense'}`;
    }

    if (countTabAll) countTabAll.textContent = parsedRows.length;
    if (countTabIncome) countTabIncome.textContent = countIncome;
    if (countTabExpense) countTabExpense.textContent = countExpense;
    if (countTabWarnings) countTabWarnings.textContent = countWarnings;
    if (countTabDuplicates) countTabDuplicates.textContent = countDuplicates;
    if (countTabSelected) countTabSelected.textContent = selectedCount;

    if (selectedCountEl) {
      selectedCountEl.textContent = `${selectedCount} of ${parsedRows.length} transaction${parsedRows.length === 1 ? '' : 's'}`;
    }

    if (submitBtn) {
      submitBtn.disabled = selectedCount === 0;
      submitBtn.textContent = `Review & Confirm (${selectedCount})`;
    }

    const allChecked = selectedCount === parsedRows.length && parsedRows.length > 0;
    const isIndeterminate = selectedCount > 0 && selectedCount < parsedRows.length;
    if (selectAllCb) { selectAllCb.checked = allChecked; selectAllCb.indeterminate = isIndeterminate; }
    if (tableHeaderSelectAllCb) { tableHeaderSelectAllCb.checked = allChecked; tableHeaderSelectAllCb.indeterminate = isIndeterminate; }

    const query = currentSearchQuery.trim().toLowerCase();
    const visibleRows = parsedRows.map((row, originalIndex) => ({ row, originalIndex }))
      .filter(({ row }) => {
        if (currentFilterTab === 'income' && row.type !== 'income') return false;
        if (currentFilterTab === 'expense' && row.type !== 'expense') return false;
        if (currentFilterTab === 'selected' && row._selected === false) return false;
        if (currentFilterTab === 'warnings' && !(row.warnings?.length > 0 || row.validation_status === 'warning' || row.validation_status === 'failed')) return false;
        if (currentFilterTab === 'duplicates' && !(row.duplicate_status === 'exact' || row.duplicate_status === 'possible')) return false;

        if (!query) return true;
        return (
          (row.description || '').toLowerCase().includes(query) ||
          (row.original_description || '').toLowerCase().includes(query) ||
          (row.reference_number || '').toLowerCase().includes(query) ||
          (row.category || '').toLowerCase().includes(query) ||
          (row.date || '').toLowerCase().includes(query) ||
          String(row.amount).includes(query)
        );
      });

    if (visibleRows.length === 0) {
      tbody.innerHTML = '';
      mobileCardsContainer.innerHTML = '';
      if (emptyState) emptyState.style.display = 'flex';
      if (desktopView) desktopView.style.display = 'none';
      if (mobileView) mobileView.style.display = 'none';
      return;
    }

    if (emptyState) emptyState.style.display = 'none';
    if (desktopView) desktopView.style.display = '';
    if (mobileView) mobileView.style.display = '';

    const expenseCategories = typeof CATEGORIES !== 'undefined' ? CATEGORIES.expense.map(c => c.name) : ['Other'];
    const incomeCategories = typeof CATEGORIES !== 'undefined' ? CATEGORIES.income.map(c => c.name) : ['Other Income'];

    let tableHtml = '';
    let mobileHtml = '';

    visibleRows.forEach(({ row, originalIndex }) => {
      const idx = originalIndex;
      const isIncome = row.type === 'income';
      const isSelected = row._selected !== false;
      const isEditing = !!row._editing;

      const catOptions = isIncome ? incomeCategories : expenseCategories;
      const catOptionsHtml = catOptions.map(c =>
        `<option value="${escapeAttr(c)}" ${c === row.category ? 'selected' : ''}>${escapeAttr(c)}</option>`
      ).join('');

      const formattedAmount = `₹${(row.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

      let statusBadges = '';
      if (row.duplicate_status === 'exact') {
        statusBadges += `<span class="row-status-pill duplicate" title="Exact duplicate found">Duplicate</span>`;
      } else if (row.duplicate_status === 'possible') {
        statusBadges += `<span class="row-status-pill warning" title="Possible duplicate">Possible Dup</span>`;
      }
      if (row.is_cc_payment) {
        statusBadges += `<span class="row-status-pill cc-payment" title="Card repayment excluded by default">CC Payment</span>`;
      } else if (row.warnings && row.warnings.length > 0) {
        statusBadges += `<span class="row-status-pill warning" title="${escapeAttr(row.warnings.join(' | '))}">Check</span>`;
      } else if (row.validation_status === 'verified') {
        statusBadges += `<span class="row-status-pill verified" title="Running balance verified">Verified</span>`;
      }

      tableHtml += `
        <tr data-row-idx="${idx}" class="${isEditing ? 'editing-row' : ''} ${!isSelected ? 'row-deselected' : ''}">
          <td style="text-align: center;">
            <input type="checkbox" class="row-checkbox" data-idx="${idx}" ${isSelected ? 'checked' : ''} ${isEditing ? 'disabled' : ''}>
          </td>
          <td class="row-num">${idx + 1}</td>
          <td>
            ${isEditing
              ? `<input type="date" class="form-control form-control-sm edit-date" value="${escapeAttr(row.date || '')}">`
              : `<span class="review-date">${formatReviewDate(row.date)}</span>`
            }
          </td>
          <td>
            ${isEditing
              ? `<input type="text" class="form-control form-control-sm edit-desc" value="${escapeAttr(row.description)}" placeholder="Description">`
              : `<span class="review-desc" title="${escapeAttr(row.original_description || row._original || row.description)}">${escapeHtml(truncateStr(row.description, 40))}</span>${statusBadges}`
            }
          </td>
          <td>
            ${isEditing
              ? `<select class="form-control form-control-sm edit-category">${catOptionsHtml}</select>`
              : `<span class="badge ${isIncome ? 'badge-income' : 'badge-category'}">${escapeHtml(row.category)}</span>`
            }
          </td>
          <td>
            ${isEditing
              ? `<select class="form-control form-control-sm edit-type">
                   <option value="expense" ${!isIncome ? 'selected' : ''}>Expense</option>
                   <option value="income" ${isIncome ? 'selected' : ''}>Income</option>
                 </select>`
              : `<span class="badge ${isIncome ? 'badge-income' : 'badge-expense'}">${isIncome ? 'Income' : 'Expense'}</span>`
            }
          </td>
          <td style="text-align: right;">
            ${isEditing
              ? `<input type="number" class="form-control form-control-sm edit-amount" value="${row.amount}" step="0.01" min="0.01" style="text-align: right;">`
              : `<span class="amount ${isIncome ? 'amount-income' : 'amount-expense'}">${isIncome ? '+' : '-'} ${formattedAmount}</span>`
            }
          </td>
          <td style="text-align: center;">
            <div class="review-actions">
              ${isEditing
                ? `<button type="button" class="btn-icon btn-sm review-save-btn" data-idx="${idx}" title="Save">✓</button>
                   <button type="button" class="btn-icon btn-sm review-cancel-edit-btn" data-idx="${idx}" title="Cancel">✗</button>`
                : `<button type="button" class="btn-icon btn-sm review-edit-btn" data-idx="${idx}" title="Edit">${typeof getSvgIcon === 'function' ? getSvgIcon('edit', '', { width: 15, height: 15 }) : 'Edit'}</button>
                   <button type="button" class="btn-icon btn-sm review-remove-btn" data-idx="${idx}" title="Remove" style="color: var(--color-expense);">${typeof getSvgIcon === 'function' ? getSvgIcon('trash', '', { width: 15, height: 15 }) : 'Del'}</button>`
              }
            </div>
          </td>
        </tr>
      `;

      if (isEditing) {
        mobileHtml += `
          <div class="upload-mobile-card editing-card" data-idx="${idx}">
            <form class="mobile-edit-form" data-idx="${idx}" onsubmit="return false;">
              <div class="mobile-edit-header"><span class="mobile-edit-title">Editing #${idx + 1}</span></div>
              <div class="mobile-edit-field"><label>Date</label><input type="date" class="form-control form-control-sm edit-date" value="${escapeAttr(row.date || '')}"></div>
              <div class="mobile-edit-field"><label>Description</label><input type="text" class="form-control form-control-sm edit-desc" value="${escapeAttr(row.description)}"></div>
              <div class="mobile-edit-row">
                <div class="mobile-edit-field" style="flex: 1;"><label>Type</label><select class="form-control form-control-sm edit-type"><option value="expense" ${!isIncome ? 'selected' : ''}>Expense</option><option value="income" ${isIncome ? 'selected' : ''}>Income</option></select></div>
                <div class="mobile-edit-field" style="flex: 1.2;"><label>Category</label><select class="form-control form-control-sm edit-category">${catOptionsHtml}</select></div>
              </div>
              <div class="mobile-edit-field"><label>Amount (₹)</label><input type="number" class="form-control form-control-sm edit-amount" value="${row.amount}" step="0.01" min="0.01"></div>
              <div class="mobile-edit-buttons">
                <button type="button" class="btn btn-secondary btn-sm review-cancel-edit-btn" data-idx="${idx}">Cancel</button>
                <button type="button" class="btn btn-primary btn-sm review-save-btn" data-idx="${idx}">Save</button>
              </div>
            </form>
          </div>
        `;
      } else {
        mobileHtml += `
          <div class="upload-mobile-card ${!isSelected ? 'card-deselected' : ''}" data-idx="${idx}">
            <div class="mobile-card-top">
              <label class="mobile-card-checkbox-label">
                <input type="checkbox" class="row-checkbox" data-idx="${idx}" ${isSelected ? 'checked' : ''}>
                <span class="mobile-card-date">${formatReviewDate(row.date)}</span>
              </label>
              <div class="mobile-card-amount-wrap">
                <span class="badge ${isIncome ? 'badge-income' : 'badge-expense'} mobile-card-type-badge">${isIncome ? 'CR' : 'DR'}</span>
                <span class="mobile-card-amount ${isIncome ? 'amount-income' : 'amount-expense'}">${isIncome ? '+' : '-'} ${formattedAmount}</span>
              </div>
            </div>
            <div class="mobile-card-desc">${escapeHtml(row.description)} ${statusBadges}</div>
            <div class="mobile-card-bottom">
              <span class="badge ${isIncome ? 'badge-income' : 'badge-category'}">${escapeHtml(row.category)}</span>
              <div class="mobile-card-actions">
                <button type="button" class="btn-icon btn-sm review-edit-btn" data-idx="${idx}" title="Edit">${typeof getSvgIcon === 'function' ? getSvgIcon('edit', '', { width: 15, height: 15 }) : 'Edit'}</button>
                <button type="button" class="btn-icon btn-sm review-remove-btn" data-idx="${idx}" title="Remove" style="color: var(--color-expense);">${typeof getSvgIcon === 'function' ? getSvgIcon('trash', '', { width: 15, height: 15 }) : 'Del'}</button>
              </div>
            </div>
          </div>
        `;
      }
    });

    tbody.innerHTML = tableHtml;
    mobileCardsContainer.innerHTML = mobileHtml;
    bindReviewTableActions();
  }

  function bindReviewTableActions() {
    const modalBox = document.getElementById('statementUploadModal');
    if (!modalBox) return;

    modalBox.querySelectorAll('.row-checkbox').forEach(cb => {
      cb.addEventListener('change', () => {
        const idx = parseInt(cb.dataset.idx, 10);
        if (parsedRows[idx]) {
          parsedRows[idx]._selected = cb.checked;
          renderReviewTable();
        }
      });
    });

    const selectAllCb = document.getElementById('selectAllCheckbox');
    const tableHeaderSelectAll = document.getElementById('tableHeaderSelectAll');
    const handleSelectAll = (checked) => {
      parsedRows.forEach(r => { r._selected = checked; });
      renderReviewTable();
    };
    if (selectAllCb) selectAllCb.onchange = () => handleSelectAll(selectAllCb.checked);
    if (tableHeaderSelectAll) tableHeaderSelectAll.onchange = () => handleSelectAll(tableHeaderSelectAll.checked);

    modalBox.querySelectorAll('.upload-filter-tab').forEach(tab => {
      tab.onclick = () => {
        currentFilterTab = tab.dataset.filter || 'all';
        modalBox.querySelectorAll('.upload-filter-tab').forEach(t => {
          t.classList.toggle('active', t === tab);
        });
        renderReviewTable();
      };
    });

    modalBox.querySelectorAll('.review-edit-btn').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.dataset.idx, 10);
        if (parsedRows[idx]) {
          parsedRows[idx]._editing = true;
          renderReviewTable();
        }
      };
    });

    modalBox.querySelectorAll('.review-cancel-edit-btn').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.dataset.idx, 10);
        if (parsedRows[idx]) {
          delete parsedRows[idx]._editing;
          renderReviewTable();
        }
      };
    });

    modalBox.querySelectorAll('.review-remove-btn').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.dataset.idx, 10);
        parsedRows.splice(idx, 1);
        revalidateAfterEdit();
        renderReviewTable();
      };
    });

    modalBox.querySelectorAll('.review-save-btn').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.dataset.idx, 10);
        const container = btn.closest('tr') || btn.closest('.upload-mobile-card');
        if (!container || !parsedRows[idx]) return;

        const newDate = container.querySelector('.edit-date')?.value;
        const newDesc = container.querySelector('.edit-desc')?.value;
        const newCategory = container.querySelector('.edit-category')?.value;
        const newType = container.querySelector('.edit-type')?.value;
        const newAmount = parseFloat(container.querySelector('.edit-amount')?.value);

        if (newDate) parsedRows[idx].date = newDate;
        if (newDesc !== undefined) parsedRows[idx].description = newDesc.trim();
        if (newCategory) {
          parsedRows[idx].category = newCategory;
          if (parsedRows[idx].merchant && window.StatementParser?.saveUserMerchantRule) {
            window.StatementParser.saveUserMerchantRule(parsedRows[idx].merchant, newType || parsedRows[idx].type, newCategory);
          }
        }
        if (newType) parsedRows[idx].type = newType;
        if (!isNaN(newAmount) && newAmount > 0) parsedRows[idx].amount = newAmount;

        delete parsedRows[idx]._editing;
        revalidateAfterEdit();
        renderReviewTable();
      };
    });

    modalBox.querySelectorAll('.edit-type').forEach(select => {
      select.onchange = () => {
        const container = select.closest('tr') || select.closest('.upload-mobile-card');
        const newType = select.value;
        const catSelect = container?.querySelector('.edit-category');
        if (!catSelect || typeof CATEGORIES === 'undefined') return;
        const newCats = CATEGORIES[newType] || [];
        catSelect.innerHTML = newCats.map(c =>
          `<option value="${escapeAttr(c.name)}">${escapeAttr(c.name)}</option>`
        ).join('');
      };
    });
  }

  function renderColumnMapper(previewRows) {
    pendingRawPreview = previewRows || [];
    const wrap = document.getElementById('mapperPreviewWrap');
    const maxCols = Math.max(1, ...pendingRawPreview.map(r => r.length));
    const colOptions = `<option value="-1">— None —</option>` + Array.from({ length: maxCols }, (_, i) => {
      const sample = (pendingRawPreview[0]?.[i] || `Column ${i + 1}`).slice(0, 24);
      return `<option value="${i}">Col ${i + 1}: ${escapeHtml(sample)}</option>`;
    }).join('');

    ['mapperColDate', 'mapperColDesc', 'mapperColDebit', 'mapperColCredit', 'mapperColAmount', 'mapperColType', 'mapperColBalance']
      .forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = colOptions;
      });

    if (wrap) {
      let html = `<table class="upload-mapper-table"><thead><tr><th>Row</th>`;
      for (let c = 0; c < maxCols; c++) html += `<th>Col ${c + 1}</th>`;
      html += `</tr></thead><tbody>`;
      pendingRawPreview.slice(0, 6).forEach((r, idx) => {
        html += `<tr><td>${idx}</td>`;
        for (let c = 0; c < maxCols; c++) html += `<td>${escapeHtml(String(r[c] ?? '').slice(0, 32))}</td>`;
        html += `</tr>`;
      });
      html += `</tbody></table>`;
      wrap.innerHTML = html;
    }

    showStep('uploadStepMapper');
  }

  function renderStageList(activeKey) {
    const el = document.getElementById('uploadStageList');
    if (!el) return;
    const activeIdx = STAGE_ORDER.findIndex(s => s.key === activeKey);
    el.innerHTML = STAGE_ORDER.map((s, idx) => {
      const cls = idx < activeIdx ? 'done' : idx === activeIdx ? 'active' : '';
      const mark = idx < activeIdx ? '✓' : idx === activeIdx ? '•' : '○';
      return `<div class="upload-stage-item ${cls}"><span>${mark}</span><span>${escapeHtml(s.label)}</span></div>`;
    }).join('');
  }

  function openConfirmStep() {
    const selected = parsedRows.filter(r => r._selected !== false && !r._editing);
    if (selected.length === 0) {
      showToast('Select at least one transaction to import.', 'warning');
      return;
    }

    const excluded = parsedRows.length - selected.length;
    const dupCount = parsedRows.filter(r => r.duplicate_status === 'exact' || r.duplicate_status === 'possible').length;
    const unresolvedWarnings = selected.filter(r => r.warnings?.length > 0 || r.validation_status === 'failed').length;
    const totalInc = selected.filter(r => r.type === 'income').reduce((s, r) => s + (r.amount_paise || Math.round(r.amount * 100)), 0);
    const totalExp = selected.filter(r => r.type === 'expense').reduce((s, r) => s + (r.amount_paise || Math.round(r.amount * 100)), 0);

    const grid = document.getElementById('uploadConfirmGrid');
    const alertBox = document.getElementById('uploadConfirmAlert');

    if (grid) {
      grid.innerHTML = `
        <div class="upload-confirm-card"><div class="upload-reconcile-label">Selected to Import</div><div class="upload-reconcile-val">${selected.length} rows</div></div>
        <div class="upload-confirm-card"><div class="upload-reconcile-label">Excluded / Duplicates</div><div class="upload-reconcile-val">${excluded} (${dupCount} dup)</div></div>
        <div class="upload-confirm-card"><div class="upload-reconcile-label">Total Income / Expense</div><div class="upload-reconcile-val">+${formatPaiseUi(totalInc)} / -${formatPaiseUi(totalExp)}</div></div>
        <div class="upload-confirm-card"><div class="upload-reconcile-label">Source Bank</div><div class="upload-reconcile-val">${escapeHtml(detectedBankInfo?.name || 'Statement')}</div></div>
      `;
    }

    if (alertBox) {
      if (unresolvedWarnings > 0) {
        alertBox.style.display = 'flex';
        alertBox.innerHTML = `<span>${unresolvedWarnings} selected transaction(s) still carry validation warnings. You can go back to review or confirm import as-is.</span>`;
      } else {
        alertBox.style.display = 'none';
      }
    }

    showStep('uploadStepConfirm');
  }

  function openUploadModal(initialTab = 'upload') {
    uploadModalEl = buildUploadModal();
    uploadModalEl.classList.add('active');
    document.body.style.overflow = 'hidden';
    parsedRows = [];
    parseResult = null;
    detectedBankInfo = null;
    currentFile = null;
    currentSearchQuery = '';
    currentFilterTab = 'all';

    bindUploadEvents();
    clearStep1Alert();
    switchModalTab(initialTab === 'history' ? 'history' : 'upload');
  }

  function closeUploadModal() {
    if (uploadModalEl) {
      uploadModalEl.classList.remove('active');
      document.body.style.overflow = '';
    }
    parsedRows = [];
    parseResult = null;
    detectedBankInfo = null;
    currentFile = null;
    currentSearchQuery = '';
    currentFilterTab = 'all';
  }

  function switchModalTab(tab) {
    activeModalTab = tab;
    uploadModalEl?.querySelectorAll('.upload-header-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.modalTab === tab);
    });
    if (tab === 'history') {
      showStep('uploadStepHistory');
      loadImportHistory();
    } else {
      showStep(parsedRows.length > 0 ? 'uploadStep2' : 'uploadStep1');
    }
  }

  function showStep(stepId) {
    if (!uploadModalEl) return;
    uploadModalEl.querySelectorAll('.upload-step').forEach(s => { s.style.display = 'none'; });
    const target = document.getElementById(stepId);
    if (target) target.style.display = '';
    const footer = document.getElementById('uploadFooter');
    if (footer) footer.style.display = stepId === 'uploadStep2' ? '' : 'none';
  }

  let eventsBound = false;
  function bindUploadEvents() {
    if (eventsBound) return;
    eventsBound = true;

    const closeBtn = document.getElementById('uploadModalClose');
    const cancelBtn = document.getElementById('uploadCancelBtn');
    const backBtn = document.getElementById('uploadBackBtn');
    const submitBtn = document.getElementById('uploadSubmitBtn');
    const dropzone = document.getElementById('uploadDropzone');
    const fileInput = document.getElementById('statementFileInput');
    const searchInput = document.getElementById('reviewSearchInput');
    const searchClear = document.getElementById('reviewSearchClear');
    const unlockBtn = document.getElementById('statementUnlockBtn');
    const passwordInput = document.getElementById('statementPasswordInput');
    const togglePwdBtn = document.getElementById('togglePasswordVisibilityBtn');
    const cancelPasswordBtn = document.getElementById('cancelPasswordBtn');
    const runOcrBtn = document.getElementById('runLocalOcrBtn');
    const scannedCancelBtn = document.getElementById('scannedCancelBtn');
    const mapperApplyBtn = document.getElementById('mapperApplyBtn');
    const mapperCancelBtn = document.getElementById('mapperCancelBtn');
    const bankOverrideSel = document.getElementById('reviewBankOverrideSelect');
    const applyBulkBtn = document.getElementById('applyBulkCategoryBtn');
    const addMissingBtn = document.getElementById('addMissingRowBtn');
    const confirmBackBtn = document.getElementById('confirmBackToReviewBtn');
    const finalConfirmBtn = document.getElementById('finalConfirmImportBtn');
    const refreshHistBtn = document.getElementById('refreshHistoryBtn');

    uploadModalEl?.querySelectorAll('.upload-header-tab').forEach(btn => {
      btn.addEventListener('click', () => switchModalTab(btn.dataset.modalTab || 'upload'));
    });

    closeBtn?.addEventListener('click', closeUploadModal);
    cancelBtn?.addEventListener('click', closeUploadModal);
    document.getElementById('uploadStep1AlertClose')?.addEventListener('click', clearStep1Alert);
    uploadModalEl?.addEventListener('click', (e) => { if (e.target === uploadModalEl) closeUploadModal(); });

    backBtn?.addEventListener('click', () => {
      parsedRows = [];
      parseResult = null;
      detectedBankInfo = null;
      currentFile = null;
      showStep('uploadStep1');
      if (fileInput) fileInput.value = '';
    });

    cancelPasswordBtn?.addEventListener('click', () => {
      currentFile = null;
      showStep('uploadStep1');
      if (fileInput) fileInput.value = '';
    });

    togglePwdBtn?.addEventListener('click', () => {
      if (!passwordInput) return;
      const isHidden = passwordInput.type === 'password';
      passwordInput.type = isHidden ? 'text' : 'password';
      togglePwdBtn.textContent = isHidden ? 'Hide' : 'Show';
    });

    unlockBtn?.addEventListener('click', () => {
      const pwd = passwordInput?.value || '';
      if (!pwd.length) {
        showToast('Please enter the statement password.', 'warning');
        return;
      }
      if (currentFile) processFile(currentFile, { password: pwd });
    });

    passwordInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') unlockBtn?.click(); });

    runOcrBtn?.addEventListener('click', () => {
      if (currentFile) processFile(currentFile, { runOcr: true });
    });
    scannedCancelBtn?.addEventListener('click', () => {
      currentFile = null;
      showStep('uploadStep1');
    });

    mapperCancelBtn?.addEventListener('click', () => {
      currentFile = null;
      showStep('uploadStep1');
    });
    mapperApplyBtn?.addEventListener('click', () => {
      if (!currentFile) return;
      const mapping = {
        date: parseInt(document.getElementById('mapperColDate')?.value || '-1', 10),
        description: parseInt(document.getElementById('mapperColDesc')?.value || '-1', 10),
        debit: parseInt(document.getElementById('mapperColDebit')?.value || '-1', 10),
        credit: parseInt(document.getElementById('mapperColCredit')?.value || '-1', 10),
        amount: parseInt(document.getElementById('mapperColAmount')?.value || '-1', 10),
        type: parseInt(document.getElementById('mapperColType')?.value || '-1', 10),
        balance: parseInt(document.getElementById('mapperColBalance')?.value || '-1', 10),
        ref: -1, serial: -1, valueDate: -1, branch: -1
      };
      const headerIdx = parseInt(document.getElementById('mapperHeaderRow')?.value || '0', 10);
      if (mapping.date < 0 || (mapping.amount < 0 && mapping.debit < 0)) {
        showToast('Please select at least Date and Amount (or Debit/Credit) columns.', 'warning');
        return;
      }
      processFile(currentFile, { manualMapping: { headerIdx, mapping } });
    });

    bankOverrideSel?.addEventListener('change', () => {
      if (currentFile && bankOverrideSel.value) {
        processFile(currentFile, { forcedBankId: bankOverrideSel.value });
      }
    });

    applyBulkBtn?.addEventListener('click', () => {
      const cat = document.getElementById('bulkCategorySelect')?.value;
      if (!cat) return;
      let changed = 0;
      parsedRows.forEach(r => {
        if (r._selected !== false) {
          r.category = cat;
          changed++;
        }
      });
      if (changed > 0) {
        renderReviewTable();
        showToast(`Updated category to "${cat}" for ${changed} selected row(s).`, 'success');
      }
    });

    addMissingBtn?.addEventListener('click', () => {
      const today = new Date().toISOString().split('T')[0];
      parsedRows.unshift({
        transaction_date: today,
        date: today,
        description: 'Manual Transaction',
        original_description: 'Added manually during review',
        amount: 0.01,
        amount_paise: 1,
        type: 'expense',
        direction: 'debit',
        category: 'Other',
        validation_status: 'unverified',
        duplicate_status: 'none',
        warnings: [],
        _selected: true,
        _editing: true
      });
      currentFilterTab = 'all';
      renderReviewTable();
    });

    searchInput?.addEventListener('input', (e) => {
      currentSearchQuery = e.target.value;
      renderReviewTable();
    });

    searchClear?.addEventListener('click', () => {
      currentSearchQuery = '';
      if (searchInput) searchInput.value = '';
      renderReviewTable();
    });

    document.getElementById('uploadBrowseBtn')?.addEventListener('click', (e) => {
      e.stopPropagation();
      fileInput?.click();
    });

    document.getElementById('loadSampleDemoBtn')?.addEventListener('click', async () => {
      try {
        const resp = await fetch('assets/sample-statement.csv');
        if (!resp.ok) throw new Error('Fetch failed');
        const text = await resp.text();
        processFile(new File([text], 'sample-statement.csv', { type: 'text/csv' }));
      } catch {
        const fallbackCsv = `Date,Description,Withdrawal,Deposit,Balance\n15/01/2025,Salary Credited Infosys Ltd,,85000.00,85000.00\n16/01/2025,Swiggy Food Delivery Bangalore,450.50,,84549.50\n17/01/2025,Amazon India Online Shopping,2499.00,,82050.50`;
        processFile(new File([fallbackCsv], 'sample-statement.csv', { type: 'text/csv' }));
      }
    });

    dropzone?.addEventListener('click', () => fileInput?.click());
    dropzone?.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); dropzone.classList.add('dragover'); });
    dropzone?.addEventListener('dragleave', (e) => { e.preventDefault(); e.stopPropagation(); dropzone.classList.remove('dragover'); });
    dropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dropzone.classList.remove('dragover');
      if (e.dataTransfer?.files?.length > 0) processFile(e.dataTransfer.files[0]);
    });

    fileInput?.addEventListener('change', () => {
      if (fileInput.files?.length > 0) processFile(fileInput.files[0]);
    });

    submitBtn?.addEventListener('click', openConfirmStep);
    confirmBackBtn?.addEventListener('click', () => showStep('uploadStep2'));
    finalConfirmBtn?.addEventListener('click', handleBulkSubmit);
    refreshHistBtn?.addEventListener('click', loadImportHistory);
  }

  async function fetchDuplicateContext() {
    let existingTransactions = [];
    let existingImports = [];
    try {
      const client = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
      const user = typeof getCurrentUser === 'function' ? await getCurrentUser() : null;
      if (!client || !user) return { existingTransactions, existingImports };

      const [txRes, impRes] = await Promise.allSettled([
        client.from('transactions').select('id, amount, type, description, transaction_date, reference_number, duplicate_fingerprint').eq('user_id', user.id).order('transaction_date', { ascending: false }).limit(500),
        client.from('statement_imports').select('id, file_hash, import_status, sanitized_file_name, created_at').eq('user_id', user.id).order('created_at', { ascending: false }).limit(50)
      ]);
      if (txRes.status === 'fulfilled' && txRes.value.data) existingTransactions = txRes.value.data;
      if (impRes.status === 'fulfilled' && impRes.value.data) existingImports = impRes.value.data;
    } catch {
      // Proceed cleanly without DB duplicate context when signed out / demo mode
    }
    return { existingTransactions, existingImports };
  }

  function showStep1Alert(message, isError = false) {
    const box = document.getElementById('uploadStep1Alert');
    const msg = document.getElementById('uploadStep1AlertMsg');
    if (!box || !msg) return;
    msg.textContent = message;
    box.style.display = 'flex';
    box.style.background = isError ? 'rgba(239, 68, 68, 0.14)' : 'rgba(245, 158, 11, 0.14)';
    box.style.borderColor = isError ? 'rgba(239, 68, 68, 0.38)' : 'rgba(245, 158, 11, 0.38)';
    box.style.color = isError ? '#fca5a5' : '#fcd34d';
  }

  function clearStep1Alert() {
    const box = document.getElementById('uploadStep1Alert');
    if (box) box.style.display = 'none';
  }

  async function processFile(file, opts = {}) {
    currentFile = file;
    clearStep1Alert();
    const filenameEl = document.getElementById('uploadLoadingFilename');
    if (filenameEl) filenameEl.textContent = file.name;
    const headEl = document.getElementById('uploadStageHeadline');
    if (headEl) headEl.textContent = opts.password ? 'Decrypting & reading statement…' : 'Reading & validating document…';
    renderStageList('reading');
    showStep('uploadStepLoading');

    // Yield one paint frame so the loading animation renders before CPU-heavy decryption/parsing starts
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));

    try {
      if (typeof StatementParser === 'undefined') {
        throw new Error('Statement parser engine is not loaded.');
      }

      const dupCtx = await fetchDuplicateContext();
      const result = await StatementParser.parseStatement(file, opts.password || '', {
        forcedBankId: opts.forcedBankId || null,
        manualMapping: opts.manualMapping || null,
        runOcr: Boolean(opts.runOcr),
        existingTransactions: dupCtx.existingTransactions,
        existingImports: dupCtx.existingImports,
        onStage: (key, label) => {
          const head = document.getElementById('uploadStageHeadline');
          if (head && label) head.textContent = label;
          renderStageList(key === 'ocr' ? 'extracting' : key);
        }
      });

      const rows = Array.isArray(result) ? result : (result.transactions || []);
      const bank = result.bank || rows.bank || null;

      if (rows.length === 0 && result.diagnostics?.needsManualMapping && result.rawPreview?.length > 0) {
        renderColumnMapper(result.rawPreview);
        showToast('Could not auto-detect columns — please map them manually.', 'info');
        return;
      }

      if (!rows || rows.length === 0) {
        const msg = 'No valid transactions could be found in this file. Please upload a bank statement PDF, CSV, or Excel file.';
        showStep('uploadStep1');
        showStep1Alert(msg, false);
        showToast(msg, 'warning');
        return;
      }

      parseResult = result;
      parsedRows = rows.map(r => ({ ...r, _selected: r._selected !== false }));
      detectedBankInfo = bank;
      currentFilterTab = 'all';
      currentSearchQuery = '';

      populateBankOverrideDropdown();
      populateBulkCategories();
      showStep('uploadStep2');
      renderReviewTable();

      const bankDisplay = bank?.name ? ` (${bank.name})` : '';
      showToast(`Parsed ${rows.length} transaction${rows.length === 1 ? '' : 's'}${bankDisplay}.`, 'success');
    } catch (err) {
      if (err?.isPasswordProtected) {
        showStep('uploadStepPassword');
        const errBox = document.getElementById('statementPasswordError');
        if (errBox) {
          if (err.isIncorrectPassword) {
            errBox.textContent = 'Incorrect password. Please check and try again.';
            errBox.style.display = 'block';
          } else {
            errBox.style.display = 'none';
          }
        }
        const pwdInput = document.getElementById('statementPasswordInput');
        if (pwdInput) { pwdInput.value = ''; pwdInput.focus(); }
        return;
      }

      if (err?.isScannedPdf) {
        showStep('uploadStepScanned');
        return;
      }

      const errMsg = err?.message || 'Failed to parse statement.';
      showStep('uploadStep1');
      showStep1Alert(errMsg, true);
      showToast(errMsg, 'error');
    }
  }

  async function handleBulkSubmit() {
    const selectedRows = parsedRows.filter(r => r._selected !== false && !r._editing);
    if (selectedRows.length === 0) {
      showToast('No transactions selected for import.', 'warning');
      return;
    }

    const btn = document.getElementById('finalConfirmImportBtn');
    const origText = btn?.textContent;

    try {
      const client = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
      if (!client) { showToast('Supabase client not available.', 'error'); return; }
      const user = typeof getCurrentUser === 'function' ? await getCurrentUser() : null;
      if (!user) { showToast('Please sign in to save transactions.', 'error'); return; }

      if (btn) { btn.disabled = true; btn.textContent = `Importing ${selectedRows.length} transactions…`; }

      let statementImportId = null;
      const meta = parseResult?.metadata || {};
      const val = parseResult?.validation || {};

      // 1. Try creating statement_imports record (graceful fallback if schema extension absent)
      try {
        const { data: impData, error: impErr } = await client
          .from('statement_imports')
          .insert({
            user_id: user.id,
            sanitized_file_name: parseResult?.filename || currentFile?.name || 'statement',
            file_hash: parseResult?.fileHash || 'unknown',
            bank_id: detectedBankInfo?.code || 'generic',
            bank_name: detectedBankInfo?.name || 'Indian Bank Statement',
            account_type: detectedBankInfo?.accountType || 'savings',
            statement_start_date: meta.statementPeriod?.startDate || null,
            statement_end_date: meta.statementPeriod?.endDate || null,
            opening_balance: val.reportedOpeningPaise !== null && val.reportedOpeningPaise !== undefined ? val.reportedOpeningPaise / 100 : null,
            closing_balance: val.reportedClosingPaise !== null && val.reportedClosingPaise !== undefined ? val.reportedClosingPaise / 100 : null,
            total_debits: (val.totalDebitsPaise || 0) / 100,
            total_credits: (val.totalCreditsPaise || 0) / 100,
            extracted_count: parsedRows.length,
            imported_count: selectedRows.length,
            skipped_duplicate_count: parsedRows.length - selectedRows.length,
            parser_name: parseResult?.diagnostics?.parserName || 'StatementParser',
            parser_version: parseResult?.diagnostics?.parserVersion || '2.0.0',
            validation_status: parseResult?.confidence?.level || 'review',
            import_status: 'completed',
            diagnostics: {
              layout: parseResult?.layout || null,
              strategy: parseResult?.diagnostics?.extractionStrategy || null,
              durationMs: parseResult?.diagnostics?.durationMs || null
            }
          })
          .select('id')
          .single();

        if (!impErr && impData?.id) {
          statementImportId = impData.id;
        }
      } catch {
        // Fallback silently if statement_imports table is not present
      }

      const fullInsertRows = selectedRows.map(r => ({
        user_id: user.id,
        type: r.type,
        amount: r.amount,
        category: r.category,
        transaction_date: r.date,
        description: r.description || '',
        statement_import_id: statementImportId,
        value_date: r.value_date || null,
        reference_number: r.reference_number || null,
        original_description: r.original_description || r._original || null,
        payment_method: r.payment_method || null,
        duplicate_fingerprint: r.duplicate_fingerprint || null
      }));

      let insertErr = null;
      const res1 = await client.from('transactions').insert(fullInsertRows);
      insertErr = res1.error;

      // Graceful fallback to core columns if migration columns are missing
      if (insertErr) {
        const coreRows = selectedRows.map(r => ({
          user_id: user.id,
          type: r.type,
          amount: r.amount,
          category: r.category,
          transaction_date: r.date,
          description: r.description || ''
        }));
        const res2 = await client.from('transactions').insert(coreRows);
        if (res2.error) throw res2.error;
      }

      showToast(`Imported ${selectedRows.length} transaction${selectedRows.length === 1 ? '' : 's'} into Coinsight!`, 'success');
      closeUploadModal();

      if (typeof loadTransactions === 'function') {
        await loadTransactions({ force: true });
      }
      window.dispatchEvent(new CustomEvent('coinsight:refresh'));

      checkAndPromptSubscriptions(selectedRows, client, user);
    } catch (err) {
      console.error('[Coinsight] Bulk import error:', err);
      showToast('Failed to import transactions: ' + (err.message || err), 'error');
    } finally {
      if (btn) { btn.disabled = false; if (origText) btn.textContent = origText; }
    }
  }

  async function loadImportHistory() {
    const listEl = document.getElementById('uploadHistoryList');
    if (!listEl) return;
    listEl.innerHTML = `<p style="color: var(--text-secondary); font-size: 0.85rem;">Loading import history…</p>`;

    try {
      const client = typeof getSupabaseClient === 'function' ? getSupabaseClient() : null;
      const user = typeof getCurrentUser === 'function' ? await getCurrentUser() : null;
      if (!client || !user) {
        listEl.innerHTML = `<p style="color: var(--text-secondary); font-size: 0.85rem;">Sign in to view statement import history.</p>`;
        return;
      }

      const { data, error } = await client
        .from('statement_imports')
        .select('id, sanitized_file_name, bank_name, account_type, statement_start_date, statement_end_date, imported_count, skipped_duplicate_count, import_status, validation_status, parser_version, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) throw error;
      if (!data || data.length === 0) {
        listEl.innerHTML = `<p style="color: var(--text-secondary); font-size: 0.85rem;">No statement imports recorded yet.</p>`;
        return;
      }

      listEl.innerHTML = data.map(imp => {
        const isRolledBack = imp.import_status === 'rolled_back';
        const period = imp.statement_start_date && imp.statement_end_date
          ? `${formatReviewDate(imp.statement_start_date)} – ${formatReviewDate(imp.statement_end_date)}`
          : 'Period unavailable';
        const created = new Date(imp.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

        return `
          <div class="upload-history-card">
            <div class="upload-history-meta">
              <div class="upload-history-title">
                <span>${escapeHtml(imp.bank_name)}</span>
                <span class="badge ${isRolledBack ? 'badge-expense' : 'badge-income'}">${isRolledBack ? 'Rolled Back' : 'Completed'}</span>
                <span class="badge badge-category">${imp.imported_count} imported</span>
              </div>
              <div class="upload-history-sub">
                ${escapeHtml(imp.sanitized_file_name)} • ${escapeHtml(period)} • ${escapeHtml(created)} • v${escapeHtml(imp.parser_version || '2.0.0')}
              </div>
            </div>
            <div>
              ${isRolledBack
                ? `<span style="font-size: 0.76rem; color: var(--text-muted);">Transactions removed</span>`
                : `<button type="button" class="btn btn-secondary btn-sm history-rollback-btn" data-import-id="${escapeAttr(imp.id)}" data-count="${imp.imported_count}">Undo Import</button>`
              }
            </div>
          </div>
        `;
      }).join('');

      listEl.querySelectorAll('.history-rollback-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const importId = btn.dataset.importId;
          const cnt = btn.dataset.count;
          if (!confirm(`Undo this import? Only the ${cnt} transaction(s) added by this statement import will be removed.`)) {
            return;
          }
          btn.disabled = true;
          btn.textContent = 'Undoing…';
          try {
            const { data: deletedCount, error: rpcErr } = await client.rpc('rollback_statement_import', { p_import_id: importId });
            if (rpcErr) throw rpcErr;
            showToast(`Rolled back ${deletedCount ?? cnt} transaction(s) safely.`, 'success');
            window.dispatchEvent(new CustomEvent('coinsight:refresh'));
            if (typeof loadTransactions === 'function') await loadTransactions({ force: true });
            await loadImportHistory();
          } catch (err) {
            showToast('Rollback failed: ' + (err.message || err), 'error');
            btn.disabled = false;
            btn.textContent = 'Undo Import';
          }
        });
      });
    } catch (err) {
      listEl.innerHTML = `<p style="color: var(--text-secondary); font-size: 0.85rem;">Import history unavailable: ${escapeHtml(err.message || 'Check database migration')}</p>`;
    }
  }

  // ─── Subscriptions Detection & Confirmation Prompt ───
  async function checkAndPromptSubscriptions(importedRows, client, user) {
    if (!window.StatementParser || typeof window.StatementParser.detectSubscriptions !== 'function') return;
    try {
      let historicalTxs = [];
      try {
        const { data: hist } = await client
          .from('transactions')
          .select('amount, category, transaction_date, description, type')
          .eq('user_id', user.id)
          .eq('type', 'expense')
          .order('transaction_date', { ascending: false })
          .limit(300);
        if (hist) historicalTxs = hist;
      } catch {}

      const detected = window.StatementParser.detectSubscriptions(importedRows, historicalTxs);
      if (!detected || detected.length === 0) return;

      let existingSubs = [];
      try {
        const { data: subs } = await client.from('subscriptions').select('name').eq('user_id', user.id);
        if (subs) existingSubs = subs;
      } catch {}

      const existingNames = new Set(existingSubs.map(s => (s.name || '').trim().toLowerCase()));
      const newCandidates = detected.filter(cand => {
        const cName = (cand.name || '').trim().toLowerCase();
        if (existingNames.has(cName)) return false;
        return !Array.from(existingNames).some(ex => cName.includes(ex) || ex.includes(cName));
      });
      if (newCandidates.length === 0) return;

      setTimeout(() => openDetectedSubscriptionsModal(newCandidates, client, user), 400);
    } catch {}
  }

  let detectedSubsModalEl = null;
  function closeDetectedSubsModal() {
    if (detectedSubsModalEl) {
      detectedSubsModalEl.classList.remove('active');
      setTimeout(() => { detectedSubsModalEl?.remove(); detectedSubsModalEl = null; }, 250);
    }
  }

  function openDetectedSubscriptionsModal(candidates, client, user) {
    closeDetectedSubsModal();
    detectedSubsModalEl = document.createElement('div');
    detectedSubsModalEl.id = 'detectedSubsModal';
    detectedSubsModalEl.className = 'modal-overlay upload-modal-overlay active';
    const selectedIndices = new Set(candidates.map((_, i) => i));

    const cardsHtml = candidates.map((cand, idx) => {
      const logoUrl = typeof getSubscriptionLogo === 'function' ? getSubscriptionLogo(cand) : '/assets/subscriptions/default-subscription.svg';
      const formattedAmount = Number(cand.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const formattedDate = formatReviewDate(cand.next_billing_date);
      return `
        <div class="sub-detect-card selected" data-idx="${idx}">
          <input type="checkbox" class="sub-detect-checkbox" data-idx="${idx}" checked>
          <div class="sub-detect-badge-circle" style="background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); padding: 5px;">
            <img src="${logoUrl}" alt="${escapeHtml(cand.name)}" style="width:100%;height:100%;object-fit:contain;" loading="lazy" onerror="this.src='/assets/subscriptions/default-subscription.svg'">
          </div>
          <div class="sub-detect-info">
            <div class="sub-detect-name"><span>${escapeHtml(cand.name)}</span></div>
            <div class="sub-detect-reason">${escapeHtml(cand.reason || 'Recurring commitment')} • Next: ${formattedDate}</div>
          </div>
          <div class="sub-detect-pricing">
            <div class="sub-detect-amount">₹${formattedAmount}</div>
            <div class="sub-detect-cycle">/${escapeHtml(cand.billing_cycle || 'monthly')}</div>
          </div>
        </div>
      `;
    }).join('');

    detectedSubsModalEl.innerHTML = `
      <div class="modal-box sub-detect-modal-box">
        <div class="modal-header">
          <h3 class="modal-title">Subscriptions Detected</h3>
          <button type="button" class="modal-close" id="detectedSubsModalClose">&times;</button>
        </div>
        <div class="modal-body" style="padding: 1.25rem 1.5rem;">
          <div class="sub-detect-list" id="detectedSubsList">${cardsHtml}</div>
          <div class="sub-detect-footer">
            <button type="button" class="btn btn-secondary btn-sm" id="skipDetectedSubsBtn">Skip</button>
            <button type="button" class="btn btn-primary btn-sm" id="confirmTrackSubsBtn">Track Selected (${selectedIndices.size})</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(detectedSubsModalEl);
    const listEl = detectedSubsModalEl.querySelector('#detectedSubsList');
    const confirmBtn = detectedSubsModalEl.querySelector('#confirmTrackSubsBtn');

    listEl?.addEventListener('click', (e) => {
      const card = e.target.closest('.sub-detect-card');
      if (!card) return;
      const idx = parseInt(card.dataset.idx, 10);
      const cb = card.querySelector('.sub-detect-checkbox');
      if (e.target !== cb) cb.checked = !cb.checked;
      if (cb.checked) { selectedIndices.add(idx); card.classList.add('selected'); }
      else { selectedIndices.delete(idx); card.classList.remove('selected'); }
      if (confirmBtn) {
        confirmBtn.disabled = selectedIndices.size === 0;
        confirmBtn.textContent = `Track Selected (${selectedIndices.size})`;
      }
    });

    detectedSubsModalEl.querySelector('#detectedSubsModalClose')?.addEventListener('click', closeDetectedSubsModal);
    detectedSubsModalEl.querySelector('#skipDetectedSubsBtn')?.addEventListener('click', closeDetectedSubsModal);

    confirmBtn?.addEventListener('click', async () => {
      const chosen = candidates.filter((_, idx) => selectedIndices.has(idx));
      if (chosen.length === 0) { closeDetectedSubsModal(); return; }
      confirmBtn.disabled = true;
      try {
        const toInsert = chosen.map(cand => ({
          user_id: user.id,
          name: cand.name,
          amount: parseFloat(cand.amount),
          currency: cand.currency || 'INR',
          billing_cycle: cand.billing_cycle || 'monthly',
          category: 'Subscriptions',
          payment_method: 'Auto-Debit / Statement',
          next_billing_date: cand.next_billing_date,
          start_date: cand.last_transaction_date || new Date().toISOString().split('T')[0],
          status: 'active',
          auto_create_transaction: true,
          reminder_days_before: 3,
          brand_color: cand.brand_color || '#6366f1',
          description: `Detected from statement (${cand.reason || 'Recurring'})`
        }));
        const { error } = await client.from('subscriptions').insert(toInsert);
        if (error) throw error;
        showToast(`Added ${toInsert.length} subscription(s) to your tracker!`, 'success');
        closeDetectedSubsModal();
        window.dispatchEvent(new CustomEvent('coinsight:refresh'));
      } catch (err) {
        showToast('Failed to save subscriptions: ' + (err.message || err), 'error');
        confirmBtn.disabled = false;
      }
    });
  }

  function showToast(message, type = 'info') {
    document.querySelectorAll('.upload-toast').forEach(t => t.remove());
    const toast = document.createElement('div');
    toast.className = `upload-toast upload-toast-${type}`;
    toast.innerHTML = `<span class="upload-toast-msg">${escapeHtml(message)}</span><button class="upload-toast-close" aria-label="Dismiss">&times;</button>`;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('visible'));
    toast.querySelector('.upload-toast-close')?.addEventListener('click', () => toast.remove());
    setTimeout(() => toast.remove(), 5000);
  }

  function formatReviewDate(dateStr) {
    if (!dateStr) return '—';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-');
      return `${parseInt(d, 10)} ${months[parseInt(m, 10) - 1]} ${y}`;
    }
    return dateStr;
  }

  function truncateStr(str, max) {
    if (!str) return '';
    return str.length > max ? str.substring(0, max) + '...' : str;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function escapeAttr(str) { return escapeHtml(str); }
  function initTransactionTable() {}

  window.openStatementUploadModal = openUploadModal;
  window.closeStatementUploadModal = closeUploadModal;
  window.openDetectedSubscriptionsModal = openDetectedSubscriptionsModal;
  window.closeDetectedSubscriptionsModal = closeDetectedSubsModal;
  window.initTransactionTable = initTransactionTable;
})();
