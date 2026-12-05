/**
 * VaultWealth — Dynamic Financial Analytics & Smart Insights Engine
 * Phase 9 & 10: Real-time MoM Calculations, Category Distribution & Automated Rule-based Insights
 */

import {
  renderModernCategoryRankings,
  renderModernCashFlowGauge
} from './modern-visuals.js';
import { forecastFromTransactions, MIN_MONTHS } from './forecast-engine.js';

let mlForecastChartInstance = null;
let cachedAnalyticsTx = [];
let cachedAnalyticsSubs = [];

function onReady(fn) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fn);
  } else {
    fn();
  }
}

onReady(async () => {
  const user = await requireAuth();
  if (!user) return;

  await loadAnalyticsData({ user });

  window.addEventListener('vaultwealth:refresh', async () => {
    window.VaultCache?.clearAll();
    await loadAnalyticsData({ user, force: true });
  });
});

/**
 * Injects skeleton placeholders across all analytics widgets while fetching
 */
function renderAnalyticsSkeletons() {
  const momVal = document.getElementById('analyticMomValue');
  const momFoot = document.getElementById('analyticMomFooter');
  const topCat = document.getElementById('analyticTopCategory');
  const topFoot = document.getElementById('analyticTopCatFooter');
  const dailyAvg = document.getElementById('analyticDailyAvg');
  const dailyFoot = document.getElementById('analyticDailyAvgFooter');
  const forecastVal = document.getElementById('analyticForecastValue');
  const forecastFoot = document.getElementById('analyticForecastFooter');
  const subSpend = document.getElementById('analyticSubscriptionSpend');
  const subFoot = document.getElementById('analyticSubscriptionFooter');
  const catBarContainer = document.getElementById('categoryBarChartContainer');
  const cashflowContainer = document.getElementById('cashflowChartContainer');
  const mlPred = document.getElementById('mlPredictedAmount');
  const mlCi = document.getElementById('mlConfidenceRange');
  const mlSlope = document.getElementById('mlTrendSlope');
  const mlDir = document.getElementById('mlTrendDirection');
  const mlR2 = document.getElementById('mlR2Score');
  const mlMae = document.getElementById('mlMaeScore');
  const mlMonths = document.getElementById('mlMonthsCount');
  const mlSnippet = document.getElementById('mlEquationSnippet');
  const insightsContainer = document.getElementById('analyticsInsightsContainer');

  if (momVal) momVal.innerHTML = '<span class="skeleton skeleton-metric" style="width: 90px;"></span>';
  if (momFoot) momFoot.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 140px;"></span>';
  if (topCat) topCat.innerHTML = '<span class="skeleton skeleton-metric" style="width: 120px;"></span>';
  if (topFoot) topFoot.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 130px;"></span>';
  if (dailyAvg) dailyAvg.innerHTML = '<span class="skeleton skeleton-metric" style="width: 110px;"></span>';
  if (dailyFoot) dailyFoot.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 135px;"></span>';
  if (forecastVal) forecastVal.innerHTML = '<span class="skeleton skeleton-metric" style="width: 100px;"></span>';
  if (forecastFoot) forecastFoot.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 145px;"></span>';
  if (subSpend) subSpend.innerHTML = '<span class="skeleton skeleton-metric" style="width: 110px;"></span>';
  if (subFoot) subFoot.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 155px;"></span>';

  if (catBarContainer && window.SkeletonTemplates) {
    catBarContainer.innerHTML = window.SkeletonTemplates.chartBars();
  }
  if (cashflowContainer && window.SkeletonTemplates) {
    cashflowContainer.innerHTML = window.SkeletonTemplates.chartRadial();
  }

  if (mlPred) mlPred.innerHTML = '<span class="skeleton skeleton-metric" style="width: 100px;"></span>';
  if (mlCi) mlCi.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 150px;"></span>';
  if (mlSlope) mlSlope.innerHTML = '<span class="skeleton skeleton-metric" style="width: 85px;"></span>';
  if (mlDir) mlDir.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 130px;"></span>';
  if (mlR2) mlR2.innerHTML = '<span class="skeleton skeleton-metric" style="width: 70px;"></span>';
  if (mlMae) mlMae.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 125px;"></span>';
  if (mlMonths) mlMonths.innerHTML = '<span class="skeleton skeleton-metric" style="width: 85px;"></span>';
  if (mlSnippet) mlSnippet.innerHTML = '<span class="skeleton skeleton-text-sm" style="width: 100px;"></span>';

  const mlCatForecast = document.getElementById('mlCategoryForecast');
  if (mlCatForecast) mlCatForecast.innerHTML = '';

  if (insightsContainer && window.SkeletonTemplates) {
    insightsContainer.innerHTML = window.SkeletonTemplates.insightCards(2);
  }
}

