/**
 * CoinSight — Duplicate Transaction Prevention & Fingerprinting
 *
 * Prevents:
 * - Re-uploading the exact same statement file (by SHA-256 fileHash)
 * - Double-importing overlapping statement date ranges
 * - Duplicate extraction artifacts within the same statement
 *
 * Preserves legitimate identical-looking same-day transactions (e.g., two separate
 * ₹100 UPI transfers on the same day get distinct occurrence indices or ref numbers).
 */

function normalizeFingerprintDesc(desc) {
  return String(desc || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .trim()
    .slice(0, 64);
}

/**
 * Generates deterministic base key (without occurrence index) + full fingerprint.
 */
export function buildBaseSignature(tx) {
  const date = tx.transaction_date || tx.date || '';
  const amountPaise = Number.isInteger(tx.amount_paise)
    ? tx.amount_paise
    : Math.round((parseFloat(tx.amount) || 0) * 100);
  const type = tx.type === 'income' ? 'income' : 'expense';
  const ref = tx.reference_number ? String(tx.reference_number).trim().toLowerCase() : '';
  const descKey = normalizeFingerprintDesc(tx.original_description || tx.description);
  const identity = ref ? `ref:${ref}` : `desc:${descKey}`;
  return `${date}|${amountPaise}|${type}|${identity}`;
}

/**
 * Builds fallback loose key (date + amount + type + cleaned desc) when existing DB
 * records don't have reference_number stored yet.
 */
function buildLooseKey(tx) {
  const date = tx.transaction_date || tx.date || '';
  const amountPaise = Number.isInteger(tx.amount_paise)
    ? tx.amount_paise
    : Math.round((parseFloat(tx.amount) || 0) * 100);
  const type = tx.type === 'income' ? 'income' : 'expense';
  const desc = normalizeFingerprintDesc(tx.description);
  return `${date}|${amountPaise}|${type}|${desc}`;
}

export function detectDuplicates(transactions, {
  fileHash = null,
  existingImports = [],
  existingTransactions = []
} = {}) {
  const sameFileImport = fileHash
    ? (existingImports || []).find(imp => imp.file_hash === fileHash && imp.import_status !== 'rolled_back')
    : null;

  // Count occurrences in existing DB transactions so legitimate N identical same-day
  // payments are matched 1-to-1 rather than collapsing all N!
  const existingFpCounts = new Map();
  const existingLooseCounts = new Map();

  for (const ex of existingTransactions || []) {
    if (ex.duplicate_fingerprint) {
      existingFpCounts.set(ex.duplicate_fingerprint, (existingFpCounts.get(ex.duplicate_fingerprint) || 0) + 1);
    }
    const loose = buildLooseKey(ex);
    existingLooseCounts.set(loose, (existingLooseCounts.get(loose) || 0) + 1);
  }

  const seenInBatchCounts = new Map();
  const seenPageRowKeys = new Set();

  let exactDuplicateCount = 0;
  let possibleDuplicateCount = 0;

  for (const tx of transactions) {
    const baseSig = buildBaseSignature(tx);
    const occIdx = seenInBatchCounts.get(baseSig) || 0;
    seenInBatchCounts.set(baseSig, occIdx + 1);

    const fingerprint = `${baseSig}#${occIdx}`;
    tx.duplicate_fingerprint = fingerprint;

    // 1. Check exact extraction artifact (same page, row, date, amount, and balance)
    const artifactKey = `${tx.source_page}|${tx.source_row}|${baseSig}|${tx.balance_paise ?? ''}`;
    if (tx.source_row > 0 && seenPageRowKeys.has(artifactKey)) {
      tx.duplicate_status = 'exact';
      tx._selected = false;
      tx.warnings.push('Duplicate extraction row within statement — deselected.');
      exactDuplicateCount++;
      continue;
    }
    seenPageRowKeys.add(artifactKey);

    // 2. Check against existing DB transactions by exact fingerprint
    const fpCount = existingFpCounts.get(fingerprint) || 0;
    if (fpCount > 0) {
      existingFpCounts.set(fingerprint, fpCount - 1);
      tx.duplicate_status = 'exact';
      tx._selected = false;
      tx.warnings.push('Already imported previously (exact match) — deselected by default.');
      exactDuplicateCount++;
      continue;
    }

    // 3. Check loose match (existing manual/legacy transactions without fingerprint)
    const loose = buildLooseKey(tx);
    const looseCount = existingLooseCounts.get(loose) || 0;
    if (looseCount > 0) {
      existingLooseCounts.set(loose, looseCount - 1);
      tx.duplicate_status = 'possible';
      tx._selected = false;
      tx.warnings.push('Possible duplicate of an existing transaction on the same date & amount.');
      possibleDuplicateCount++;
      continue;
    }

    tx.duplicate_status = 'none';
  }

  return {
    isReusedFile: Boolean(sameFileImport),
    previousImport: sameFileImport || null,
    exactDuplicateCount,
    possibleDuplicateCount
  };
}
