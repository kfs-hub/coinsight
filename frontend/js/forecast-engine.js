/**
 * Coinsight — Expense Forecast Engine
 * ---------------------------------------------------------------------------
 * Pure, dependency-free ES module (works in the browser and in Node >= 18).
 * It lives in frontend/js/ so Vercel actually deploys it (outputDirectory is
 * `frontend`). Tests and the sample-data generator live in /ml.
 *
 * What it does
 *   1. Aggregates expenses into calendar months and FILLS EMPTY MONTHS with 0
 *      (the old code treated a skipped month as if it did not exist).
 *   2. Drops the current, still-incomplete month so it can't drag the trend.
 *   3. Fits three small models — OLS, Theil–Sen (outlier-robust) and Holt
 *      (exponential smoothing with trend) — and picks the one with the lowest
 *      walk-forward backtest error.
 *   4. Returns a proper 95% prediction interval (Student-t), a backtested
 *      MAE/MAPE, a confidence label, and a relative (scale-free) trend label.
 *   5. Forecasts every category separately and sums them as a cross-check.
 */

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Minimum number of COMPLETE months needed to forecast. */
export const MIN_MONTHS = 3;

/** Number of recent months used to predict next month. */
export const FORECAST_WINDOW = 3;

/** Two-sided 95% Student-t critical values, df = 1..30. */
const T_95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228,
  2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086,
  2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042
];
export function tCritical95(df) {
  if (df < 1) return T_95[0];
  if (df <= 30) return T_95[df - 1];
  return df <= 120 ? 1.98 : 1.96;
}

// ── Small helpers ───────────────────────────────────────────────────────────
const sum = (a) => a.reduce((s, v) => s + v, 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function formatMonthLabel(ym) {
  const [year, month] = ym.split('-');
  return `${MONTH_NAMES[parseInt(month, 10) - 1]} ${year}`;
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function nextMonthKey(ym) {
  const [y, m] = ym.split('-').map(Number);
  return monthKey(new Date(y, m, 1)); // JS month is 0-based, so `m` is already "next"
}

/** Every 'YYYY-MM' from first to last inclusive. */
function monthRange(first, last) {
  const out = [];
  let k = first;
  while (k <= last) {
    out.push(k);
    k = nextMonthKey(k);
    if (out.length > 600) break; // safety net against bad data
  }
  return out;
}

// ── Aggregation ─────────────────────────────────────────────────────────────

/**
 * Turns raw transactions into a gap-free monthly series.
 * @param {Array} transactions  rows with { type, amount, transaction_date, category? }
 * @param {Object} [opts]
 * @param {Date}   [opts.now]            injectable clock (for tests)
 * @param {boolean}[opts.dropPartial]    drop the current incomplete month (default true)
 * @param {Function}[opts.filter]        extra row filter, e.g. by category
 * @returns {{keys:string[], values:number[], droppedPartialMonth:string|null}}
 */
export function buildMonthlySeries(transactions, opts = {}) {
  const now = opts.now || new Date();
  const dropPartial = opts.dropPartial !== false;
  const extra = opts.filter || (() => true);

  const totals = {};
  for (const t of transactions || []) {
    if (!t || t.type !== 'expense' || !extra(t)) continue;
    const amt = parseFloat(t.amount);
    const ym = String(t.transaction_date || '').substring(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || !Number.isFinite(amt)) continue;
    totals[ym] = (totals[ym] || 0) + amt;
  }

  let keys = Object.keys(totals).sort();
  if (!keys.length) return { keys: [], values: [], droppedPartialMonth: null };

  // Drop the current month if it isn't over yet.
  let droppedPartialMonth = null;
  const currentKey = monthKey(now);
  const lastDayOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const monthIsOver = now.getDate() >= lastDayOfMonth;
  if (dropPartial && keys[keys.length - 1] === currentKey && !monthIsOver) {
    droppedPartialMonth = currentKey;
    keys = keys.filter((k) => k !== currentKey);
    if (!keys.length) return { keys: [], values: [], droppedPartialMonth };
  }

  // Fill gaps with 0 so x really is "months since start".
  const full = monthRange(keys[0], keys[keys.length - 1]);
  return { keys: full, values: full.map((k) => totals[k] || 0), droppedPartialMonth };
}

// ── Models ──────────────────────────────────────────────────────────────────
// Each model: fit(Y) -> { predict(h) (h = steps ahead of last point, h>=1),
//                         fitted: number[], label, slope, equation }

function fitOLS(Y) {
  const n = Y.length;
  const X = Y.map((_, i) => i + 1);
  const mx = mean(X), my = mean(Y);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (X[i] - mx) * (Y[i] - my);
    sxx += (X[i] - mx) ** 2;
  }
  const b1 = sxx ? sxy / sxx : 0;
  const b0 = my - b1 * mx;
  return {
    name: 'ols', label: 'Linear (OLS)',
    slope: b1, intercept: b0, sxx, meanX: mx,
    fitted: X.map((x) => b0 + b1 * x),
    predict: (h) => b0 + b1 * (n + h),
    equation: `ŷ = ${b0.toFixed(1)} ${b1 < 0 ? '−' : '+'} ${Math.abs(b1).toFixed(1)}·X`
  };
}

function fitTheilSen(Y) {
  const n = Y.length;
  const slopes = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) slopes.push((Y[j] - Y[i]) / (j - i));
  const b1 = median(slopes);
  const b0 = median(Y.map((y, i) => y - b1 * (i + 1)));
  return {
    name: 'theil-sen', label: 'Robust linear (Theil–Sen)',
    slope: b1, intercept: b0,
    fitted: Y.map((_, i) => b0 + b1 * (i + 1)),
    predict: (h) => b0 + b1 * (n + h),
    equation: `ŷ = ${b0.toFixed(1)} ${b1 < 0 ? '−' : '+'} ${Math.abs(b1).toFixed(1)}·X (median slope)`
  };
}