function renderAnalyticsAll(txList, subList) {
  cachedAnalyticsTx = txList;
  cachedAnalyticsSubs = subList;
  computeAnalyticsMetrics(txList);
  renderCategoryBarChart(txList);
  renderCashFlowPieChart(txList);
  runMLForecasting(txList);
  renderSubscriptionAnalytics(subList, txList);
}

async function loadAnalyticsData(options = {}) {
  if (window.VaultOnboarding?.isDemoMode()) {
    renderAnalyticsAll(
      window.VaultOnboarding.getDemoTransactions(),
      window.VaultOnboarding.getDemoSubscriptions()
    );
    window.VaultLoader?.done();
    return;
  }

  const client = getSupabaseClient();
  if (!client) {
    renderAnalyticsAll([], []);
    window.VaultLoader?.done();
    return;
  }

  const user = options.user || await getCurrentUser();
  if (!user) {
    renderAnalyticsAll([], []);
    window.VaultLoader?.done();
    return;
  }

  const cachedTx = !options.force ? window.VaultCache?.get(user.id, 'transactions') : null;
  const cachedSubs = !options.force ? window.VaultCache?.get(user.id, 'subscriptions') : null;
  const hasCache = Array.isArray(cachedTx) && Array.isArray(cachedSubs);
  let renderedSignature = null;

  if (hasCache) {
    renderAnalyticsAll(cachedTx, cachedSubs);
    renderedSignature = JSON.stringify([cachedTx, cachedSubs]);
    window.VaultLoader?.done();
  } else {
    window.VaultLoader?.start();
    renderAnalyticsSkeletons();
  }

  try {
    const [txRes, subRes] = await Promise.all([
      typeof fetchAllUserTransactions === 'function'
        ? fetchAllUserTransactions(client, user.id)
        : client
            .from('transactions')
            .select('*')
            .eq('user_id', user.id)
            .order('transaction_date', { ascending: false }),
      client
        .from('subscriptions')
        .select('*')
        .eq('user_id', user.id)
    ]);

    if (txRes.error) {
      console.error('[VaultWealth] Error loading analytics data:', txRes.error);
      if (!hasCache) renderAnalyticsAll([], []);
      return;
    }

    const txList = txRes.data || [];
    const subList = (!subRes.error && subRes.data) ? subRes.data : [];

    window.VaultCache?.set(user.id, 'transactions', txList);
    window.VaultCache?.set(user.id, 'subscriptions', subList);

    const freshSignature = JSON.stringify([txList, subList]);
    if (freshSignature !== renderedSignature) {
      renderAnalyticsAll(txList, subList);
    }

  } catch (err) {
    console.error('[VaultWealth] Unexpected error in loadAnalyticsData:', err);
    if (!hasCache) renderAnalyticsAll([], []);
  } finally {
    window.VaultLoader?.done();
  }
}

/**
 * Computes Month-over-Month, Largest Category, and Daily Average
 */
