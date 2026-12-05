// Regenerates ml/prediction_result.json from the real engine (no hand-edited numbers).
//   node ml/generate-sample.mjs
import { writeFileSync } from 'node:fs';
import { forecastFromTransactions } from '../frontend/js/forecast-engine.js';

const now = new Date(2026, 9, 9);              // pretend "today" = 9 Oct 2026
const base = [14200, 15650, 16900, 17600, 18300, 19000, 19800, 20500, 21200, 21900, 22600, 23300];
const rows = base.map((amount, i) => {
  const d = new Date(2025, 9 + i, 15);
  return { type: 'expense', amount, category: 'Overall', transaction_date: d.toISOString().slice(0, 10) };
});
const r = forecastFromTransactions(rows, { now });
const out = {
  note: 'Sample output of frontend/js/forecast-engine.js on synthetic data. Regenerate with: node ml/generate-sample.mjs',
  historical_months_count: r.months,
  historical_data: r.monthLabels.map((month, i) => ({ month, amount: r.actuals[i] })),
  forecast_next_month: {
    month: r.nextMonthLabel,
    model: r.modelLabel,
    predicted_amount: +r.forecast.toFixed(2),
    prediction_interval_95: [+r.lower.toFixed(2), +r.upper.toFixed(2)],
    trend_slope: +r.slope.toFixed(2),
    trend_direction: r.trendDirection,
    confidence: r.confidence,
    r2_in_sample: +r.r2InSample.toFixed(4),
    backtest: r.backtest,
    model_comparison: r.comparison
  }
};
writeFileSync(new URL('./prediction_result.json', import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log('wrote ml/prediction_result.json');
