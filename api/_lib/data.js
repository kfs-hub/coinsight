/**
 * VaultWealth Assistant — Data-source abstraction & demo-mode sanitizer.
 *
 * Unifies real Supabase RLS-scoped fetches (memoized per request) and
 * client-supplied sample demo data behind a single async interface.
 */
const { fetchTransactions, fetchSubscriptions } = require('./supabase');

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TYPES = new Set(['income', 'expense']);
const VALID_CYCLES = new Set(['weekly', 'monthly', 'quarterly', 'yearly', 'custom']);
const VALID_STATUSES = new Set(['active', 'paused', 'cancelled', 'expired']);

const MAX_DEMO_TX = 2000;
const MAX_DEMO_SUBS = 50;
const MAX_AMOUNT = 1e8;

/**
 * Pure filter + descending date sort matching Supabase query semantics.
 * @param {Array<object>} rows
 * @param {{ start?: string, end?: string, type?: string, category?: string }} filters
 */
function filterRows(rows, filters = {}) {
  if (!Array.isArray(rows)) return [];
  const { start, end, type, category } = filters || {};
  return rows
    .filter(r => {
      if (!r || typeof r.transaction_date !== 'string') return false;
      if (start && r.transaction_date < start) return false;
      if (end && r.transaction_date > end) return false;
      if (type && r.type !== type) return false;
      if (category && r.category !== category) return false;
      return true;
    })
    .sort((a, b) => (b.transaction_date > a.transaction_date ? 1 : b.transaction_date < a.transaction_date ? -1 : 0));
}

/**
 * Validates and caps client-supplied demo data so untrusted payloads cannot
 * bloat tool responses or inject unexpected shapes.
 */
function sanitizeDemo(demoData) {
  if (!demoData || typeof demoData !== 'object') return null;

  const rawTx = Array.isArray(demoData.transactions) ? demoData.transactions.slice(0, MAX_DEMO_TX) : [];
  const transactions = [];
  for (let i = 0; i < rawTx.length; i++) {
    const t = rawTx[i];
    if (!t || typeof t !== 'object') continue;
    if (!VALID_TYPES.has(t.type)) continue;
    const amount = Number(t.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) continue;
    if (typeof t.transaction_date !== 'string' || !ISO_DATE.test(t.transaction_date)) continue;
    if (typeof t.category !== 'string' || !t.category.trim()) continue;
    transactions.push({
      id: typeof t.id === 'string' && t.id ? t.id.slice(0, 64) : `demo_tx_${i + 1}`,
      type: t.type,
      amount,
      category: t.category.trim().slice(0, 40),
      description: typeof t.description === 'string' ? t.description.slice(0, 120) : '',
      transaction_date: t.transaction_date
    });
  }

  const rawSubs = Array.isArray(demoData.subscriptions) ? demoData.subscriptions.slice(0, MAX_DEMO_SUBS) : [];
  const subscriptions = [];
  for (const s of rawSubs) {
    if (!s || typeof s !== 'object') continue;
    const name = typeof s.name === 'string' ? s.name.trim().slice(0, 60) : '';
    if (!name) continue;
    const amount = Number(s.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) continue;
    const cycle = VALID_CYCLES.has(s.billing_cycle) ? s.billing_cycle : 'monthly';
    const rawDays = Number(s.custom_cycle_days);
    const customDays = Number.isInteger(rawDays) && rawDays > 0 ? Math.min(rawDays, 3650) : null;
    const nextDate = typeof s.next_billing_date === 'string' && ISO_DATE.test(s.next_billing_date)
      ? s.next_billing_date
      : null;
    subscriptions.push({
      name,
      amount,
      billing_cycle: cycle,
      custom_cycle_days: customDays,
      category: typeof s.category === 'string' && s.category.trim() ? s.category.trim().slice(0, 40) : 'Subscriptions',
      payment_method: typeof s.payment_method === 'string' ? s.payment_method.slice(0, 40) : '',
      next_billing_date: nextDate,
      status: VALID_STATUSES.has(s.status) ? s.status : 'active'
    });
  }

  return { transactions, subscriptions };
}

/**
 * Creates a request-scoped data source.
 * @param {{ token?: string, demo?: { transactions: Array, subscriptions: Array } | null }} opts
 */
function createDataSource({ token, demo } = {}) {
  const isDemo = Boolean(demo);
  const txCache = new Map();
  let subsPromise = null;

  return {
    isDemo,
    async transactions(filters = {}) {
      if (isDemo) {
        return filterRows(demo.transactions, filters);
      }
      const key = JSON.stringify(filters || {});
      if (!txCache.has(key)) {
        txCache.set(key, fetchTransactions(token, filters));
      }
      return txCache.get(key);
    },
    async subscriptions() {
      if (isDemo) {
        return demo.subscriptions;
      }
      if (!subsPromise) {
        subsPromise = fetchSubscriptions(token);
      }
      return subsPromise;
    }
  };
}

module.exports = { filterRows, sanitizeDemo, createDataSource };