function holtRun(Y, alpha, beta) {
  let level = Y[0];
  let trend = Y.length > 1 ? Y[1] - Y[0] : 0;
  const fitted = [Y[0]];
  let sse = 0;
  for (let i = 1; i < Y.length; i++) {
    const pred = level + trend;
    fitted.push(pred);
    sse += (Y[i] - pred) ** 2;
    const newLevel = alpha * Y[i] + (1 - alpha) * (level + trend);
    trend = beta * (newLevel - level) + (1 - beta) * trend;
    level = newLevel;
  }
  return { level, trend, fitted, sse };
}

function fitHolt(Y) {
  let best = null;
  for (let a = 0.1; a <= 0.91; a += 0.1) {
    for (let b = 0.1; b <= 0.91; b += 0.1) {
      const run = holtRun(Y, a, b);
      if (!best || run.sse < best.run.sse) best = { a, b, run };
    }
  }
  const { level, trend, fitted } = best.run;
  return {
    name: 'holt', label: 'Exponential smoothing (Holt)',
    slope: trend, intercept: level,
    fitted,
    predict: (h) => level + h * trend,
    equation: `ŷ = L + h·T  (L=${level.toFixed(0)}, T=${trend.toFixed(0)}, α=${best.a.toFixed(1)}, β=${best.b.toFixed(1)})`
  };
}

const MODELS = { ols: fitOLS, 'theil-sen': fitTheilSen, holt: fitHolt };

/**
 * Walk-forward backtest: train on preceding window (up to 3 months), predict next month.
 */
function backtest(Y, fit, minTrain = 3) {
  const errors = [];
  const pct = [];
  for (let k = minTrain; k < Y.length; k++) {
    const train = k >= 3 ? Y.slice(k - 3, k) : Y.slice(0, k);
    const pred = Math.max(0, fit(train).predict(1));
    const err = Y[k] - pred;
    errors.push(err);
    if (Y[k] > 0) pct.push(Math.abs(err) / Y[k]);
  }
  if (errors.length === 0 && Y.length === 3) {
    const train = Y.slice(0, 2);
    const pred = Math.max(0, fit(train).predict(1));
    const err = Y[2] - pred;
    errors.push(err);
    if (Y[2] > 0) pct.push(Math.abs(err) / Y[2]);
  }
  return {
    folds: errors.length,
    errors,
    mae: errors.length ? mean(errors.map(Math.abs)) : null,
    rmse: errors.length ? Math.sqrt(mean(errors.map((e) => e * e))) : null,
    mape: pct.length ? mean(pct) * 100 : null
  };
}

function inSampleStats(Y, fitted) {
  const my = mean(Y);
  let ssTot = 0, ssRes = 0, abs = 0;
  for (let i = 0; i < Y.length; i++) {
    ssTot += (Y[i] - my) ** 2;
    ssRes += (Y[i] - fitted[i]) ** 2;
    abs += Math.abs(Y[i] - fitted[i]);
  }
  return {
    r2: ssTot ? 1 - ssRes / ssTot : 0,
    mae: abs / Y.length,
    rse: Y.length > 2 ? Math.sqrt(ssRes / (Y.length - 2)) : 0
  };
}

/** Scale-free trend label: slope as a share of average monthly spend. */
export function classifyTrend(slope, avgSpend) {
  const rel = avgSpend > 0 ? slope / avgSpend : 0;
  if (rel > 0.02) return 'Increasing';
  if (rel < -0.02) return 'Decreasing';
  return 'Stable';
}

function confidenceLevel(n, rel) {
  // rel = backtest (or in-sample) MAE relative to mean spend
  if (n < 6) return 'Low';
  if (rel != null && rel > 0.35) return 'Low';
  if (n >= 12 && rel != null && rel < 0.15) return 'High';
  return 'Medium';
}

// ── Public API ──────────────────────────────────────────────────────────────

/**
 * Forecasts the next month from an array of monthly totals (oldest → newest).
 * Returns null if there are fewer than MIN_MONTHS values.
 * When fullSeries is provided, backtest folds evaluate across the full history.
 */