function computeAnalyticsMetrics(transactions) {
  const expenses = transactions.filter(t => t.type === 'expense');

  const now = new Date();
  const currentYearMonth = now.toISOString().substring(0, 7); // "YYYY-MM"

  // Previous month string
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevYearMonth = prevDate.toISOString().substring(0, 7);

  let curMonthExpense = 0;
  let prevMonthExpense = 0;
  const categorySums = {};
  let totalExpenseAllTime = 0;

  expenses.forEach(t => {
    const amt = parseFloat(t.amount) || 0;
    const yyyymm = t.transaction_date.substring(0, 7);
    if (yyyymm === currentYearMonth) {
      curMonthExpense += amt;
    } else if (yyyymm === prevYearMonth) {
      prevMonthExpense += amt;
    }

    categorySums[t.category] = (categorySums[t.category] || 0) + amt;
    totalExpenseAllTime += amt;
  });

  // 1. Month-over-Month Element
  const momValEl = document.getElementById('analyticMomValue');
  const momFooterEl = document.getElementById('analyticMomFooter');
  if (momValEl && momFooterEl) {
    if (prevMonthExpense > 0) {
      const diff = curMonthExpense - prevMonthExpense;
      const pct = ((diff / prevMonthExpense) * 100).toFixed(1);
      const isIncrease = diff >= 0;
      momValEl.className = `stat-value amount ${isIncrease ? 'amount-expense' : 'amount-income'}`;
      momValEl.textContent = `${isIncrease ? '+' : ''}${pct}%`;
      momFooterEl.textContent = `Prev: ${formatCurrency(prevMonthExpense)} → This Month: ${formatCurrency(curMonthExpense)}`;
    } else if (curMonthExpense > 0) {
      momValEl.className = 'stat-value amount';
      momValEl.textContent = 'Baseline';
      momFooterEl.textContent = `Current Month Spend: ${formatCurrency(curMonthExpense)}`;
    } else {
      momValEl.className = 'stat-value amount';
      momValEl.textContent = '0.0%';
      momFooterEl.textContent = 'No expenses logged this month yet';
    }
  }

  // 2. Largest Expense Category
  const topCatValEl = document.getElementById('analyticTopCategory');
  const topCatFooterEl = document.getElementById('analyticTopCatFooter');
  let topCat = 'None';
  let topCatAmt = 0;

  for (const [cat, amt] of Object.entries(categorySums)) {
    if (amt > topCatAmt) {
      topCatAmt = amt;
      topCat = cat;
    }
  }

  if (topCatValEl && topCatFooterEl) {
    if (topCatAmt > 0 && totalExpenseAllTime > 0) {
      const catPct = ((topCatAmt / totalExpenseAllTime) * 100).toFixed(1);
      topCatValEl.textContent = topCat;
      topCatFooterEl.innerHTML = `<strong>${formatCurrency(topCatAmt)}</strong> (${catPct}% of total spend)`;
    } else {
      topCatValEl.textContent = 'None';
      topCatFooterEl.textContent = 'No expenses recorded yet';
    }
  }

  // 3. Daily Average Spend (Current Month)
  const dailyAvgValEl = document.getElementById('analyticDailyAvg');
  const dailyAvgFooterEl = document.getElementById('analyticDailyAvgFooter');
  if (dailyAvgValEl && dailyAvgFooterEl) {
    const dayOfMonth = now.getDate() || 1;
    const avg = curMonthExpense / dayOfMonth;
    dailyAvgValEl.textContent = `${formatCurrency(avg)} / day`;
    dailyAvgFooterEl.textContent = `Averaged over ${dayOfMonth} day(s) this month`;
  }
}

/**
 * Renders Category Comparison Volume Breakdown
 */
function renderCategoryBarChart(transactions) {
  const container = document.getElementById('categoryBarChartContainer');
  if (!container) return;
  renderModernCategoryRankings(container, transactions);
}

/**
 * Renders Cash Flow Proportions (Retained Savings vs Outflow)
 */
function renderCashFlowPieChart(transactions) {
  const container = document.getElementById('cashflowChartContainer');
  if (!container) return;
  renderModernCashFlowGauge(container, transactions);

  // Update header badge if present
  let totalIncome = 0;
  let totalExpense = 0;
  transactions.forEach(t => {
    const amt = parseFloat(t.amount) || 0;
    if (t.type === 'income') totalIncome += amt;
    else if (t.type === 'expense') totalExpense += amt;
  });
  const badge = document.getElementById('cashflowBadge');
  if (badge) {
    badge.textContent = `Net: ${formatCurrency(totalIncome - totalExpense)}`;
  }
}

/**
 * Generates automated rule-based insights feed from live data
 */
function generateSmartInsightsFeed(transactions, subscriptions = cachedAnalyticsSubs) {
  const container = document.getElementById('analyticsInsightsContainer');
  if (!container) return;

  if (window.SmartInsightsEngine) {
    window.SmartInsightsEngine.renderAnalyticsFeed(transactions, subscriptions);
  } else {
    container.innerHTML = `
      <div class="insight-card">
        <div class="insight-icon">${typeof getSvgIcon === 'function' ? getSvgIcon('lightbulb') : ''}</div>
        <div class="insight-content">
          <h4>Smart Insights Engine</h4>
          <p>Processing algorithmic models and financial pacing...</p>
        </div>
      </div>
    `;
  }
}

