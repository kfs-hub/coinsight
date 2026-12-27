// Run with:  node ml/forecast.test.mjs   (Node >= 18, no dependencies)
import assert from 'node:assert/strict';
import { buildMonthlySeries, forecastSeries, forecastFromTransactions, classifyTrend, tCritical95 } from '../frontend/js/forecast-engine.js';

const tx = (date, amount, category = 'Food') => ({ type: 'expense', amount, transaction_date: date, category });
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

test('fills skipped months with 0', () => {
  const s = buildMonthlySeries([tx('2026-01-10', 100), tx('2026-04-05', 400)], { now: new Date(2026, 8, 30) });
  assert.deepEqual(s.keys, ['2026-01', '2026-02', '2026-03', '2026-04']);
  assert.deepEqual(s.values, [100, 0, 0, 400]);
});

test('drops the unfinished current month, keeps it once over', () => {
  const rows = [tx('2026-07-10', 100), tx('2026-08-10', 200), tx('2026-09-02', 50)];
  const mid = buildMonthlySeries(rows, { now: new Date(2026, 8, 10) });
  assert.deepEqual(mid.keys, ['2026-07', '2026-08']);
  assert.equal(mid.droppedPartialMonth, '2026-09');
  const end = buildMonthlySeries(rows, { now: new Date(2026, 8, 30) });
  assert.equal(end.keys.length, 3);
});

test('ignores income and bad rows', () => {
  const s = buildMonthlySeries([{ type: 'income', amount: 9, transaction_date: '2026-01-01' }, tx('bad', 5), tx('2026-01-02', 'x')], { now: new Date(2026, 5, 30) });
  assert.equal(s.keys.length, 0);
});

test('perfect line is forecast exactly', () => {
  const f = forecastSeries([100, 200, 300, 400, 500, 600]);
  assert.ok(Math.abs(f.forecast - 700) < 1e-6);
  assert.equal(f.trendDirection, 'Increasing');
});

test('interval contains forecast and is non-negative', () => {
  const f = forecastSeries([1000, 1300, 900, 1500, 1100, 1400, 1200]);
  assert.ok(f.lower >= 0 && f.lower <= f.forecast && f.forecast <= f.upper);
});

test('needs at least 3 months', () => {
  assert.equal(forecastSeries([1, 2]), null);
  assert.equal(forecastFromTransactions([tx('2026-01-01', 10)], { now: new Date(2026, 5, 30) }).ok, false);
});

test('one-off spike does not wreck the forecast', () => {
  const f = forecastSeries([1000, 1000, 1000, 9000, 1000, 1000, 1000, 1000]);
  assert.ok(f.forecast < 3000, `forecast was ${f.forecast}`);
});

test('forecast never negative', () => {
  assert.ok(forecastSeries([900, 600, 300, 50]).forecast >= 0);
});

test('relative trend label is scale-free', () => {
  assert.equal(classifyTrend(50, 100000), 'Stable');
  assert.equal(classifyTrend(50, 1000), 'Increasing');
  assert.equal(classifyTrend(-50, 1000), 'Decreasing');
});

test('t table', () => { assert.equal(tCritical95(1), 12.706); assert.equal(tCritical95(500), 1.96); });

test('end-to-end with categories', () => {
  const rows = [];
  for (let m = 1; m <= 8; m++) {
    const mm = String(m).padStart(2, '0');
    rows.push(tx(`2026-${mm}-05`, 1000 + m * 50, 'Food'), tx(`2026-${mm}-12`, 500, 'Rent'));
  }
  const r = forecastFromTransactions(rows, { now: new Date(2026, 9, 15) });
  assert.equal(r.ok, true);
  assert.equal(r.nextMonthKey, '2026-09');
  assert.equal(r.byCategory.length, 2);
  assert.ok(Math.abs(r.categorySum - r.forecast) < 50);
});

test('predicts only from the trailing 3 months of a long statement', () => {
  const rows = [];
  // 12 months: first 9 months spending is 5000/mo, last 3 months drops to 1000, 1100, 1200
  for (let m = 1; m <= 9; m++) {
    const mm = String(m).padStart(2, '0');
    rows.push(tx(`2025-${mm}-10`, 5000));
  }
  rows.push(tx('2025-10-10', 1000), tx('2025-11-10', 1100), tx('2025-12-10', 1200));
  const r = forecastFromTransactions(rows, { now: new Date(2026, 0, 15) });
  assert.equal(r.ok, true);
  assert.equal(r.months, 3);
  assert.equal(r.monthsAvailable, 12);
  assert.deepEqual(r.actuals, [1000, 1100, 1200]);
  assert.equal(Math.round(r.forecast), 1300);
});

test('picks lowest-MAE model once OLS is beaten by >3% (no compounding 3% bar)', () => {
  // OLS MAE 751.8, Theil–Sen MAE 712.2 (>3% below OLS), Holt MAE 692.76 (<3% below Theil–Sen, >3% below OLS)
  const f = forecastSeries([1706, 1460, 518, 1170, 1257, 1396, 856, 1931]);
  const byName = Object.fromEntries(f.comparison.map((c) => [c.model, c.backtestMae]));
  assert.ok(byName['theil-sen'] < byName.ols * 0.97);
  assert.ok(byName.holt < byName['theil-sen'] && byName.holt >= byName['theil-sen'] * 0.97);
  assert.equal(f.model, 'holt');
});

console.log(`\n${passed} tests passed`);