export function forecastSeries(Y, fullSeries = null) {
  const n = Y.length;
  if (n < MIN_MONTHS) return null;

  // Use full statement history if available to run rolling backtest folds,
  // otherwise evaluate on Y.
  const history = (fullSeries && fullSeries.length >= MIN_MONTHS) ? fullSeries : Y;
  const candidates = Object.entries(MODELS).map(([name, fit]) => ({ name, fit, bt: backtest(history, fit) }));
  const ols = candidates[0];
  let chosen = ols;
  if (ols.bt.folds >= 2 && ols.bt.mae != null) {
    const threshold = ols.bt.mae * 0.97; // must beat OLS by >3%
    for (const c of candidates.slice(1)) {
      if (c.bt.mae != null && c.bt.mae < threshold && c.bt.mae < chosen.bt.mae) {
        chosen = c;
      }
    }
  }

  const model = chosen.fit(Y);
  const stats = inSampleStats(Y, model.fitted);
  const raw = model.predict(1);
  const forecast = Math.max(0, raw);

  // 95% prediction interval
  let half;
  if (chosen.bt.folds >= 3) {
    half = tCritical95(chosen.bt.folds - 1) * chosen.bt.rmse; // honest out-of-sample spread
  } else if (model.name === 'ols' && n > 2 && model.sxx) {
    const x0 = n + 1;
    half = tCritical95(n - 2) * stats.rse * Math.sqrt(1 + 1 / n + (x0 - model.meanX) ** 2 / model.sxx);
  } else {
    half = tCritical95(Math.max(1, n - 2)) * stats.rse * 1.25;
  }
  if (Number.isFinite(half) && forecast > 0 && half > forecast * 1.5 && chosen.bt.folds < 3) {
    half = Math.min(half, Math.max(forecast * 0.5, stats.mae * 3));
  }

  const avg = mean(Y);
  const errMae = chosen.bt.mae != null ? chosen.bt.mae : stats.mae;
  const confidence = confidenceLevel(history.length, avg > 0 ? errMae / avg : null);

  return {
    model: model.name,
    modelLabel: model.label,
    equation: model.equation,
    forecast,
    lower: Math.max(0, forecast - half),
    upper: forecast + half,
    slope: model.slope,
    trendDirection: classifyTrend(model.slope, avg),
    fitted: model.fitted,
    r2InSample: stats.r2,
    maeInSample: stats.mae,
    backtest: { folds: chosen.bt.folds, mae: chosen.bt.mae, rmse: chosen.bt.rmse, mape: chosen.bt.mape },
    comparison: candidates.map((c) => ({ model: c.name, backtestMae: c.bt.mae })),
    confidence,
    months: n,
    average: avg
  };
}

/**
 * Full pipeline: transactions → monthly series → forecast (+ per-category).
 * Predicts next month specifically from the trailing 3 complete months.
 * @returns {null | Object}  null when there is not enough history.
 */
export function forecastFromTransactions(transactions, opts = {}) {
  const series = buildMonthlySeries(transactions, opts);
  const base = {
    monthsAvailable: series.keys.length,
    droppedPartialMonth: series.droppedPartialMonth,
    minMonths: MIN_MONTHS
  };
  if (series.keys.length < MIN_MONTHS) return { ...base, ok: false };

  // Predict only from the trailing 3 complete months
  const windowSize = opts.windowSize || FORECAST_WINDOW;
  const windowKeys = series.keys.slice(-windowSize);
  const windowValues = series.values.slice(-windowSize);

  const total = forecastSeries(windowValues, series.values);
  const lastKey = windowKeys[windowKeys.length - 1];
  const nextKey = nextMonthKey(lastKey);

  // Per-category forecasts (also predicting next month from the trailing 3 months)
  const cats = new Set();
  for (const t of transactions) if (t && t.type === 'expense') cats.add(t.category || 'Uncategorized');
  const byCategory = [];
  for (const cat of cats) {
    const s = buildMonthlySeries(transactions, {
      ...opts,
      filter: (t) => (t.category || 'Uncategorized') === cat
    });
    const fullAligned = series.keys.map((k) => {
      const i = s.keys.indexOf(k);
      return i >= 0 ? s.values[i] : 0;
    });
    const alignedWindow = windowKeys.map((k) => {
      const i = s.keys.indexOf(k);
      return i >= 0 ? s.values[i] : 0;
    });
    if (alignedWindow.filter((v) => v > 0).length === 0) continue;
    const f = forecastSeries(alignedWindow, fullAligned);
    if (f) byCategory.push({ category: cat, forecast: f.forecast, average: f.average, trend: f.trendDirection });
  }
  byCategory.sort((a, b) => b.forecast - a.forecast);

  return {
    ...base,
    ok: true,
    monthKeys: windowKeys,
    monthLabels: windowKeys.map(formatMonthLabel),
    actuals: windowValues,
    windowMonths: windowKeys.length,
    fullSeries: {
      keys: series.keys,
      labels: series.keys.map(formatMonthLabel),
      values: series.values
    },
    nextMonthKey: nextKey,
    nextMonthLabel: formatMonthLabel(nextKey),
    ...total,
    byCategory,
    categorySum: byCategory.length ? sum(byCategory.map((c) => c.forecast)) : null
  };
}