/**
 * Computes recurring subscription commitment ratio and smart insight from already-fetched arrays
 */
function renderSubscriptionAnalytics(subs, transactions) {
  let monthlyBurn = 0;
  let activeSubs = [];
  let topSub = null;
  let topSubBurn = 0;

  subs.forEach(s => {
    if (s.status === 'active') {
      const amt = parseFloat(s.amount) || 0;
      let norm = amt;
      switch (s.billing_cycle) {
        case 'weekly': norm = amt * (52 / 12); break;
        case 'monthly': norm = amt; break;
        case 'quarterly': norm = amt / 3; break;
        case 'yearly': norm = amt / 12; break;
        case 'custom': norm = amt * (30 / (s.custom_cycle_days || 30)); break;
      }
      monthlyBurn += norm;
      activeSubs.push({ ...s, normalizedMonthly: norm });
      if (norm > topSubBurn) {
        topSubBurn = norm;
        topSub = s;
      }
    }
  });

  // Calculate monthly average expense from transactions
  let totalExpenses = 0;
  const monthSet = new Set();
  transactions.filter(t => t.type === 'expense').forEach(t => {
    totalExpenses += (parseFloat(t.amount) || 0);
    const ym = (t.transaction_date || '').substring(0, 7);
    if (ym) monthSet.add(ym);
  });

  const monthCount = Math.max(1, monthSet.size);
  const avgMonthlyExpense = totalExpenses > 0 ? (totalExpenses / monthCount) : monthlyBurn;
  const burnRatio = avgMonthlyExpense > 0 ? ((monthlyBurn / avgMonthlyExpense) * 100).toFixed(1) : 0;

  const spendValEl = document.getElementById('analyticSubscriptionSpend');
  const spendFooterEl = document.getElementById('analyticSubscriptionFooter');

  if (spendValEl) {
    spendValEl.textContent = `${formatCurrency(monthlyBurn)} / mo`;
  }
  if (spendFooterEl) {
    spendFooterEl.innerHTML = `<strong>${burnRatio}%</strong> of typical monthly outflow (${activeSubs.length} active)`;
  }

  cachedAnalyticsSubs = subs;
  generateSmartInsightsFeed(cachedAnalyticsTx, subs);
}

/**
 * ═══════════════════════════════════════════════════════════════════════
 * Phase 11 — Expense Forecasting
 * All maths lives in ./forecast-engine.js (dependency-free, unit-tested in /ml).
 * It fills empty months, ignores the unfinished current month, picks the best
 * of OLS / Theil–Sen / Holt by walk-forward backtest, and returns a real
 * 95% prediction interval.
 * ═══════════════════════════════════════════════════════════════════════
 */

function safeEscape(str) {
  if (typeof escapeHtml === 'function') return escapeHtml(str);
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Main entry point — called from loadAnalyticsData() with live Supabase transactions.
 */
function runMLForecasting(transactions) {
  const result = forecastFromTransactions(transactions || []);

  if (!result.ok) {
    setForecastUIState('insufficient', result.monthsAvailable);
    wireExportButton(transactions || []);
    return;
  }

  updateForecastDOM(result);
  renderForecastChart(
    result.monthLabels,
    result.actuals,
    result.fitted,
    result.nextMonthLabel,
    result.forecast,
    result.lower,
    result.upper
  );
  renderCategoryForecast(result);
  wireExportButton(transactions || []);
}

/**
 * Per-category next-month forecast list (created on demand under the chart).
 */
function renderCategoryForecast(result) {
  const canvas = document.getElementById('mlForecastChart');
  if (!canvas || !canvas.parentElement) return;

  let box = document.getElementById('mlCategoryForecast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'mlCategoryForecast';
    box.style.cssText = 'margin-top: 1rem; font-size: 0.8rem; color: var(--text-secondary);';
    canvas.parentElement.insertAdjacentElement('afterend', box);
  }
  if (!result.byCategory || !result.byCategory.length) {
    box.innerHTML = '';
    return;
  }
  const rows = result.byCategory.slice(0, 6).map(c => `
    <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.35rem 0; border-bottom: 1px solid rgba(255, 255, 255, 0.04);">
      <span>${safeEscape(c.category)} <span style="opacity: 0.55; font-size: 0.72rem;">(${safeEscape(c.trend)})</span></span>
      <strong style="color: var(--text-primary); font-family: var(--font-mono);">${formatCurrency(c.forecast)}</strong>
    </div>`).join('');
  box.innerHTML = `
    <div style="font-weight: 600; color: var(--text-primary); margin-bottom: 0.4rem; display: flex; justify-content: space-between; align-items: center;">
      <span>Forecast by category · ${safeEscape(result.nextMonthLabel)}</span>
      ${result.categorySum ? `<span style="opacity: 0.6; font-size: 0.75rem;">Category total: ${formatCurrency(result.categorySum)}</span>` : ''}
    </div>
    ${rows}
  `;
}

/**
 * Updates all Phase 11 DOM elements with the engine result.
 */
function updateForecastDOM(r) {
  const set = (id, fn) => { const el = document.getElementById(id); if (el) fn(el); };
  const bt = r.backtest;

  set('analyticForecastValue', el => { el.textContent = formatCurrency(r.forecast); });
  set('analyticForecastFooter', el => {
    el.innerHTML = `<span>${safeEscape(r.modelLabel)} · ${safeEscape(r.nextMonthLabel)}</span>`;
  });
  set('forecastSourceBadge', el => {
    const totalInfo = r.monthsAvailable && r.monthsAvailable > r.months ? ` (of ${r.monthsAvailable} in statement)` : '';
    el.textContent = `${r.modelLabel} · 3-month window${totalInfo} · ${r.confidence} confidence`;
  });
  set('mlPredictedAmount', el => { el.textContent = formatCurrency(r.forecast); });
  set('mlConfidenceRange', el => {
    el.innerHTML = `<span>95% prediction range: ${formatCurrency(r.lower)} – ${formatCurrency(r.upper)}</span>`;
  });
  set('mlTrendSlope', el => {
    const sign = r.slope >= 0 ? '+' : '−';
    el.textContent = `${sign}${formatCurrency(Math.abs(r.slope))}`;
    el.style.color = r.slope >= 0 ? '#f97316' : '#10b981';
  });
  set('mlTrendDirection', el => { el.innerHTML = `<span>Spending Velocity: ${r.trendDirection}</span>`; });
  set('mlR2Score', el => {
    el.textContent = r.r2InSample.toFixed(3);
    el.style.color = r.r2InSample >= 0.7 ? '#10b981' : r.r2InSample >= 0.4 ? '#eab308' : '#f43f5e';
    el.title = 'In-sample R² over trailing 3 months';
  });
  set('mlMaeScore', el => {
    el.innerHTML = bt && bt.mae != null
      ? `<span>Backtest error: ${formatCurrency(bt.mae)} (${bt.mape != null ? bt.mape.toFixed(1) + '%' : 'n/a'}) over ${bt.folds} test folds</span>`
      : `<span>Fit error: ${formatCurrency(r.maeInSample)} (trailing 3 months)</span>`;
  });
  set('mlMonthsCount', el => { el.textContent = `${r.months} Months`; });
  set('mlEquationSnippet', el => {
    const note = r.monthsAvailable && r.monthsAvailable > r.months ? `Last 3 of ${r.monthsAvailable} mos` : 'Trailing 3 mos';
    el.textContent = `${r.equation} · ${note}`;
  });
}

/**
 * Sets UI state when there's insufficient data for regression.
 */
function setForecastUIState(reason, n) {
  const ids = ['analyticForecastValue', 'mlPredictedAmount'];
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = '—';
  });

  const badge = document.getElementById('forecastSourceBadge');
  if (badge) badge.textContent = n === 0 ? 'No expense data' : `Need ≥ ${MIN_MONTHS} complete months (have ${n})`;

  const footerIds = ['analyticForecastFooter', 'mlConfidenceRange', 'mlTrendDirection', 'mlMaeScore'];
  footerIds.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '<span>Insufficient data for forecast</span>';
  });

  const monthsEl = document.getElementById('mlMonthsCount');
  if (monthsEl) monthsEl.textContent = `${n} Month${n !== 1 ? 's' : ''}`;

  const eqEl = document.getElementById('mlEquationSnippet');
  if (eqEl) eqEl.textContent = 'Awaiting data';

  const catBox = document.getElementById('mlCategoryForecast');
  if (catBox) catBox.innerHTML = '';

  const canvas = document.getElementById('mlForecastChart');
  if (canvas) {
    if (mlForecastChartInstance) {
      mlForecastChartInstance.destroy();
      mlForecastChartInstance = null;
    }
    canvas.style.display = 'none';
    const container = canvas.parentElement;
    let emptyNotice = document.getElementById('mlEmptyNotice');
    const progressPct = Math.min(100, Math.round((Math.min(n, MIN_MONTHS) / MIN_MONTHS) * 100));
    const emptyMarkup = `
      <div style="font-size: 2rem; margin-bottom: 0.45rem; display: flex; justify-content: center; color: #38bdf8;">
        ${typeof getSvgIcon === 'function' ? getSvgIcon('lightbulb', '', { width: 34, height: 34 }) : ''}
      </div>
      <p style="font-size: 0.92rem; font-weight: 600; color: var(--text-primary); margin: 0;">Unlock AI Expense Forecasting</p>
      <p style="font-size: 0.78rem; color: var(--text-secondary); margin: 0.3rem 0 0; max-width: 390px; line-height: 1.5;">
        Forecasting needs at least ${MIN_MONTHS} complete months of expenses (the current unfinished month is excluded). Upload a 3+ month bank statement to unlock it immediately.
      </p>
      <div class="vw-forecast-progress">
        <div class="vw-forecast-progress__label">
          <span>Historical data progress</span>
          <strong>${Math.min(n, MIN_MONTHS)} of ${MIN_MONTHS} months</strong>
        </div>
        <div class="vw-forecast-progress__track">
          <div class="vw-forecast-progress__fill" style="width: ${progressPct}%;"></div>
        </div>
      </div>
      <div class="vw-empty-cta-actions">
        <button type="button" class="btn btn-primary btn-sm" onclick="openStatementUploadModal()">Upload Bank Statement</button>
        <button type="button" class="btn btn-secondary btn-sm" onclick="window.VaultOnboarding?.enterDemoMode()">Preview with Demo Data</button>
      </div>
    `;
    if (!emptyNotice && container) {
      emptyNotice = document.createElement('div');
      emptyNotice.id = 'mlEmptyNotice';
      emptyNotice.style.cssText = 'height: 100%; min-height: 240px; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--text-muted); text-align: center; padding: 1.5rem;';
      emptyNotice.innerHTML = emptyMarkup;
      container.appendChild(emptyNotice);
    } else if (emptyNotice) {
      emptyNotice.innerHTML = emptyMarkup;
      emptyNotice.style.display = 'flex';
    }
  }
}

/**
 * Renders the Historical vs Forecast line chart on the mlForecastChart canvas with prediction band.
 */
function renderForecastChart(monthLabels, actuals, predicted, nextMonthLabel, forecastAmount, lower, upper) {
  const canvas = document.getElementById('mlForecastChart');
  if (!canvas) return;

  const emptyNotice = document.getElementById('mlEmptyNotice');
  if (emptyNotice) emptyNotice.style.display = 'none';
  canvas.style.display = 'block';

  if (mlForecastChartInstance) {
    mlForecastChartInstance.destroy();
  }

  // Extend arrays for the forecast point
  const allLabels = [...monthLabels, nextMonthLabel];
  const actualData = [...actuals, null]; // no actual for forecast month

  // Regression line extended to include forecast
  const regressionData = [...predicted, forecastAmount];

  // Prediction band: starts at the last real month, widens at the forecast month
  const bandUpper = allLabels.map(() => null);
  const bandLower = allLabels.map(() => null);
  if (Number.isFinite(lower) && Number.isFinite(upper)) {
    const last = allLabels.length - 1;
    bandUpper[last - 1] = actuals[actuals.length - 1];
    bandLower[last - 1] = actuals[actuals.length - 1];
    bandUpper[last] = upper;
    bandLower[last] = lower;
  }

  const ctx = canvas.getContext('2d');
  const chartHeight = canvas.parentElement.clientHeight || 280;
  const gradient = ctx.createLinearGradient(0, 0, 0, chartHeight);
  gradient.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
  gradient.addColorStop(0.7, 'rgba(56, 189, 248, 0.02)');
  gradient.addColorStop(1, 'rgba(56, 189, 248, 0.0)');

  mlForecastChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: allLabels,
      datasets: [
        {
          label: 'Actual Spend',
          data: actualData,
          borderColor: '#38bdf8',
          backgroundColor: gradient,
          pointBackgroundColor: '#38bdf8',
          pointBorderColor: '#09080e',
          pointBorderWidth: 1.5,
          pointRadius: 0,
          pointHoverRadius: 4.5,
          pointHoverBackgroundColor: '#ffffff',
          pointHoverBorderColor: '#38bdf8',
          pointHoverBorderWidth: 2,
          borderWidth: 1.75,
          fill: true,
          tension: 0.38,
          spanGaps: false
        },
        {
          label: 'Forecast Trajectory',
          data: regressionData,
          borderColor: '#a855f7',
          backgroundColor: 'transparent',
          pointBackgroundColor: (ctx) => {
            return ctx.dataIndex === regressionData.length - 1 ? '#ffffff' : 'transparent';
          },
          pointBorderColor: (ctx) => {
            return ctx.dataIndex === regressionData.length - 1 ? '#a855f7' : 'transparent';
          },
          pointBorderWidth: 2,
          pointRadius: (ctx) => {
            return ctx.dataIndex === regressionData.length - 1 ? 5 : 0;
          },
          pointHoverRadius: (ctx) => {
            return ctx.dataIndex === regressionData.length - 1 ? 7 : 3;
          },
          pointStyle: 'circle',
          borderWidth: 1.5,
          borderDash: [4, 4],
          fill: false,
          tension: 0.2
        },
        {
          label: '95% upper',
          data: bandUpper,
          borderColor: 'transparent',
          backgroundColor: 'rgba(168, 85, 247, 0.14)',
          pointRadius: 0,
          fill: '+1',
          tension: 0
        },
        {
          label: '95% lower',
          data: bandLower,
          borderColor: 'transparent',
          backgroundColor: 'transparent',
          pointRadius: 0,
          fill: false,
          tension: 0
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: 'rgba(9, 8, 14, 0.95)',
          titleColor: 'rgba(242, 241, 245, 0.5)',
          bodyColor: '#f2f1f5',
          borderColor: 'rgba(255, 255, 255, 0.08)',
          borderWidth: 1,
          padding: { top: 8, bottom: 8, left: 12, right: 12 },
          cornerRadius: 8,
          boxWidth: 6,
          boxHeight: 6,
          usePointStyle: true,
          boxPadding: 4,
          filter: (item) => !String(item.dataset.label).startsWith('95%'),
          callbacks: {
            label: (ctx) => {
              if (ctx.raw === null) return null;
              return `  ${ctx.dataset.label}: ₹${Number(ctx.raw).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: 'rgba(242, 241, 245, 0.4)',
            font: { family: 'Inter', size: 10 }
          }
        },
        y: {
          grid: {
            color: 'rgba(255, 255, 255, 0.03)',
            borderDash: [4, 4]
          },
          border: { display: false },
          ticks: {
            color: 'rgba(242, 241, 245, 0.4)',
            font: { family: 'Inter', size: 10 },
            callback: (val) => '₹' + Number(val).toLocaleString('en-IN')
          }
        }
      }
    }
  });
}

/**
 * Wires the "Export ML CSV" button to export live Supabase transaction data.
 */
function wireExportButton(transactions) {
  const btn = document.getElementById('exportMlDataBtn');
  if (!btn) return;

  // Remove old listeners by cloning
  const newBtn = btn.cloneNode(true);
  btn.parentNode.replaceChild(newBtn, btn);

  newBtn.addEventListener('click', () => {
    const expenses = (transactions || []).filter(t => t.type === 'expense');
    if (!expenses.length) {
      alert('No expense transactions to export.');
      return;
    }

    const csv = ['Date,Description,Amount,Category,Type']
      .concat(expenses.map(t =>
        `${t.transaction_date || ''},"${(t.description || '').replace(/"/g, '""')}",${t.amount || 0},${t.category || ''},${t.type || ''}`
      ))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'vaultwealth_ml_transactions.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    alert(`Exported ${expenses.length} expense transactions as CSV.`);
  });
}

